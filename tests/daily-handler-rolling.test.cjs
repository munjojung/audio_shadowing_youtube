'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');

const root = process.cwd();
const recommendationPath = path.join(root, 'api/today-recommendation.js');
const dailyPath = path.join(root, 'lib/admin-handlers/admin-daily.js');
const schedulePath = path.join(root, 'lib/admin-handlers/admin-schedules.js');
const originalLoad = Module._load;
const rows = values => ({ rowCount: values.length, rows: values });
const response = () => ({ statusCode: 200, setHeader() {}, status(n) { this.statusCode = n; return this; }, json(body) { this.body = body; return this; } });

function loadRecommendation(pool, daily = {}) {
  delete require.cache[recommendationPath];
  Module._load = function (request, parent) {
    if (request === '../lib/db' && parent?.filename === recommendationPath) return { getPool: () => pool };
    if (request === '../lib/admin-handlers/admin-daily' && parent?.filename === recommendationPath) return {
      finalizeDay: daily.finalizeDay || (async () => ({})),
      prefinalizeWindow: daily.prefinalizeWindow || (async () => 0)
    };
    return originalLoad.apply(this, arguments);
  };
  try { return require(recommendationPath); } finally { Module._load = originalLoad; }
}

function loadDaily(query, poolQuery = async () => rows([])) {
  delete require.cache[dailyPath];
  Module._load = function (request, parent) {
    if (request === '../db' && parent?.filename === dailyPath) return { getPool: () => ({ connect: async () => ({ query, release() {} }), query: poolQuery }) };
    if (request === '../admin-auth' && parent?.filename === dailyPath) return { requireAdmin: async () => true };
    return originalLoad.apply(this, arguments);
  };
  try { return require(dailyPath); } finally { Module._load = originalLoad; }
}

function mockScheduleModule(dependencies) {
  delete require.cache[schedulePath];
  Module._load = function (request, parent) {
    if (request === '../db' && parent?.filename === schedulePath) return { getPool: () => dependencies.pool };
    if (request === '../admin-auth' && parent?.filename === schedulePath) return { requireAdmin: async () => true };
    if (request === './admin-daily' && parent?.filename === schedulePath) return { finalizeDay: dependencies.finalizeDay, todaySeoul: () => '2026-12-20' };
    return originalLoad.apply(this, arguments);
  };
  try { return require(schedulePath); } finally { Module._load = originalLoad; }
}

function deliveryPool({ futureError = false } = {}) {
  const committed = { content_id: 'abcdefghijk', selection_type: 'weekly', guide_version: 5, edit_locked_at: null };
  const calls = [];
  const pool = {
    connect: async () => ({ query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('UPDATE daily_content_history SET edit_locked_at')) { committed.edit_locked_at ||= 'locked'; return rows([committed]); }
      if (sql.includes('FROM learning_schedules WHERE enabled=true')) return rows([{ id: 9 }]);
      if (sql.includes('SELECT 1 FROM daily_schedule_overrides')) return rows([]);
      return rows([]);
    }, release() {} }),
    query: async sql => sql.includes('SELECT title FROM contents') ? rows([{ title: 'Today lesson' }]) : rows([])
  };
  return { pool, calls, committed, futureError };
}

test('learner delivery invokes Rolling30 prefinalization after a successful today commit', async () => {
  const m = deliveryPool(); let pref = 0, committedBeforeFuture = false;
  const handler = loadRecommendation(m.pool, { finalizeDay: async () => ({}), prefinalizeWindow: async () => { assert.equal(committedBeforeFuture, true); pref++; return 29; } });
  const originalConnect = m.pool.connect;
  m.pool.connect = async () => { const client = await originalConnect(); const query = client.query; client.query = async (sql, p) => { const result = await query(sql, p); if (sql === 'COMMIT') committedBeforeFuture = true; return result; }; return client; };
  const out = response();
  await handler({ method: 'GET' }, out);
  assert.equal(pref, 1); assert.equal(out.statusCode, 200); assert.equal(out.body.content_id, 'abcdefghijk');
  assert.ok(m.calls.findIndex(x => x.sql === 'COMMIT') >= 0);
});

test('future prefinalization failure returns today content with today lock committed', async () => {
  const m = deliveryPool();
  const handler = loadRecommendation(m.pool, { prefinalizeWindow: async () => { throw new Error('future validation failed'); } });
  const oldError = console.error; console.error = () => {};
  try { const out = response(); await handler({ method: 'GET' }, out); assert.equal(out.statusCode, 200); assert.equal(out.body.content_id, 'abcdefghijk'); }
  finally { console.error = oldError; }
  assert.equal(m.committed.edit_locked_at, 'locked');
  assert.equal(m.calls.filter(x => x.sql === 'COMMIT').length, 1);
  assert.equal(m.calls.filter(x => x.sql === 'ROLLBACK').length, 1);
});

test('future transaction connection failure does not fail committed today delivery', async () => {
  const m = deliveryPool(); let connections = 0;
  const connect = m.pool.connect;
  m.pool.connect = async () => { connections++; if (connections === 2) throw new Error('future pool connection failed'); return connect(); };
  const handler = loadRecommendation(m.pool);
  const oldError = console.error; console.error = () => {};
  try { const out = response(); await handler({ method: 'GET' }, out); assert.equal(out.statusCode, 200); assert.equal(out.body.content_id, 'abcdefghijk'); }
  finally { console.error = oldError; }
  assert.equal(connections, 2); assert.equal(m.committed.edit_locked_at, 'locked');
  assert.equal(m.calls.filter(x => x.sql === 'COMMIT').length, 1);
});

test('concurrent learner requests serialize on a shared date lock and retain one assignment', async () => {
  let locked = false, inserts = 0, assignment = 'abcdefghijk';
  // Model the PostgreSQL date advisory lock with a FIFO mutex and committed row.
  let mutex = Promise.resolve(), finalizeCalls = 0;
  const pool = { connect: async () => { let releaseLock; let owns = false; return { async query(sql, p = []) {
    if (sql === 'BEGIN') return rows([]);
    if (sql.includes('pg_advisory_xact_lock')) { const prior = mutex; let done; mutex = new Promise(r => { done = r; }); await prior; releaseLock = done; owns = true; return rows([]); }
    if (sql.includes('FROM learning_schedules WHERE enabled=true')) return rows([{ id: 9 }]);
    if (sql.includes('SELECT 1 FROM daily_schedule_overrides')) return rows([]);
    if (sql.includes('UPDATE daily_content_history SET edit_locked_at')) { locked = true; return rows([{ content_id: assignment, selection_type: 'weekly', guide_version: 5 }]); }
    if (sql === 'COMMIT' || sql === 'ROLLBACK') { if (owns) { owns = false; releaseLock(); } return rows([]); }
    return rows([]);
  }, release() {} }; }, query: async () => rows([{ title: 'Today lesson' }]) };
  const handler = loadRecommendation(pool, { finalizeDay: async () => { finalizeCalls++; if (!assignment) { inserts++; assignment = 'lmnopqrstuv'; return { existing: false }; } return { existing: true, content_id: assignment }; } });
  const a = response(), b = response(); await Promise.all([handler({ method: 'GET' }, a), handler({ method: 'GET' }, b)]);
  assert.equal(a.body.content_id, assignment); assert.equal(b.body.content_id, assignment); assert.equal(locked, true); assert.equal(finalizeCalls, 2); assert.equal(inserts, 0);
});

test('concurrent administrator overrides share the date lock and latest serialized update wins', async () => {
  let mutex = Promise.resolve(), assignment = 'aaaaaaaaaaa', override = assignment, writes = 0; const lockKeys = [];
  const pool = { connect: async () => { let releaseLock, owns = false; return { async query(sql, p = []) {
    if (sql === 'BEGIN') return rows([]);
    if (sql.includes('pg_advisory_xact_lock')) { lockKeys.push(p[0]); const prior = mutex; let done; mutex = new Promise(r => { done = r; }); await prior; releaseLock = done; owns = true; return rows([]); }
    if (sql.startsWith('SELECT content_id,edit_locked_at')) return rows([{ content_id: assignment, edit_locked_at: null }]);
    if (sql.includes('FROM contents WHERE id=')) return rows([{ id: p[0] }]);
    if (sql.startsWith('INSERT INTO daily_schedule_overrides')) { override = p[1]; writes++; return rows([]); }
    if (sql === 'COMMIT' || sql === 'ROLLBACK') { if (owns) { owns = false; releaseLock(); } return rows([]); }
    return rows([]);
  }, release() {} }; } };
  const handler = loadDaily(pool.connect ? async () => rows([]) : async () => rows([]));
  // loadDaily supplies one client; use a transaction-aware client pool directly for two requests.
  const admin = require(dailyPath);
  // Reload with the shared pool returning independently serialized clients.
  delete require.cache[dailyPath];
  Module._load = function (request, parent) {
    if (request === '../db' && parent?.filename === dailyPath) return { getPool: () => pool };
    if (request === '../admin-auth' && parent?.filename === dailyPath) return { requireAdmin: async () => true };
    return originalLoad.apply(this, arguments);
  };
  let h; try { h = require(dailyPath); } finally { Module._load = originalLoad; }
  const d = h.todaySeoul(); const a = response(), b = response();
  await Promise.all([h({ method: 'POST', body: { date: d, action: 'override', contentId: 'bbbbbbbbbbb' } }, a), h({ method: 'POST', body: { date: d, action: 'override', contentId: 'ccccccccccc' } }, b)]);
  assert.equal(writes, 2); assert.equal(override, b.body.content_id); assert.equal(a.statusCode, 200); assert.equal(b.statusCode, 200);
  assert.equal(lockKeys.length, 2); assert.equal(lockKeys[0], `shadowing-daily:${d}`); assert.equal(lockKeys[1], lockKeys[0]);
});

test('admin readonly and schedule preview requests do not prefinalize or acquire edit locks', async () => {
  let adminWrites = 0, finalized = 0;
  const d = loadDaily(async sql => { if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql) || sql.includes('pg_advisory_xact_lock') || /INSERT INTO daily_content_history|edit_locked_at\s*=/.test(sql)) adminWrites++; if (sql.includes('FROM daily_content_history h JOIN contents')) return rows([]); if (sql.includes('FROM daily_schedule_overrides o JOIN contents')) return rows([]); if (sql.includes('SELECT id,mode,start_date,interval_days,enabled')) return rows([{ id: 1, enabled: true, mode: 'rotation', start_date: '2020-01-01' }]); if (sql.includes('FROM schedule_contents')) return rows([{ id: 'abcdefghijk', title: 'Lesson' }]); return rows([]); });
  const today = d.todaySeoul(), out = response(); await d({ method: 'GET', query: { date: today, scheduleId: 1 } }, out);
  const schedulePool = { query: async sql => { if (sql.startsWith('SELECT s.id')) return rows([{ id: 1, name: 'S', mode: 'rotation', start_date: today, interval_days: 1, enabled: true, items: [{ id: 'abcdefghijk', title: 'Lesson', status: 'published' }] }]); return rows([]); } };
  const schedule = mockScheduleModule({ pool: schedulePool, finalizeDay: async () => { finalized++; } });
  await schedule({ method: 'GET', query: { preview: '1', start: today, days: '7' } }, response());
  assert.equal(adminWrites, 0); assert.equal(finalized, 0);
});
