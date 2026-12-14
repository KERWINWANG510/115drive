'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerOrganizeRoutes, errorPayload } = require('../lib/organize/routes');

function harness(manager) {
  const routes = [];
  const add = (method, pattern, handler) => routes.push({ method, pattern, handler });
  registerOrganizeRoutes({
    ctx: { organize: manager },
    add,
    readJson: async (req) => req.body || {},
    sendJson: (res, status, body) => { res.status = status; res.body = body; },
  });
  const find = (method, path) => {
    for (const r of routes) {
      if (r.method !== method) continue;
      const m = r.pattern.exec(path);
      if (m) return { handler: r.handler, match: m };
    }
    return null;
  };
  const call = async (method, path, { body, search = '' } = {}) => {
    const found = find(method, path);
    assert.ok(found, `route ${method} ${path} should exist`);
    const req = { method, body, headers: {}, url: path + search };
    const res = { status: 0, body: null };
    await found.handler(req, res, new URL('http://test' + path + search), found.match);
    return res;
  };
  return { routes, call };
}

test('organize routes: registers full API surface', () => {
  const { routes } = harness({});
  const listed = routes.map((r) => `${r.method} ${r.pattern.source}`);
  for (const expected of [
    'GET ^\\/api\\/organize$',
    'POST ^\\/api\\/organize\\/settings$',
    'POST ^\\/api\\/organize\\/tmdb\\/test$',
    'POST ^\\/api\\/organize\\/tmdb\\/search$',
    'GET ^\\/api\\/organize\\/category-strategy$',
    'POST ^\\/api\\/organize\\/category-strategy\\/validate$',
    'POST ^\\/api\\/organize\\/category-strategy\\/reset$',
    'GET ^\\/api\\/organize\\/dirs$',
    'POST ^\\/api\\/organize\\/scan$',
    'GET ^\\/api\\/organize\\/plan\\/([^/]+)$',
    'POST ^\\/api\\/organize\\/plan\\/([^/]+)\\/override$',
    'POST ^\\/api\\/organize\\/execute$',
    'POST ^\\/api\\/organize\\/jobs\\/([^/]+)\\/pause$',
    'POST ^\\/api\\/organize\\/jobs\\/([^/]+)\\/resume$',
    'POST ^\\/api\\/organize\\/jobs\\/([^/]+)\\/cancel$',
    'POST ^\\/api\\/organize\\/jobs\\/([^/]+)\\/retry$',
    'GET ^\\/api\\/organize\\/history$',
    'GET ^\\/api\\/organize\\/history\\/([^/]+)$',
  ]) {
    assert.ok(listed.includes(expected), `missing route: ${expected}`);
  }
  assert.equal(routes.length, 19);
});

test('organize routes: status, settings, scan, plan and execute delegate to manager', async () => {
  const calls = [];
  const manager = {
    getPublicSettings: () => ({ mode: 'move' }),
    getStatus: () => ({ state: 'idle', throttle: { cooldownMs: 0 }, strategy: { source: 'default' }, dependencies: { tmdb: true } }),
    saveSettings: async (patch) => { calls.push(['saveSettings', patch]); return { settings: { mode: 'copy' } }; },
    scan: async (opts) => { calls.push(['scan', opts]); return { jobId: 'j1' }; },
    readPlan: async (id) => (id === 'j1' ? { jobId: 'j1', items: [] } : null),
    execute: async (id, body) => { calls.push(['execute', id, body]); return { jobId: id }; },
  };
  const { call } = harness(manager);

  let res = await call('GET', '/api/organize');
  assert.equal(res.status, 200);
  assert.equal(res.body.settings.mode, 'move');
  assert.equal(res.body.throttle.cooldownMs, 0);
  assert.equal(res.body.status.state, 'idle');

  res = await call('POST', '/api/organize/settings', { body: { mode: 'copy' } });
  assert.equal(res.status, 200);
  assert.deepEqual(calls[0], ['saveSettings', { mode: 'copy' }]);

  res = await call('POST', '/api/organize/scan', { body: { refreshSources: true } });
  assert.equal(res.status, 202);
  assert.deepEqual(res.body, { jobId: 'j1' });
  assert.deepEqual(calls[1], ['scan', { refreshSources: true }]);

  res = await call('GET', '/api/organize/plan/j1');
  assert.equal(res.status, 200);
  assert.equal(res.body.plan.jobId, 'j1');
  assert.equal(res.body.stale, false);

  res = await call('GET', '/api/organize/plan/nope');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'not_found');

  res = await call('POST', '/api/organize/execute', { body: { jobId: 'j1', confirmOverwrite: true } });
  assert.equal(res.status, 202);
  assert.deepEqual(calls[2], ['execute', 'j1', { jobId: 'j1', confirmOverwrite: true }]);
});

test('organize routes: strategy validate/save and validation errors', async () => {
  const manager = {
    validateStrategy: async (yaml) => ({ ok: !/bad/.test(yaml), errors: /bad/.test(yaml) ? [{ line: 1, message: 'bad' }] : [], warnings: [] }),
    validateAndSaveStrategy: async (yaml) => ({ saved: true, yaml }),
    getStrategy: () => ({ yaml: 'x', source: 'default' }),
    resetStrategy: async () => ({ reset: true }),
  };
  const { call } = harness(manager);

  let res = await call('POST', '/api/organize/category-strategy/validate', { body: { yaml: 'bad' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.errors[0].message, 'bad');

  res = await call('POST', '/api/organize/category-strategy', { body: { yaml: 'good' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.saved, true);

  res = await call('POST', '/api/organize/category-strategy', { body: {} });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'bad_request');

  res = await call('GET', '/api/organize/category-strategy');
  assert.equal(res.status, 200);
  assert.equal(res.body.source, 'default');
});

test('organize routes: manager unavailable and error mapping', async () => {
  const { call } = harness(null);
  let res = await call('GET', '/api/organize');
  assert.equal(res.status, 503);
  assert.equal(res.body.error, 'unavailable');

  const conflict = Object.assign(new Error('job busy'), { status: 409, code: 'job_busy', details: { activeJob: 'x' } });
  const h = harness({ scan: async () => { throw conflict; } });
  res = await h.call('POST', '/api/organize/scan', { body: {} });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'job_busy');
  assert.deepEqual(res.body.details, { activeJob: 'x' });
});

test('organize routes: history defaults and errorPayload status coercion', async () => {
  let captured = null;
  const h = harness({ history: async (limit) => { captured = limit; return { items: [], limit }; } });
  let res = await h.call('GET', '/api/organize/history');
  assert.equal(res.status, 200);
  assert.equal(captured, 50);
  res = await h.call('GET', '/api/organize/history', { search: '?limit=7' });
  assert.equal(captured, 7);

  assert.equal(errorPayload({ code: 'not_found' }).status, 404);
  assert.equal(errorPayload(new Error('x')).status, 500);
  assert.equal(errorPayload(Object.assign(new Error('x'), { status: 400, code: '400' })).body.error, 'bad_request');
  assert.equal(errorPayload(Object.assign(new Error('x'), { status: 413 })).body.error, 'payload_too_large');
});
