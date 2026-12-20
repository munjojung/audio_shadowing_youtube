'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const dailyPath = path.resolve('lib/admin-handlers/admin-daily.js');
const recommendationPath = path.resolve('api/today-recommendation.js');
const oldLoad = Module._load;
function loadDaily(query, release = () => {}) {
  delete require.cache[dailyPath];
  const client = { query, release };
  Module._load = function(request, parent) {
    if (request === '../db' && parent?.filename === dailyPath) return { getPool: () => ({ connect: async () => client }) };
    if (request === '../admin-auth' && parent?.filename === dailyPath) return { requireAdmin: async () => true };
    return oldLoad.apply(this, arguments);
  };
  try { return require(dailyPath); } finally { Module._load = oldLoad; }
}
function response() { return { statusCode: 200, status(n) { this.statusCode=n; return this; }, setHeader() {}, json(b) { this.body=b; return this; } }; }

test('automatic finalization persists the manual override assignment and published guide version', async () => {
  const calls=[];
  const daily=loadDaily(async (sql, params) => {
    calls.push({sql,params});
    if (sql.includes('SELECT content_id,selection_type,guide_version FROM daily_content_history')) return {rowCount:0,rows:[]};
    if (sql.includes('FROM daily_content_history h JOIN contents')) return {rowCount:0,rows:[]};
    if (sql.includes('FROM daily_schedule_overrides')) return {rowCount:1,rows:[{content_id:'abcdefghijk',title:'Manual lesson'}]};
    if (sql.includes('SELECT version FROM study_guides')) return {rowCount:1,rows:[{version:4}]};
    return {rowCount:1,rows:[]};
  });
  const result=await daily.finalizeDay({query:async(sql,params)=>{calls.push({sql,params});if(sql.includes('SELECT content_id,selection_type,guide_version FROM daily_content_history'))return {rowCount:0,rows:[]};if(sql.includes('FROM daily_content_history h JOIN contents'))return {rowCount:0,rows:[]};if(sql.includes('FROM daily_schedule_overrides'))return {rowCount:1,rows:[{content_id:'abcdefghijk',title:'Manual lesson'}]};if(sql.includes('SELECT id FROM contents'))return {rowCount:1,rows:[{id:'abcdefghijk'}]};if(sql.includes('SELECT version FROM study_guides'))return {rowCount:1,rows:[{version:4}]};return {rowCount:1,rows:[]};}},'2026-12-20',9);
  assert.equal(result.content_id,'abcdefghijk'); assert.equal(result.selection_type,'manual'); assert.equal(result.guide_version,4);
  const insert=calls.find(c=>c.sql.startsWith('INSERT INTO daily_content_history'));
  assert.deepEqual(insert.params,['2026-12-20','abcdefghijk','manual',4]);
});

test('finalization reuses history, locks by date, and records the selected schedule item', async () => {
  const calls=[];
  const daily=loadDaily(async (sql,params)=>{calls.push({sql,params});return {rowCount:1,rows:[]};});
  const reused=await daily.finalizeDay({query:async(sql,params)=>{calls.push({sql,params});if(sql.includes('SELECT content_id,selection_type,guide_version FROM daily_content_history'))return {rowCount:1,rows:[{content_id:'oldcontent1',selection_type:'weekly',guide_version:3}]};return {rowCount:1,rows:[]};}},'2026-12-20',8);
  assert.equal(reused.existing,true); assert.equal(reused.content_id,'oldcontent1');
  assert.match(calls[0].sql,/pg_advisory_xact_lock/); assert.deepEqual(calls[0].params,['shadowing-daily:2026-12-20']);
  assert.equal(calls.filter(c=>c.sql.startsWith('INSERT INTO daily_content_history')).length,0);
});

test('finalized history rejects a different manual override even when no dependent records exist', async () => {
  const calls=[];
  const daily=loadDaily(async(sql,params)=>{calls.push({sql,params});if(sql.includes('SELECT content_id FROM daily_content_history'))return {rowCount:1,rows:[{content_id:'oldcontent1'}]};if(sql.includes('FROM contents WHERE id='))return {rowCount:1,rows:[{id:'newcontent2'}]};return {rowCount:1,rows:[]};});
  const res=response();
  await daily({method:'POST',body:{date:'2026-12-20',action:'override',contentId:'newcontent2'}},res);
  assert.equal(res.statusCode,409); assert.match(res.body.error,/historical assignment cannot change/);
  assert.ok(calls.some(c=>c.sql==='BEGIN')); assert.ok(calls.some(c=>c.sql==='ROLLBACK'));
  assert.equal(calls.some(c=>c.sql.includes('UPDATE daily_content_history')),false);
  assert.equal(calls.some(c=>c.sql==='COMMIT'),false);
});

test('admin readonly player request bypasses the learner finalization endpoint', () => {
  const player=fs.readFileSync(path.resolve('index.html'),'utf8');
  assert.match(player,/if \(!requestedId\)\s*\{[\s\S]*?fetch\('\/api\/today-recommendation'/);
  assert.match(player,/requestedId && published\.length/);
  assert.match(player,/get\('readonly'\) === '1'/);
});

test('learner yesterday Review reads daily finalized history content', () => {
  const source=fs.readFileSync(path.resolve('api/yesterday-review.js'),'utf8');
  assert.match(source,/FROM daily_content_history h JOIN contents c ON c\.id=h\.content_id/);
  assert.match(source,/WHERE h\.learning_date=\(\$1::date-1\)/);
  assert.doesNotMatch(source,/finalizeDay/);
});

test('latest enabled schedule is selected by descending ID in automatic delivery', () => {
  const source=fs.readFileSync(recommendationPath,'utf8');
  assert.match(source,/WHERE enabled = true\s+ORDER BY id DESC LIMIT 1/);
  assert.match(source,/SELECT id FROM learning_schedules WHERE enabled=true ORDER BY id DESC LIMIT 1/);
});
