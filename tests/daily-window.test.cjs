'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),Module=require('node:module');
const dailyPath=path.join(process.cwd(),'lib/admin-handlers/admin-daily.js'),original=Module._load;
const row=rows=>({rowCount:rows.length,rows});
function loadDaily(){delete require.cache[dailyPath];Module._load=function(req,parent){if(req==='../db'&&parent?.filename===dailyPath)return{getPool:()=>({connect:async()=>({query:async()=>row([]),release(){}})})};if(req==='../admin-auth'&&parent?.filename===dailyPath)return{requireAdmin:async()=>true};return original.apply(this,arguments)};try{return require(dailyPath)}finally{Module._load=original}}
function date(start,n){return new Date(Date.parse(start+'T00:00:00Z')+n*86400000).toISOString().slice(0,10)}
function mockClient(start,gap,scheduleStart='2020-01-01'){
 const existing=new Set(Array.from({length:30-gap},(_,i)=>date(start,i))),inserts=[];
 const client={query:async(sql,p=[])=>{
  if(sql.includes('FROM daily_content_history WHERE learning_date BETWEEN'))return row([...existing].map(day=>({day})));
  if(sql.includes('SELECT start_date FROM learning_schedules'))return row([{start_date:scheduleStart}]);
  if(sql.includes('FROM daily_schedule_overrides'))return row([]);
  if(sql.includes('pg_advisory_xact_lock'))return row([]);
  if(sql.startsWith('SELECT content_id,selection_type,guide_version,edit_locked_at'))return row([]);
  if(sql.includes('FROM daily_content_history h JOIN contents'))return row([]);
  if(sql.includes('SELECT id,mode,start_date,interval_days'))return row([{id:9,mode:'rotation',start_date:scheduleStart,interval_days:1,enabled:true}]);
  if(sql.includes('FROM schedule_contents'))return row([{id:'abcdefghijk',title:'Lesson'}]);
  if(sql.includes('SELECT id FROM contents WHERE id=$1'))return row([{id:'abcdefghijk'}]);
  if(sql.includes('SELECT version FROM study_guides'))return row([{version:4}]);
  if(sql.startsWith('INSERT INTO daily_content_history')){inserts.push({sql,p});existing.add(p[0]);return row([])}
  return row([]);
 }};return{client,existing,inserts};
}
for(const gap of [0,1,3,7,30])test(`rolling window adds only ${gap} missing dates`,async()=>{const start='2026-12-20',m=mockClient(start,gap);assert.equal(await loadDaily().prefinalizeWindow(m.client,start,9),gap);assert.equal(m.inserts.length,gap);assert.equal(m.existing.size,30);assert.ok(m.inserts.every(x=>x.sql.includes('edit_locked_at')&&x.p[3]===4))});
test('year boundary and schedule start include only eligible dates',async()=>{const m=mockClient('2026-12-20',30,'2027-01-01');assert.equal(await loadDaily().prefinalizeWindow(m.client,'2026-12-20',9),18);assert.equal(m.inserts[0].p[0],'2027-01-01');assert.equal(m.inserts.at(-1).p[0],'2027-01-18')});
