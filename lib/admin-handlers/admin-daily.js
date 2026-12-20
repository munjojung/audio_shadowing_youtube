'use strict';
const { getPool } = require('../db');
const { requireAdmin } = require('../admin-auth');
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{11}$/;
const iso = d => d.toISOString().slice(0, 10);
function validDate(s) { if (typeof s !== 'string' || !DATE.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return Number.isFinite(d.getTime()) && iso(d) === s; }
function todaySeoul() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
const fail = (res, status, error) => res.status(status).json({ ok: false, error });
async function selectForDay(client, date, scheduleId) {
  const history = await client.query(`SELECT h.content_id, c.title, h.selection_type, h.guide_version, h.edit_locked_at
    FROM daily_content_history h JOIN contents c ON c.id=h.content_id WHERE h.learning_date=$1::date`, [date]);
  if (history.rowCount) return { content_id: history.rows[0].content_id, title: history.rows[0].title, source: 'history', selection_type: history.rows[0].selection_type, guide_version: history.rows[0].guide_version, finalized: true, locked: !!history.rows[0].edit_locked_at };
  const override = await client.query(`SELECT o.content_id,c.title,o.note FROM daily_schedule_overrides o JOIN contents c ON c.id=o.content_id WHERE o.learning_date=$1::date`, [date]);
  if (override.rowCount) return { content_id: override.rows[0].content_id, title: override.rows[0].title, source: 'manual', note: override.rows[0].note, finalized: false };
  const schedule = await client.query(`SELECT id,mode,start_date,interval_days,enabled FROM learning_schedules WHERE id=$1`, [scheduleId]);
  if (!schedule.rowCount) return { error: 'Schedule not found', status: 404 };
  const s = schedule.rows[0];
  if (!s.enabled) return { content_id: null, source: 'none', finalized: false };
  const items = await client.query(`SELECT c.id,c.title FROM schedule_contents sc JOIN contents c ON c.id=sc.content_id WHERE sc.schedule_id=$1 AND c.status='published' ORDER BY sc.position`, [scheduleId]);
  const first = typeof s.start_date === 'string' ? s.start_date.slice(0,10) : iso(s.start_date);
  const elapsed = Math.round((Date.parse(date+'T00:00:00Z')-Date.parse(first+'T00:00:00Z'))/86400000);
  if (elapsed < 0 || !items.rowCount) return { content_id: null, source: 'none', finalized: false };
  const step = s.mode === 'rotation' ? 1 : s.mode === 'weekly' ? 7 : s.interval_days;
  const item = items.rows[Math.floor(elapsed / step) % items.rowCount];
  return { content_id: item.id, title: item.title, source: s.mode, finalized: false };
}
async function finalizeDay(client, date, scheduleId) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['shadowing-daily:'+date]);
  const existing = await client.query('SELECT content_id,selection_type,guide_version,edit_locked_at FROM daily_content_history WHERE learning_date=$1::date',[date]);
  if (existing.rowCount) return { existing:true, content_id:existing.rows[0].content_id, selection_type:existing.rows[0].selection_type, guide_version:existing.rows[0].guide_version, locked:!!existing.rows[0].edit_locked_at };
  const selection = await selectForDay(client,date,scheduleId);
  if (selection.error) throw Object.assign(new Error(selection.error), {status:selection.status});
  if (!selection.content_id) throw Object.assign(new Error('No recommendation for this date'), {status:400});
  const published = await client.query("SELECT id FROM contents WHERE id=$1 AND status='published'",[selection.content_id]);
  if (!published.rowCount) throw Object.assign(new Error('Selected content is not published'), {status:400});
  const guide = await client.query("SELECT version FROM study_guides WHERE content_id=$1 AND status='published' ORDER BY version DESC LIMIT 1",[selection.content_id]);
  const version = guide.rowCount ? guide.rows[0].version : null;
  await client.query(`INSERT INTO daily_content_history(learning_date,content_id,selection_type,guide_version,edit_locked_at) VALUES($1::date,$2,$3,$4,NULL)`,[date,selection.content_id,selection.source,version]);
  return { existing:false, content_id:selection.content_id, title:selection.title, selection_type:selection.source, guide_version:version };
}
function addCalendarDays(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}
// Caller owns a transaction. finalizeDay keeps the same date-scoped advisory lock
// used by admin edits and learner delivery, and inserts future rows unlocked.
async function prefinalizeWindow(client, startDate, scheduleId) {
  const endDate = addCalendarDays(startDate, 29);
  const present = await client.query(`SELECT to_char(learning_date,'YYYY-MM-DD') AS day
    FROM daily_content_history WHERE learning_date BETWEEN $1::date AND $2::date`, [startDate, endDate]);
  const existing = new Set(present.rows.map(row => row.day));
  if (existing.size === 30) return 0;
  const schedule = await client.query(`SELECT start_date FROM learning_schedules WHERE id=$1 AND enabled=true`, [scheduleId]);
  const scheduleStart = schedule.rowCount ? (typeof schedule.rows[0].start_date === 'string' ? schedule.rows[0].start_date.slice(0,10) : iso(schedule.rows[0].start_date)) : null;
  const overrides = await client.query(`SELECT to_char(learning_date,'YYYY-MM-DD') AS day FROM daily_schedule_overrides
    WHERE learning_date BETWEEN $1::date AND $2::date`, [startDate, endDate]);
  const overrideDays = new Set(overrides.rows.map(row => row.day));
  let added = 0;
  for (let i=0;i<30;i++) {
    const day = addCalendarDays(startDate, i);
    if (existing.has(day) || (day < scheduleStart && !overrideDays.has(day))) continue;
    try {
      const result = await finalizeDay(client, day, scheduleId);
      if (!result.existing) added++;
    } catch (error) {
      // A concurrently created row is preserved; every other error aborts this
      // future-only transaction so the caller can roll it back.
      if (error.code === '23505') continue;
      throw error;
    }
  }
  return added;
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET','POST','DELETE'].includes(req.method)) { res.setHeader('Allow', 'GET, POST, DELETE'); return fail(res,405,'Method not allowed'); }
  if (!await requireAdmin(req,res)) return;
  const client = await getPool().connect();
  try {
    if (req.method === 'GET') {
      const date = req.query.date || todaySeoul();
      const scheduleId = Number(req.query.scheduleId || 1);
      if (!validDate(date) || !Number.isSafeInteger(scheduleId) || scheduleId < 1) return fail(res,400,'Invalid date or schedule ID');
      const selection = await selectForDay(client,date,scheduleId);
      if (selection.error) return fail(res,selection.status,selection.error);
      const contents = await client.query(`SELECT id,title FROM contents WHERE status='published' ORDER BY sort_order,id`);
      return res.json({ok:true,date,scheduleId,selection:{...selection,edit_permitted:date>=todaySeoul()&&!selection.locked},contents:contents.rows});
    }
    const body = req.body || {};
    const date = body.date;
    if (!validDate(date)) return fail(res,400,'Invalid date');
    await client.query('BEGIN');
    // A date-scoped lock prevents override/finalize races across concurrent requests.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['shadowing-daily:'+date]);
    const today = todaySeoul();
    if (date < today) { await client.query('ROLLBACK'); return fail(res,409,'Past dates cannot be changed'); }
    const existing = await client.query('SELECT content_id,edit_locked_at FROM daily_content_history WHERE learning_date=$1::date',[date]);
    if (req.method === 'DELETE' || body.action === 'clearOverride') {
      if (existing.rowCount && existing.rows[0].edit_locked_at) { await client.query('ROLLBACK'); return fail(res,409,'Assignment is locked after learner delivery'); }
      await client.query('DELETE FROM daily_schedule_overrides WHERE learning_date=$1::date',[date]);
      if (existing.rowCount) await client.query('DELETE FROM daily_content_history WHERE learning_date=$1::date',[date]);
      await client.query('COMMIT'); return res.json({ok:true,date,cleared:true});
    }
    if (body.action === 'override') {
      if (typeof body.contentId !== 'string' || !ID.test(body.contentId)) { await client.query('ROLLBACK'); return fail(res,400,'Invalid content ID'); }
      const content = await client.query("SELECT id FROM contents WHERE id=$1 AND status='published'",[body.contentId]);
      if (!content.rowCount) { await client.query('ROLLBACK'); return fail(res,400,'Content must be published'); }
      if (existing.rowCount && existing.rows[0].edit_locked_at) {
        await client.query('ROLLBACK');
        return fail(res,409,'Assignment is locked after learner delivery');
      }
      const note = typeof body.note === 'string' ? body.note.trim().slice(0,1000) : '';
      await client.query(`INSERT INTO daily_schedule_overrides(learning_date,content_id,note,updated_at) VALUES($1::date,$2,$3,now()) ON CONFLICT(learning_date) DO UPDATE SET content_id=EXCLUDED.content_id,note=EXCLUDED.note,updated_at=now()`,[date,body.contentId,note]);
      if (existing.rowCount) {
        const guide = await client.query("SELECT version FROM study_guides WHERE content_id=$1 AND status='published' ORDER BY version DESC LIMIT 1",[body.contentId]);
        await client.query(`UPDATE daily_content_history SET content_id=$2,selection_type='manual',guide_version=$3 WHERE learning_date=$1::date AND edit_locked_at IS NULL`,[date,body.contentId,guide.rowCount?guide.rows[0].version:null]);
      }
      await client.query('COMMIT'); return res.json({ok:true,date,content_id:body.contentId,source:'manual'});
    }
    if (body.action !== 'finalize') { await client.query('ROLLBACK'); return fail(res,400,'Unknown action'); }
    const scheduleId = Number(body.scheduleId || 1);
    if (!Number.isSafeInteger(scheduleId) || scheduleId < 1) { await client.query('ROLLBACK'); return fail(res,400,'Invalid schedule ID'); }
    const result = await finalizeDay(client,date,scheduleId);
    await client.query('COMMIT');
    return res.status(result.existing?200:201).json({ok:true,date,content_id:result.content_id,title:result.title,selection_type:result.selection_type,guide_version:result.guide_version,finalized:true});
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    console.error('Admin daily error:',e.message);
    if (e.code === '23505') return fail(res,409,'Date already finalized');
    return fail(res,e.status || 500,e.status ? e.message : 'Daily operation failed');
  } finally { client.release(); }
};
module.exports.finalizeDay = finalizeDay;
module.exports.todaySeoul = todaySeoul;
module.exports.prefinalizeWindow = prefinalizeWindow;
