'use strict';

function httpError(status, code, message, details) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  if (details !== undefined) err.details = details;
  return err;
}

function errorPayload(err) {
  const status = Number(err && err.status) >= 400 && Number(err && err.status) < 600
    ? Number(err.status)
    : (err && err.code === 'not_found' ? 404 : 500);
  let code = err && err.code ? String(err.code) : '';
  if (!code || /^\d+$/.test(code)) {
    code = status === 400 ? 'bad_request' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : status === 413 ? 'payload_too_large' : 'internal_error';
  }
  const out = { error: code, message: (err && err.message) || 'internal error' };
  if (err && err.details !== undefined) out.details = err.details;
  return { status, body: out };
}

/**
 * 注册 /api/organize 全部路由。
 * 现有 routes.js 的 add 接受 RegExp；match[1] 为路径参数。
 */
function registerOrganizeRoutes({ ctx, add, readJson, sendJson }) {
  const manager = () => {
    if (!ctx.organize) throw httpError(503, 'unavailable', '影视整理功能未初始化');
    return ctx.organize;
  };
  const wrap = (handler) => async (req, res, url, match) => {
    try {
      await handler(req, res, url, match || []);
    } catch (err) {
      const { status, body } = errorPayload(err);
      sendJson(res, status, body);
    }
  };
  const bodyOf = async (req) => {
    const body = await readJson(req);
    return body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  };
  const idOf = (match) => {
    try {
      return decodeURIComponent(String(match && match[1] || ''));
    } catch {
      return String(match && match[1] || '');
    }
  };

  add('GET', /^\/api\/organize$/, wrap(async (req, res) => {
    const m = manager();
    const st = m.getStatus();
    sendJson(res, 200, {
      settings: m.getPublicSettings(),
      status: st,
      throttle: st.throttle,
      strategy: st.strategy,
      dependencies: st.dependencies,
    });
  }));

  add('POST', /^\/api\/organize\/settings$/, wrap(async (req, res) => {
    const m = manager();
    const result = await m.saveSettings(await bodyOf(req));
    sendJson(res, 200, result);
  }));

  add('POST', /^\/api\/organize\/tmdb\/test$/, wrap(async (req, res) => {
    const m = manager();
    sendJson(res, 200, await m.testTmdb(await bodyOf(req)));
  }));

  add('POST', /^\/api\/organize\/tmdb\/search$/, wrap(async (req, res) => {
    const m = manager();
    sendJson(res, 200, await m.searchTmdb(await bodyOf(req)));
  }));

  add('GET', /^\/api\/organize\/category-strategy$/, wrap(async (req, res) => {
    sendJson(res, 200, manager().getStrategy());
  }));

  add('POST', /^\/api\/organize\/category-strategy\/validate$/, wrap(async (req, res) => {
    const m = manager();
    const body = await bodyOf(req);
    const checked = await m.validateStrategy(body.yaml);
    sendJson(res, 200, {
      ok: Boolean(checked && checked.ok),
      errors: (checked && checked.errors) || [],
      warnings: (checked && checked.warnings) || [],
    });
  }));

  add('POST', /^\/api\/organize\/category-strategy\/reset$/, wrap(async (req, res) => {
    sendJson(res, 200, await manager().resetStrategy());
  }));

  add('POST', /^\/api\/organize\/category-strategy$/, wrap(async (req, res) => {
    const m = manager();
    const body = await bodyOf(req);
    if (typeof body.yaml !== 'string') throw httpError(400, 'bad_request', '缺少策略文本 yaml');
    sendJson(res, 200, await m.validateAndSaveStrategy(body.yaml));
  }));

  add('GET', /^\/api\/organize\/dirs$/, wrap(async (req, res, url) => {
    const cid = url.searchParams.get('cid') || '0';
    sendJson(res, 200, await manager().dirs(cid));
  }));

  add('POST', /^\/api\/organize\/scan$/, wrap(async (req, res) => {
    const m = manager();
    const body = await bodyOf(req);
    const result = await m.scan({ refreshSources: body.refreshSources === true });
    sendJson(res, 202, { jobId: result.jobId });
  }));

  add('GET', /^\/api\/organize\/plan\/([^/]+)$/, wrap(async (req, res, url, match) => {
    const m = manager();
    const id = idOf(match);
    const plan = await m.readPlan(id);
    if (!plan) throw httpError(404, 'not_found', '计划不存在');
    sendJson(res, 200, { plan, stale: Boolean(plan.stale), staleReason: plan.staleReason || '' });
  }));

  add('POST', /^\/api\/organize\/plan\/([^/]+)\/override$/, wrap(async (req, res, url, match) => {
    const m = manager();
    const id = idOf(match);
    sendJson(res, 200, await m.override(id, await bodyOf(req)));
  }));

  add('POST', /^\/api\/organize\/execute$/, wrap(async (req, res) => {
    const m = manager();
    const body = await bodyOf(req);
    const result = await m.execute(body.jobId, body);
    sendJson(res, 202, result);
  }));

  add('POST', /^\/api\/organize\/jobs\/([^/]+)\/pause$/, wrap(async (req, res, url, match) => {
    const m = manager();
    sendJson(res, 200, await m.pause(idOf(match)));
  }));

  add('POST', /^\/api\/organize\/jobs\/([^/]+)\/resume$/, wrap(async (req, res, url, match) => {
    const m = manager();
    sendJson(res, 202, await m.resume(idOf(match)));
  }));

  add('POST', /^\/api\/organize\/jobs\/([^/]+)\/cancel$/, wrap(async (req, res, url, match) => {
    const m = manager();
    sendJson(res, 200, await m.cancel(idOf(match)));
  }));

  add('POST', /^\/api\/organize\/jobs\/([^/]+)\/retry$/, wrap(async (req, res, url, match) => {
    const m = manager();
    const id = idOf(match);
    const body = await bodyOf(req);
    sendJson(res, 202, await m.retry(id, body));
  }));

  add('GET', /^\/api\/organize\/history$/, wrap(async (req, res, url) => {
    const m = manager();
    const limit = Number(url.searchParams.get('limit')) || 50;
    sendJson(res, 200, await m.history(limit));
  }));

  add('GET', /^\/api\/organize\/history\/([^/]+)$/, wrap(async (req, res, url, match) => {
    const m = manager();
    sendJson(res, 200, await m.historyDetail(idOf(match)));
  }));
}

module.exports = { registerOrganizeRoutes, errorPayload };
