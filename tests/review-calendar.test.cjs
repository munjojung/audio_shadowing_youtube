'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const apiPath = path.resolve('api/review-calendar.js');
const originalLoad = Module._load;

const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date());

const addDays = (date, offset) => {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

const yesterday = addDays(today, -1);
const tomorrow = addDays(today, 1);

function createHandler(rows, queries, options = {}) {
  const mockPool = {
    query: async (sql, params) => {
      queries.push({ sql, params });

      if (sql.includes('ORDER BY h.learning_date')) {
        const cutoff = params[1];
        return {
          rows: rows.filter(r =>
            r.date.startsWith(params[0].slice(0, 7)) &&
            r.date <= cutoff &&
            r.finalized &&
            r.published &&
            r.hasMedia
          )
        };
      }

      const date = params[0];
      const item = rows.find(r =>
        r.date === date &&
        r.finalized &&
        r.published &&
        r.hasMedia
      );

      return {
        rowCount: item ? 1 : 0,
        rows: item ? [{
          content_id: item.content_id,
          title: item.title,
          version: 3,
          payload: { questions: [] }
        }] : []
      };
    }
  };

  delete require.cache[apiPath];

  Module._load = function(request, parent, isMain) {
    if (request === '../lib/db' && parent?.filename === apiPath) {
      return { getPool: () => mockPool };
    }
    if (request === '../lib/admin-auth' && parent?.filename === apiPath) {
      return { requireAdmin: async (req, res) => {
        if (options.admin) return true;
        res.status(401).json({ ok: false, error: 'Unauthorized' });
        return false;
      } };
    }
    return originalLoad.apply(this, arguments);
  };

  try {
    return require(apiPath);
  } finally {
    Module._load = originalLoad;
  }
}

function createExplicitHandler(outcome, queries, options = {}) {
  const mockPool = { query: async (sql, params) => {
    queries.push({ sql, params });
    if (options.published === false) return { rowCount: 0, rows: [] };
    return { rowCount: 1, rows: [{ content_id: params[0], title: 'Projected lesson', version: 2, payload: { questions: [] } }] };
  } };
  delete require.cache[apiPath];
  Module._load = function(request, parent, isMain) {
    if (request === '../lib/db' && parent?.filename === apiPath) return { getPool: () => mockPool };
    if (request === '../lib/admin-auth' && parent?.filename === apiPath) return { requireAdmin: async (_req, res) => {
      if (options.admin) return true;
      res.status(401).json({ ok: false, error: 'Unauthorized' }); return false;
    } };
    return originalLoad.apply(this, arguments);
  };
  try { return require(apiPath); } finally { Module._load = originalLoad; }
}

async function invoke(handler, query) {
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; }
  };

  await handler({ method: 'GET', query }, res);
  return res;
}

test('calendar includes finalized today and yesterday, excludes future and unfinalized', async () => {
  const rows = [
    { date: yesterday, content_id: 'yesterday', title: 'Yesterday', finalized: true, published: true, hasMedia: true },
    { date: today, content_id: 'today', title: 'Today', finalized: true, published: true, hasMedia: true },
    { date: today, content_id: 'draft', title: 'Draft', finalized: false, published: true, hasMedia: true },
    { date: tomorrow, content_id: 'future', title: 'Future', finalized: true, published: true, hasMedia: true }
  ];

  const queries = [];
  const handler = createHandler(rows, queries);
  const result = await invoke(handler, { month: today.slice(0, 7) });

  assert.equal(result.statusCode, 200);
  assert.ok(result.body.days.some(x => x.content_id === 'today'));
  assert.ok(!result.body.days.some(x => x.content_id === 'future'));
  assert.ok(!result.body.days.some(x => x.content_id === 'draft'));

  assert.ok(
    queries[0].sql.includes('h.learning_date <= $2::date'),
    'SQL must include today'
  );
});

test('today detail is allowed, tomorrow detail is rejected', async () => {
  const queries = [];
  const handler = createHandler([
    { date: today, content_id: 'today', title: 'Today', finalized: true, published: true, hasMedia: true }
  ], queries);

  const current = await invoke(handler, { date: today });
  assert.equal(current.statusCode, 200);
  assert.equal(current.body.contentId, 'today');

  const future = await invoke(handler, { date: tomorrow });
  assert.equal(future.statusCode, 404);
  assert.equal(queries.length, 1);
});

test('projected 2026-12-13 assignment opens published review for 2026-12-12 by explicit content ID', async () => {
  const queries = [];
  const handler = createExplicitHandler(null, queries, { admin: true });
  const result = await invoke(handler, { date: '2026-12-12', content: '7MFVtRS1fRw', readonly: '1' });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.date, '2026-12-12');
  assert.equal(result.body.contentId, '7MFVtRS1fRw');
  assert.match(queries[0].sql, /c\.status='published'/);
  assert.match(queries[0].sql, /review_guides WHERE content_id=c\.id AND status='published'/);
  assert.deepEqual(queries[0].params, ['7MFVtRS1fRw']);
});

test('explicit content lookup requires admin authentication; readonly is not authentication', async () => {
  const queries = [];
  const handler = createExplicitHandler(null, queries);
  const result = await invoke(handler, { date: '2026-12-12', content: '7MFVtRS1fRw', readonly: '1' });
  assert.equal(result.statusCode, 401);
  assert.equal(queries.length, 0);
});

test('invalid and missing content IDs cannot resolve an explicit review', async () => {
  const queries = [];
  const handler = createHandler([], queries, { admin: true });
  const invalid = await invoke(handler, { date: '2026-12-12', content: 'bad', readonly: '1' });
  assert.equal(invalid.statusCode, 400);
  const missing = await invoke(handler, { date: '2026-12-12' });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.body.error, 'No finalized lesson for this date');
  assert.equal(queries.length, 1);
  assert.deepEqual(queries[0].params, ['2026-12-12']);
});

test('explicit lookup rejects unpublished or unavailable review content without fallback', async () => {
  const queries = [];
  const handler = createExplicitHandler(null, queries, { admin: true, published: false });
  const result = await invoke(handler, { date: '2026-12-12', content: '7MFVtRS1fRw' });
  assert.equal(result.statusCode, 404);
  assert.equal(result.body.error, 'No published review for requested content');
  assert.equal(queries.length, 1);
});

test('learning link preserves explicit content and player rejects invalid IDs without unrelated fallback', () => {
  const calendar = require('node:fs').readFileSync(path.resolve('admin-calendar.html'), 'utf8');
  const player = require('node:fs').readFileSync(path.resolve('index.html'), 'utf8');
  assert.match(calendar, /\/\?content='\+encodeURIComponent\(d\.learning\.contentId\)\+'&readonly=1/);
  assert.match(player, /let selected = requestedId \? published\.find\(item => item\.id === requestedId\) : null/);
  assert.match(player, /if \(!selected\) throw new Error/);
});
