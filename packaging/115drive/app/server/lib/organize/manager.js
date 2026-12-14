'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const {
  normalizeOrganizeSettings,
  normalizeTargetRoot,
  publicOrganizeSettings,
  settingsSignature,
  validateMetadataUrls,
} = require('./settings');
const { createPlanner } = require('./planner');
const { createExecutor, sanitizeError } = require('./executor');

const CATEGORY_MODULE = require('./category-strategy');
const TMDB_MODULE = require('./tmdb');
const { validateTemplate } = require('./template');

const MAX_STRATEGY_BYTES = 256 * 1024;
const HISTORY_LIMIT = 100;
const ACTIVE_STATES = new Set(['queued', 'scanning', 'executing', 'running', 'paused', 'paused-by-throttle']);
const TERMINAL_STATES = new Set(['completed', 'failed', 'cancelled', 'interrupted', 'rate-limited']);
const IMMUTABLE_KEYS = new Set([
  'targetRoot', 'sourceFolders', 'mode', 'mediaTypes', 'categoryEnabled', 'movieTemplate', 'tvTemplate',
  'overwrite', 'extensions', 'excludeWords', 'minSizeMB', 'maxDepth', 'maxItems', 'metadata',
]);

function httpError(status, code, message, details) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  if (details !== undefined) err.details = details;
  return err;
}

function nowIso(ms) {
  const d = new Date(Number(ms) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function makeJobId(nowMs) {
  const d = new Date(Number(nowMs) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `${stamp}-${crypto.randomBytes(3).toString('hex')}`;
}

function builtinYaml() {
  const candidates = [
    CATEGORY_MODULE.DEFAULT_YAML,
    CATEGORY_MODULE.DEFAULT_STRATEGY_YAML,
    CATEGORY_MODULE.DEFAULT_STRATEGY,
  ];
  for (const v of candidates) {
    if (typeof v === 'string' && v.trim()) return v;
  }
  try {
    return fs.readFileSync(path.join(__dirname, 'category-strategy-default.yaml'), 'utf8');
  } catch {
    return '';
  }
}

function parseCategoryYaml(yaml) {
  if (typeof CATEGORY_MODULE.parseStrategyYaml !== 'function') return null;
  try {
    const out = CATEGORY_MODULE.parseStrategyYaml(yaml);
    return out && out.categories ? out : (out && out.strategy ? out.strategy : out);
  } catch {
    return null;
  }
}

function emptyCategories() {
  return { movie: [], tv: [] };
}

// 分类策略的 categories 统一为 { movie: Category[], tv: Category[] }；
// 兼容旧数组形态（当作电影列表），避免测试/旧缓存把对象和数组混用。
function normalizeCategories(value) {
  if (Array.isArray(value)) return { movie: value, tv: [] };
  if (value && typeof value === 'object') {
    return {
      movie: Array.isArray(value.movie) ? value.movie : [],
      tv: Array.isArray(value.tv) ? value.tv : [],
    };
  }
  return emptyCategories();
}

function validateCategoryYaml(yaml) {
  if (typeof CATEGORY_MODULE.validateStrategy !== 'function') {
    return { ok: false, errors: [{ message: '分类策略模块不可用' }], warnings: [], categories: emptyCategories() };
  }
  let res;
  try {
    res = CATEGORY_MODULE.validateStrategy(yaml);
  } catch (err) {
    return { ok: false, errors: [{ message: err.message || String(err) }], warnings: [], categories: emptyCategories() };
  }
  if (Array.isArray(res)) {
    return { ok: res.length === 0, errors: res, warnings: [], categories: emptyCategories() };
  }
  const errors = Array.isArray(res.errors) ? res.errors : [];
  const parsed = res.parsed || res.strategy || null;
  const categories = normalizeCategories(res.categories || (parsed && parsed.categories));
  return {
    ok: res.ok === true || (res.ok == null && errors.length === 0),
    errors,
    warnings: Array.isArray(res.warnings) ? res.warnings : [],
    categories,
    parsed: parsed ? { ...parsed, categories: normalizeCategories(parsed.categories || categories) } : null,
  };
}

function hashYaml(yaml) {
  return crypto.createHash('sha256').update(String(yaml || '')).digest('hex');
}

function summarizePlan(plan) {
  if (!plan) return null;
  return {
    jobId: plan.jobId,
    state: plan.state,
    phase: plan.phase,
    auto: Boolean(plan.auto),
    counts: plan.counts || {},
    createdAt: plan.createdAt || 0,
    updatedAt: plan.updatedAt || 0,
    stale: Boolean(plan.stale),
    staleReason: plan.staleReason || '',
    pauseReason: plan.pauseReason || '',
    lastThrottleError: plan.lastThrottleError || null,
    error: plan.error || null,
    linkage: plan.linkage || null,
    estimated: plan.estimated || null,
    activeBatchIndex: plan.activeBatchIndex || 0,
    batchCount: Array.isArray(plan.batches) ? plan.batches.length : 0,
  };
}

function historyEntry(plan) {
  return {
    ...summarizePlan(plan),
    finishedAt: plan.finishedAt || plan.updatedAt || 0,
    sources: Array.isArray(plan.sourceFolders) ? plan.sourceFolders.map((f) => ({ cid: f.cid, name: f.name, path: f.path })) : [],
  };
}

function delayToTime(nowMs, hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || ''));
  const hour = m ? Number(m[1]) : 3;
  const minute = m ? Number(m[2]) : 0;
  const d = new Date(nowMs);
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute, 0, 0);
  if (next.getTime() <= nowMs) next.setDate(next.getDate() + 1);
  return next.getTime();
}

function createOrganizeManager({
  store,
  settingsStore,
  getApi,
  getLimits,
  getStrmConfig,
  getStrmBaseUrl,
  index,
  strm,
  mediaProxy,
  logger,
  dataDir,
  now = () => Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  timers = { setTimeout, clearTimeout },
  createTmdb: createTmdbOverride,
  createPlanner: createPlannerOverride,
  createExecutor: createExecutorOverride,
  autoRunDelayMs = 0,
} = {}) {
  if (!store) throw new Error('organize manager: store 不能为空');
  if (!settingsStore) throw new Error('organize manager: settingsStore 不能为空');
  const log = logger || { info() {}, warn() {}, error() {} };

  let settings = normalizeOrganizeSettings(settingsStore.get('organize') || {});
  let strategyState = null;
  let historyList = [];
  let autoState = { lastRunAt: 0, lastResult: '' };
  let currentPlan = null;
  let activeJob = null;
  let runPromise = null;
  let scanPromise = null;
  let scanAuto = false;
  let pauseRequested = false;
  let cancelRequested = false;
  let timer = null;
  let loaded = false;
  let closed = false;
  let tmdb = null;
  let planner = null;
  let executor = null;

  function api() {
    const a = typeof getApi === 'function' ? getApi() : getApi;
    return a || null;
  }

  function limits() {
    return (typeof getLimits === 'function' ? getLimits() : getLimits) || {};
  }

  function strategyYamlFor(kind) {
    if (kind === 'custom') {
      try {
        return fs.readFileSync(store.paths.strategy, 'utf8');
      } catch {
        return '';
      }
    }
    return builtinYaml();
  }

  function setStrategyState(source, yaml) {
    const validation = validateCategoryYaml(yaml);
    if (!validation.ok) {
      return {
        source,
        effective: 'builtin',
        ok: false,
        yaml,
        categories: emptyCategories(),
        errors: validation.errors,
        warnings: validation.warnings,
        hash: hashYaml(yaml),
        parsed: null,
      };
    }
    const parsedBase = validation.parsed || parseCategoryYaml(yaml) || { categories: validation.categories };
    const categories = normalizeCategories(
      (parsedBase && parsedBase.categories) || validation.categories,
    );
    const parsed = { ...(parsedBase || {}), categories };
    return {
      source,
      effective: source === 'custom' ? 'custom' : 'builtin',
      ok: true,
      yaml,
      categories,
      errors: [],
      warnings: validation.warnings || [],
      hash: hashYaml(yaml),
      parsed,
    };
  }

  function loadBuiltinStrategy() {
    const st = setStrategyState('builtin', builtinYaml());
    strategyState = st;
    return st;
  }

  async function loadCustomOrBuiltinStrategy() {
    let custom = '';
    try {
      custom = await store.readStrategy();
    } catch {
      custom = '';
    }
    if (custom && custom.trim()) {
      const st = setStrategyState('custom', custom);
      if (st.ok) {
        strategyState = st;
        return st;
      }
      log.warn('[115drive] organize: 自定义分类策略校验失败，使用内置默认');
      const builtin = setStrategyState('builtin', builtinYaml());
      strategyState = {
        ...builtin,
        source: 'custom',
        effective: 'builtin',
        yaml: custom,
        errors: st.errors,
        warnings: st.warnings,
        hash: hashYaml(custom),
        parsed: builtin.parsed,
        categories: builtin.categories,
      };
      return strategyState;
    }
    return loadBuiltinStrategy();
  }

  function effectiveStrategy() {
    const st = strategyState || loadBuiltinStrategy();
    return st.parsed || { categories: st.categories || [] };
  }

  function createRuntime() {
    if (!tmdb) {
      const factory = createTmdbOverride || TMDB_MODULE.createTmdb;
      if (typeof factory === 'function') {
        tmdb = factory({
          getSettings: () => settings,
          getLimits: limits,
          logger: log,
          dataDir: store.paths.root,
          now,
        });
      }
    }
    if (!planner) {
      const factory = createPlannerOverride || createPlanner;
      planner = factory({
        api: api(),
        index,
        tmdb,
        getSettings: () => settings,
        getStrategy: effectiveStrategy,
        logger: log,
        now,
        sleep,
      });
    }
    if (!executor) {
      const factory = createExecutorOverride || createExecutor;
      executor = factory({
        api: api(),
        index,
        planner,
        mediaProxy,
        getSettings: () => settings,
        getLimits: limits,
        logger: log,
        now,
        sleep,
        onProgress: () => {},
        onUpdate: (plan) => {
          if (plan && plan.jobId) {
            currentPlan = plan;
            if (activeJob && activeJob.jobId === plan.jobId) activeJob = plan;
            store.writePlan(plan).catch((err) => log.warn(`[115drive] organize: 写计划失败：${err.message}`));
          }
        },
        isPauseRequested: () => pauseRequested,
        isCancelRequested: () => cancelRequested,
        checkAccount: () => {
          const a = api();
          const uid = String((a && a.userId) || '');
          if (activeJob && activeJob.accountUid && uid && String(activeJob.accountUid) !== uid) {
            return { ok: false, message: '115 账号已切换，请重新扫描' };
          }
          return { ok: true };
        },
      });
    }
    return { tmdb, planner, executor };
  }

  function persistPlan(plan, { write = true } = {}) {
    if (!plan) return Promise.resolve();
    plan.updatedAt = now();
    if (currentPlan && currentPlan.jobId === plan.jobId) currentPlan = plan;
    if (activeJob && activeJob.jobId === plan.jobId) activeJob = plan;
    if (!write) return Promise.resolve();
    return store.writePlan(plan).catch((err) => {
      log.warn(`[115drive] organize: 写计划失败：${err.message}`);
    });
  }

  async function addHistory(plan) {
    if (!plan) return;
    if (!plan.finishedAt) plan.finishedAt = now();
    const entry = historyEntry(plan);
    const list = historyList.filter((h) => h && h.jobId !== plan.jobId);
    list.unshift(entry);
    historyList = list.slice(0, HISTORY_LIMIT);
    await store.saveHistory(historyList).catch((err) => log.warn(`[115drive] organize: 写历史失败：${err.message}`));
    await store.prune({ keepHistory: HISTORY_LIMIT, keepPlans: 100, maxAgeDays: 30 }).catch(() => {});
  }

  async function finishTerminal(plan) {
    if (!plan) return plan;
    plan.finishedAt = plan.finishedAt || now();
    plan.state = TERMINAL_STATES.has(plan.state) ? plan.state : (plan.state || 'failed');
    plan.phase = plan.phase || 'execute';
    await persistPlan(plan);
    await addHistory(plan);
    if (activeJob && activeJob.jobId === plan.jobId) activeJob = null;
    currentPlan = plan;
    return plan;
  }

  /** 整理完成后的 STRM 联动：已配置 STRM 输出目录时增量重建；失败只记录，不改变任务终态。 */
  async function linkStrm(plan) {
    if (!plan) return plan;
    plan.linkage = plan.linkage || { index: 'skipped', strm: 'skipped', mediaProxy: 'skipped', details: [] };
    if (!Array.isArray(plan.linkage.details)) plan.linkage.details = [];
    const changed = (plan.items || []).some((it) => ['done', 'partial'].includes(it.status));
    if (!changed) {
      plan.linkage.strm = 'skipped';
      return plan;
    }
    if (!strm || typeof strm.scan !== 'function') {
      plan.linkage.strm = 'skipped';
      return plan;
    }
    const cfg = (typeof getStrmConfig === 'function' ? getStrmConfig() : null) || {};
    if (!String(cfg.dir || '').trim()) {
      plan.linkage.strm = 'skipped';
      return plan;
    }
    const base = typeof getStrmBaseUrl === 'function' ? String(getStrmBaseUrl() || '').trim() : '';
    if (!base) {
      plan.linkage.strm = 'failed';
      plan.linkage.details.push('STRM 增量重建失败：无法确定播放地址（请检查安装端口/STRM 访问地址）');
      return plan;
    }
    try {
      await strm.scan({ baseUrl: base, mode: 'incremental' });
      plan.linkage.strm = 'ok';
    } catch (err) {
      plan.linkage.strm = 'failed';
      plan.linkage.details.push(`STRM 增量重建失败：${sanitizeError(err)}`);
    }
    return plan;
  }

  function taskSummary(plan) {
    if (!plan) return null;
    const total = Array.isArray(plan.items) ? plan.items.length : 0;
    const done = Array.isArray(plan.items)
      ? plan.items.filter((it) => ['done', 'partial', 'failed', 'excluded', 'skipped'].includes(it.status)).length
      : 0;
    const batches = Array.isArray(plan.batches) ? plan.batches : [];
    const doneBatches = batches.filter((b) => ['done', 'partial', 'failed', 'skipped'].includes(b.state)).length;
    return {
      jobId: plan.jobId,
      state: plan.state,
      phase: plan.phase,
      auto: Boolean(plan.auto),
      counts: plan.counts || {},
      progress: { done, total, batches: doneBatches, totalBatches: batches.length },
      updatedAt: plan.updatedAt || 0,
      pauseReason: plan.pauseReason || '',
      lastThrottleError: plan.lastThrottleError || null,
      stale: Boolean(plan.stale),
    };
  }

  function getStrategy() {
    const st = strategyState || loadBuiltinStrategy();
    return {
      source: st.source,
      effective: st.effective,
      ok: st.ok,
      yaml: st.yaml,
      categories: st.categories || [],
      errors: st.errors || [],
      warnings: st.warnings || [],
      hash: st.hash,
    };
  }

  function getPublicSettings() {
    return publicOrganizeSettings(settings);
  }

  function getStatus() {
    const a = api();
    const snap = a && a.limiter && typeof a.limiter.snapshot === 'function' ? a.limiter.snapshot() : null;
    const active = activeJob || null;
    const last = active || currentPlan || null;
    const strmCfg = (typeof getStrmConfig === 'function' ? getStrmConfig() : null) || {};
    const hist = historyList.filter((h) => h && h.auto);
    const lastAuto = hist[0] || null;
    return {
      loaded,
      busy: Boolean(activeJob),
      activeJob: taskSummary(active),
      lastJob: taskSummary(last),
      stale: Boolean(currentPlan && currentPlan.stale),
      staleReason: (currentPlan && currentPlan.staleReason) || '',
      currentPlanId: currentPlan ? currentPlan.jobId : '',
      auto: {
        enabled: Boolean(settings.auto.enabled),
        mode: settings.auto.mode,
        nextRunAt: nextAutoRunAt(),
        lastRunAt: autoState.lastRunAt || (lastAuto ? lastAuto.finishedAt || lastAuto.updatedAt : 0) || 0,
        lastResult: autoState.lastResult || '',
      },
      strategy: {
        source: (strategyState || {}).source || 'builtin',
        effective: (strategyState || {}).effective || 'builtin',
        ok: strategyState ? strategyState.ok !== false : true,
        errors: (strategyState && strategyState.errors) || [],
        warnings: (strategyState && strategyState.warnings) || [],
        hash: (strategyState && strategyState.hash) || '',
      },
      dependencies: {
        loggedIn: Boolean(a && a.loggedIn),
        index: { ready: Boolean(index && index.ready) },
        strm: { configured: Boolean(strmCfg.dir), dir: strmCfg.dir || '' },
        tmdb: {
          enabled: Boolean(settings.metadata.tmdbEnabled),
          keyConfigured: Boolean(settings.metadata.tmdbKey),
        },
      },
      throttle: {
        global: snap || null,
        task: {
          jobId: active ? active.jobId : null,
          state: active ? active.state : (currentPlan ? currentPlan.state : ''),
          phase: active ? active.phase : (currentPlan ? currentPlan.phase : ''),
          paused: Boolean(active && ['paused', 'paused-by-throttle'].includes(active.state)),
          pauseReason: active ? active.pauseReason || '' : '',
          lastThrottleError: active ? active.lastThrottleError || null : null,
          cooldownRemainingMs: snap ? Number(snap.cooldownMs) || 0 : 0,
        },
      },
    };
  }

  function getPlan(jobId) {
    if (!jobId) return currentPlan;
    const id = String(jobId);
    if (currentPlan && currentPlan.jobId === id) return currentPlan;
    return null;
  }

  async function readPlan(jobId) {
    const id = String(jobId || '');
    if (!id) return currentPlan;
    if (currentPlan && currentPlan.jobId === id) return currentPlan;
    return store.readPlan(id);
  }

  function invalidatePlan(reason) {
    if (!currentPlan || !currentPlan.jobId) return false;
    if (currentPlan.state !== 'preview' && currentPlan.state !== 'interrupted') return false;
    currentPlan.stale = true;
    currentPlan.staleReason = String(reason || 'settings-changed');
    currentPlan.updatedAt = now();
    store.writePlan(currentPlan).catch(() => {});
    return true;
  }

  function ensureNoActive() {
    if (activeJob) {
      throw httpError(409, 'job_busy', '已有整理任务正在运行或暂停中，请先完成或取消', { jobId: activeJob.jobId });
    }
  }

  async function load() {
    if (loaded) return getStatus();
    await store.ensure();
    settings = normalizeOrganizeSettings(settingsStore.get('organize') || {});
    historyList = await store.loadHistory();
    autoState = await store.readAutoState();
    await loadCustomOrBuiltinStrategy();
    createRuntime();
    if (tmdb && typeof tmdb.configure === 'function') {
      try { tmdb.configure(settings); } catch { /* ignore */ }
    }
    // 恢复最近计划：运行中 -> interrupted；paused 保留锁；其余保持/作为最近任务
    let ids = [];
    try { ids = await store.listPlanIds(); } catch { ids = []; }
    if (ids.length) {
      const latest = await store.readPlan(ids[0]);
      if (latest) {
        currentPlan = latest;
        if (['queued', 'scanning', 'executing', 'running'].includes(latest.state)) {
          latest.state = 'interrupted';
          latest.phase = latest.phase || 'scan';
          latest.error = { code: 'interrupted', message: '应用重启，任务被中断；可重试未完成项' };
          latest.updatedAt = now();
          latest.finishedAt = latest.finishedAt || now();
          await store.writePlan(latest).catch(() => {});
          await addHistory(latest);
        } else if (['paused', 'paused-by-throttle'].includes(latest.state)) {
          activeJob = latest;
        }
      }
    }
    loaded = true;
    return getStatus();
  }

  // ------------------------------------------------------------ auto scheduler
  function nextAutoRunAt(nowMs = now()) {
    if (!settings.auto.enabled) return null;
    const sch = settings.auto.schedule || {};
    if (sch.mode === 'interval') {
      const base = Number(autoState.lastRunAt) || Number(nowMs);
      const hours = Math.max(1, Number(sch.hours) || 24);
      const next = base + hours * 3600 * 1000;
      return next <= Number(nowMs) ? Number(nowMs) + 1000 : next;
    }
    return delayToTime(Number(nowMs), sch.time || '03:00');
  }

  function scheduleAuto() {
    if (closed) return;
    if (timer) {
      try { timers.clearTimeout(timer); } catch { /* ignore */ }
      timer = null;
    }
    if (!settings.auto.enabled) return;
    const next = nextAutoRunAt();
    if (!next) return;
    const delay = Math.max(1000, Math.min(next - now(), 60 * 60 * 1000));
    timer = timers.setTimeout(() => {
      timer = null;
      tickAuto().catch((err) => log.warn(`[115drive] organize: 自动整理失败：${err.message}`));
    }, delay);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  async function tickAuto(nowMs = now()) {
    if (closed || !settings.auto.enabled) return { ran: false, reason: 'disabled' };
    if (activeJob) return { ran: false, reason: 'busy' };
    if (currentPlan && currentPlan.state === 'preview' && !currentPlan.stale) {
      return { ran: false, reason: 'preview-pending' };
    }
    if (!settings.sourceFolders.length) return { ran: false, reason: 'no-sources' };
    const next = nextAutoRunAt(nowMs);
    if (next && next > nowMs + 1500) return { ran: false, reason: 'not-due', nextRunAt: next };
    await runAuto();
    return { ran: true };
  }

  async function runAuto() {
    const { jobId } = await startScan({ auto: true });
    if (scanPromise) await scanPromise.catch(() => {});
    autoState = { ...autoState, lastRunAt: now() };
    try { await store.writeAutoState(autoState); } catch { /* ignore */ }
    scheduleAuto();
    return { jobId };
  }

  function start() {
    if (closed) return;
    scheduleAuto();
  }

  async function close() {
    closed = true;
    if (timer) {
      try { timers.clearTimeout(timer); } catch { /* ignore */ }
      timer = null;
    }
    if (activeJob) {
      cancelRequested = true;
      if (activeJob) activeJob.cancelRequested = true;
    }
    const pending = runPromise || scanPromise;
    if (pending) {
      await Promise.race([
        Promise.resolve(pending).catch(() => {}),
        sleep(5000),
      ]);
    }
    return true;
  }

  // ------------------------------------------------------------ strategy
  async function validateAndSaveStrategy(yaml) {
    const text = String(yaml == null ? '' : yaml);
    if (Buffer.byteLength(text, 'utf8') > MAX_STRATEGY_BYTES) {
      throw httpError(400, 'invalid_strategy', '分类策略过大（上限 256KB）', [{ message: '超过 256KB 上限' }]);
    }
    const checked = validateCategoryYaml(text);
    if (!checked.ok) {
      throw httpError(400, 'invalid_strategy', '分类策略校验失败', checked.errors);
    }
    await store.writeStrategy(text);
    const st = setStrategyState('custom', text);
    strategyState = st;
    invalidatePlan('strategy-changed');
    return getStrategy();
  }

  async function validateStrategy(yaml) {
    return validateCategoryYaml(String(yaml == null ? '' : yaml));
  }

  async function resetStrategy() {
    await store.deleteStrategy().catch(() => {});
    strategyState = loadBuiltinStrategy();
    invalidatePlan('strategy-reset');
    return getStrategy();
  }

  // ------------------------------------------------------------ settings
  async function saveSettings(patch = {}) {
    const p = patch && typeof patch === 'object' ? patch : {};
    if (activeJob) {
      const keys = Object.keys(p).filter((k) => k !== 'auto' && !(k === 'metadata' && p.metadata && Object.keys(p.metadata).length === 0));
      if (keys.length) {
        throw httpError(409, 'job_busy', '任务运行/暂停中，不能修改整理设置（仅可修改自动整理开关/计划）', { jobId: activeJob.jobId });
      }
      if (p.metadata !== undefined) {
        const metaKeys = Object.keys(p.metadata || {});
        if (metaKeys.length) {
          throw httpError(409, 'job_busy', '任务运行/暂停中，不能修改 TMDB 设置', { jobId: activeJob.jobId });
        }
      }
      if (p.auto === undefined) return { settings: getPublicSettings(), strategy: getStrategy() };
    }
    const oldSignature = settingsSignature(settings);
    const before = settings;
    const merged = JSON.parse(JSON.stringify(before));
    for (const key of ['mode', 'mediaTypes', 'categoryEnabled', 'movieTemplate', 'tvTemplate', 'overwrite', 'extensions', 'excludeWords', 'minSizeMB', 'maxDepth', 'maxItems']) {
      if (p[key] !== undefined) merged[key] = p[key];
    }
    let targetRootValidated = null;
    const targetRootChanged = p.targetRoot !== undefined;
    if (targetRootChanged) {
      const runtime = createRuntime();
      const rootCheck = await runtime.planner.validateTargetRoot(p.targetRoot);
      if (!rootCheck.ok) throw httpError(400, 'invalid_target_root', '整理目标目录校验失败', rootCheck.errors);
      targetRootValidated = rootCheck.targetRoot;
      merged.targetRoot = targetRootValidated;
    }
    const rootForSources = targetRootValidated || normalizeTargetRoot(merged.targetRoot);
    if (p.sourceFolders !== undefined) {
      if (!Array.isArray(p.sourceFolders)) throw httpError(400, 'invalid_sources', 'sourceFolders 必须是数组');
      const runtime = createRuntime();
      const valid = await runtime.planner.validateSourceFolders(p.sourceFolders, rootForSources);
      if (!valid.ok) throw httpError(400, 'invalid_sources', '来源文件夹校验失败', valid.errors);
      merged.sourceFolders = valid.folders;
    }
    if (p.metadata !== undefined) {
      const meta = p.metadata && typeof p.metadata === 'object' ? p.metadata : {};
      const nextMeta = { ...merged.metadata };
      for (const key of ['tmdbEnabled', 'tmdbBase', 'language']) {
        if (meta[key] !== undefined) nextMeta[key] = meta[key];
      }
      if (meta.tmdbKey) nextMeta.tmdbKey = String(meta.tmdbKey).trim();
      if (meta.clearTmdbKey === true) nextMeta.tmdbKey = '';
      if (meta.tmdbProxy) nextMeta.tmdbProxy = String(meta.tmdbProxy).trim();
      if (meta.clearTmdbProxy === true) nextMeta.tmdbProxy = '';
      merged.metadata = nextMeta;
    }
    if (p.clearTmdbKey === true) merged.metadata.tmdbKey = '';
    if (p.clearTmdbProxy === true) merged.metadata.tmdbProxy = '';
    if (p.tmdbKey) merged.metadata.tmdbKey = String(p.tmdbKey).trim();
    if (p.tmdbProxy) merged.metadata.tmdbProxy = String(p.tmdbProxy).trim();
    if (p.auto !== undefined) {
      const a = p.auto && typeof p.auto === 'object' ? p.auto : {};
      const prev = merged.auto || {};
      const prevSched = prev.schedule || {};
      const schedIn = a.schedule && typeof a.schedule === 'object' ? a.schedule : {};
      merged.auto = {
        ...prev,
        ...a,
        schedule: { ...prevSched, ...schedIn },
      };
    }
    const next = normalizeOrganizeSettings(merged);
    const urlErrors = validateMetadataUrls(next.metadata);
    if (urlErrors.length) throw httpError(400, 'invalid_metadata', 'TMDB 地址或代理无效', urlErrors);
    const movieCheck = validateTemplate(next.movieTemplate, 'movie');
    const tvCheck = validateTemplate(next.tvTemplate, 'tv');
    const templateErrors = [];
    if (movieCheck && movieCheck.errors && movieCheck.errors.length) templateErrors.push({ template: 'movie', errors: movieCheck.errors });
    if (tvCheck && tvCheck.errors && tvCheck.errors.length) templateErrors.push({ template: 'tv', errors: tvCheck.errors });
    if (templateErrors.length) throw httpError(400, 'invalid_template', '命名模板校验失败', templateErrors);
    // 重新校验来源（配置来自磁盘时可能已变更；目标根变化时也要重查重叠）
    if (next.sourceFolders.length) {
      const runtime = createRuntime();
      const valid = await runtime.planner.validateSourceFolders(next.sourceFolders, next.targetRoot);
      if (!valid.ok) throw httpError(400, 'invalid_sources', '来源文件夹校验失败', valid.errors);
      next.sourceFolders = valid.folders;
    }
    await settingsStore.set({ organize: next });
    await settingsStore.save();
    settings = next;
    if (tmdb && typeof tmdb.configure === 'function') {
      try { tmdb.configure(settings); } catch { /* ignore */ }
    }
    if (oldSignature !== settingsSignature(settings)) invalidatePlan('settings-changed');
    return { settings: getPublicSettings(), strategy: getStrategy() };
  }

  // ------------------------------------------------------------ TMDB / dirs
  async function testTmdb(body = {}) {
    const runtime = createRuntime();
    if (!runtime.tmdb || typeof runtime.tmdb.testConnection !== 'function') {
      throw httpError(502, 'tmdb_unavailable', 'TMDB 模块不可用');
    }
    const b = body && typeof body === 'object' ? body : {};
    const override = {};
    if (b.tmdbKey !== undefined && String(b.tmdbKey).trim()) override.tmdbKey = String(b.tmdbKey).trim();
    if (b.tmdbBase !== undefined) override.tmdbBase = String(b.tmdbBase).trim();
    if (b.tmdbProxy !== undefined && String(b.tmdbProxy).trim()) override.tmdbProxy = String(b.tmdbProxy).trim();
    if (b.clearTmdbKey === true) override.clearTmdbKey = true;
    if (b.clearTmdbProxy === true) override.clearTmdbProxy = true;
    return runtime.tmdb.testConnection(override);
  }

  async function searchTmdb(body = {}) {
    const b = body && typeof body === 'object' ? body : {};
    const mediaType = b.mediaType === 'tv' ? 'tv' : 'movie';
    const query = String(b.query || '').trim();
    if (!query) throw httpError(400, 'bad_request', '搜索关键词不能为空');
    const runtime = createRuntime();
    if (!runtime.tmdb || typeof runtime.tmdb.search !== 'function') {
      throw httpError(502, 'tmdb_unavailable', 'TMDB 模块不可用');
    }
    const res = await runtime.tmdb.search({ mediaType, query, year: b.year ? Number(b.year) : undefined });
    return { results: Array.isArray(res && res.results) ? res.results : [] };
  }

  async function dirs(cid = '0') {
    const a = api();
    if (!a) throw httpError(409, 'not_logged_in', '115 未登录');
    const id = String(cid || '0');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw httpError(400, 'bad_request', '目录 ID 非法');
    const page = await a.listDir(id, { limit: 1150, refresh: true });
    const list = Array.isArray(page && page.files) ? page.files : [];
    return {
      cid: id,
      dirs: list.filter((n) => n && n.isDir).map((n) => ({ id: String(n.id), name: String(n.name || '') })),
      total: list.length,
    };
  }

  // ------------------------------------------------------------ scan / execute
  function sourceSignature() {
    return settingsSignature(settings);
  }

  async function startScan({ auto = false, refreshSources = false } = {}) {
    ensureNoActive();
    if (!settings.sourceFolders.length) throw httpError(400, 'no_sources', '还没有选择来源文件夹');
    const a = api();
    if (!a || a.loggedIn === false) {
      // 允许测试 fake api 不提供 loggedIn；真实 api 需登录。
      if (!a || (typeof a.loggedIn === 'boolean' && !a.loggedIn)) throw httpError(409, 'not_logged_in', '115 未登录，请先登录');
    }
    const jobId = makeJobId(now());
    const plan = {
      jobId,
      createdAt: now(),
      updatedAt: now(),
      version: 1,
      auto: Boolean(auto),
      signature: sourceSignature(),
      strategyHash: (strategyState && strategyState.hash) || '',
      accountUid: String((a && a.userId) || ''),
      state: 'queued',
      phase: 'scan',
      pauseReason: '',
      lastThrottleError: null,
      stale: false,
      staleReason: '',
      items: [],
      batches: [],
      counts: {},
      estimated: { batches: 0, requests: 0, seconds: 0 },
      linkage: { index: 'skipped', strm: 'skipped', mediaProxy: 'skipped', details: [] },
      error: null,
      cancelRequested: false,
      pauseRequested: false,
      warnings: [],
      targetRoot: { ...normalizeTargetRoot(settings.targetRoot) },
      sourceFolders: settings.sourceFolders.map((f) => ({ ...f })),
    };
    activeJob = plan;
    currentPlan = plan;
    pauseRequested = false;
    cancelRequested = false;
    await store.writePlan(plan).catch(() => {});
    scanAuto = Boolean(auto);
    const scanRun = scanJob(plan, { auto: Boolean(auto), refreshSources }).catch((err) => {
      log.warn(`[115drive] organize: 扫描任务异常：${err.message}`);
    });
    scanPromise = scanRun;
    // scanJob 结束（含自动执行）后释放引用；不能在这里阻塞 HTTP 响应。
    scanRun.finally(() => {
      if (scanPromise === scanRun) scanPromise = null;
    }).catch(() => {});
    return { jobId };
  }

  async function scanJob(plan, { auto, refreshSources }) {
    const runtime = createRuntime();
    try {
      plan.state = 'scanning';
      plan.phase = 'scan';
      plan.updatedAt = now();
      await persistPlan(plan);
      const rootCheck = await runtime.planner.validateTargetRoot(plan.targetRoot || settings.targetRoot);
      if (!rootCheck.ok) {
        plan.state = 'failed';
        plan.error = {
          code: 'invalid_target_root',
          message: '整理目标目录校验失败（可能已被移动或删除）',
          details: rootCheck.errors,
        };
        await finishTerminal(plan);
        return plan;
      }
      plan.targetRoot = rootCheck.targetRoot;
      const validation = await runtime.planner.validateSourceFolders(plan.sourceFolders, plan.targetRoot);
      if (!validation.ok) {
        plan.state = 'failed';
        plan.error = { code: 'invalid_sources', message: '来源文件夹校验失败', details: validation.errors };
        await finishTerminal(plan);
        return plan;
      }
      const collected = await runtime.planner.collectCandidates({
        sourceFolders: validation.folders,
        refreshSources,
        onProgress: (p) => {
          plan.progress = { ...(plan.progress || {}), ...p };
          plan.updatedAt = now();
        },
        isCancelled: () => cancelRequested || plan.cancelRequested,
      });
      if (cancelRequested || plan.cancelRequested) {
        plan.state = 'cancelled';
        plan.finishedAt = now();
        await finishTerminal(plan);
        return plan;
      }
      const built = await runtime.planner.buildPlan({
        jobId: plan.jobId,
        accountUid: plan.accountUid,
        auto: Boolean(auto),
        signature: plan.signature,
        strategyHash: plan.strategyHash,
        candidates: collected.candidates,
        settings,
        refreshSources,
        onProgress: (p) => {
          plan.progress = { ...(plan.progress || {}), ...p };
          plan.updatedAt = now();
        },
        isCancelled: () => cancelRequested || plan.cancelRequested,
      });
      // 保留扫描 warnings / 基础元数据
      built.auto = Boolean(auto);
      built.targetRoot = { ...plan.targetRoot };
      built.sourceFolders = plan.sourceFolders;
      built.accountUid = plan.accountUid || '';
      built.signature = plan.signature;
      built.strategyHash = plan.strategyHash;
      built.warnings = [...(collected.warnings || []), ...(built.warnings || [])];
      built.createdAt = plan.createdAt;
      built.updatedAt = now();
      currentPlan = built;
      activeJob = built;
      if (cancelRequested || built.cancelRequested) {
        built.state = 'cancelled';
        built.finishedAt = now();
        await finishTerminal(built);
        return built;
      }
      if (built.state === 'failed') {
        built.finishedAt = now();
        await finishTerminal(built);
        return built;
      }
      await store.writePlan(built).catch(() => {});
      if (auto && settings.auto.mode === 'execute-high-confidence') {
        const readyIds = built.items
          .filter((it) => it.status === 'ready' && !it.overwrite && !it.conflict && !it._needsConfirm && it.confidence === 'high' && !it.tmdbAmbiguous && !it.extra)
          .map((it) => it.id);
        if (!readyIds.length) {
          built.state = 'completed';
          built.finishedAt = now();
          built.auto = true;
          await finishTerminal(built);
          autoState = { ...autoState, lastRunAt: now(), lastResult: 'no-eligible-items' };
          await store.writeAutoState(autoState).catch(() => {});
          return built;
        }
        autoState = { ...autoState, lastRunAt: now(), lastResult: 'executing' };
        await store.writeAutoState(autoState).catch(() => {});
        pauseRequested = false;
        cancelRequested = false;
        await executeJob(built, { auto: true, itemIds: readyIds, confirmOverwrite: false });
        return built;
      }
      // 手动扫描 / 自动仅预览：释放锁，保留 preview
      activeJob = null;
      built.phase = 'scan';
      await persistPlan(built);
      if (auto) {
        autoState = { ...autoState, lastRunAt: now(), lastResult: 'preview' };
        await store.writeAutoState(autoState).catch(() => {});
      }
      return built;
    } catch (err) {
      if (err && err.code === 'cancelled') {
        plan.state = 'cancelled';
      } else {
        plan.state = 'failed';
        plan.error = { code: (err && err.code) || 'scan_failed', message: sanitizeError(err) };
      }
      plan.finishedAt = now();
      if (activeJob && activeJob.jobId === plan.jobId) activeJob = null;
      currentPlan = plan;
      await finishTerminal(plan);
      return plan;
    } finally {
      // 若因异常/取消未释放锁，确保释放；暂停/执行中的锁由 executeJob 管理
      if (activeJob && activeJob.jobId === plan.jobId && !['executing', 'running', 'paused', 'paused-by-throttle'].includes(activeJob.state)) {
        activeJob = null;
      }
    }
  }

  async function scan({ refreshSources = false } = {}) {
    ensureNoActive();
    const { jobId } = await startScan({ auto: false, refreshSources: Boolean(refreshSources) });
    return { jobId };
  }

  async function override(jobId, payload = {}) {
    ensureNoActive();
    const plan = await readPlan(jobId);
    if (!plan) throw httpError(404, 'not_found', '计划不存在');
    if (plan.state !== 'preview') throw httpError(409, 'invalid_state', '只有预览中的计划可以人工修正');
    if (plan.stale) throw httpError(409, 'plan_stale', '计划已失效，请重新扫描');
    if (plan.signature && plan.signature !== sourceSignature()) {
      invalidatePlan('settings-changed');
      throw httpError(409, 'plan_stale', '设置已变化，请重新扫描');
    }
    const p = payload && typeof payload === 'object' ? payload : {};
    const itemIds = Array.isArray(p.itemIds) ? p.itemIds.map(String) : [];
    if (!itemIds.length) throw httpError(400, 'bad_request', 'itemIds 不能为空');
    const ids = new Set(plan.items.map((it) => String(it.id)));
    const missing = itemIds.filter((id) => !ids.has(id));
    if (missing.length) throw httpError(404, 'not_found', '条目不存在', { itemIds: missing });
    const runtime = createRuntime();
    try {
      const updated = await runtime.planner.applyOverride(plan, {
        itemIds,
        patch: p.patch && typeof p.patch === 'object' ? p.patch : {},
        restoreAuto: p.restoreAuto === true,
        settings,
      });
      updated.updatedAt = now();
      currentPlan = updated;
      await persistPlan(updated);
      return { plan: updated };
    } catch (err) {
      if (err && err.code === 'bad_request') throw httpError(400, 'bad_request', err.message);
      if (err && err.code === 'not_found') throw httpError(404, 'not_found', err.message);
      if (err && err.code === 'tmdb_unavailable') throw httpError(502, 'tmdb_unavailable', err.message);
      throw err;
    }
  }

  async function executeJob(plan, { auto = false, itemIds = null, confirmOverwrite = false, resume = false } = {}) {
    const runtime = createRuntime();
    activeJob = plan;
    currentPlan = plan;
    pauseRequested = false;
    cancelRequested = false;
    plan.pauseRequested = false;
    plan.cancelRequested = false;
    const runner = executor || runtime.executor;
    let result;
    try {
      result = await runner.run(plan, {
        auto: Boolean(auto || plan.auto),
        itemIds,
        confirmOverwrite: Boolean(confirmOverwrite),
        resume: Boolean(resume),
        onUpdate: (p) => {
          if (p && p.jobId) {
            currentPlan = p;
            if (activeJob && activeJob.jobId === p.jobId) activeJob = p;
            store.writePlan(p).catch((err) => log.warn(`[115drive] organize: 写计划失败：${err.message}`));
          }
        },
      });
      if (!result) result = plan;
      currentPlan = result;
      if (result.jobId && activeJob && activeJob.jobId === result.jobId) activeJob = result;
      if (['paused', 'paused-by-throttle'].includes(result.state)) {
        // 暂停/限流：保留 activeJob 锁；记录自动结果（rate-limited 属于终态）
        await persistPlan(result);
        if (result.state === 'paused-by-throttle' && result.auto) {
          result.state = 'rate-limited';
        }
        if (['paused', 'paused-by-throttle'].includes(result.state)) {
          return result;
        }
      }
      result.finishedAt = result.finishedAt || now();
      if (result.state === 'completed') await linkStrm(result);
      await finishTerminal(result);
      if (result.auto) {
        autoState = { ...autoState, lastRunAt: now(), lastResult: result.state };
        await store.writeAutoState(autoState).catch(() => {});
      }
      return result;
    } catch (err) {
      plan.state = 'failed';
      plan.error = { code: (err && err.code) || 'execute_failed', message: sanitizeError(err) };
      plan.finishedAt = now();
      await finishTerminal(plan);
      if (err && err.code && !['invalid_state', 'not_executable', 'overwrite_not_confirmed', 'nothing_to_execute', 'account_changed'].includes(err.code)) {
        log.warn(`[115drive] organize: 执行异常：${err.message}`);
      }
      return plan;
    } finally {
      if (activeJob && activeJob.jobId === plan.jobId && ['executing', 'running', 'paused', 'paused-by-throttle'].includes(activeJob.state) === false) {
        activeJob = null;
      }
      scheduleAuto();
    }
  }

  async function execute(jobId, payload = {}) {
    ensureNoActive();
    const p = payload && typeof payload === 'object' ? payload : {};
    if (p.confirm !== true) throw httpError(400, 'bad_request', '执行需要 confirm:true 确认');
    const plan = await readPlan(jobId || (currentPlan && currentPlan.jobId));
    if (!plan) throw httpError(404, 'not_found', '计划不存在');
    if (plan.state !== 'preview') throw httpError(409, 'invalid_state', '只有预览中的计划可以执行');
    if (plan.stale) throw httpError(409, 'plan_stale', '计划已失效，请重新扫描');
    if (plan.signature && plan.signature !== sourceSignature()) {
      invalidatePlan('settings-changed');
      throw httpError(409, 'plan_stale', '设置已变化，请重新扫描');
    }
    if (plan.strategyHash && strategyState && plan.strategyHash !== strategyState.hash) {
      invalidatePlan('strategy-changed');
      throw httpError(409, 'plan_stale', '分类策略已变化，请重新扫描');
    }
    const itemIds = Array.isArray(p.itemIds) && p.itemIds.length ? p.itemIds.map(String) : null;
    if (itemIds) {
      const byId = new Map(plan.items.map((it) => [String(it.id), it]));
      const bad = [];
      for (const id of itemIds) {
        const it = byId.get(id);
        if (!it) { bad.push({ id, code: 'not_found' }); continue; }
        if (it.conflict || it.excluded || !['ready', 'needs-confirm'].includes(it.status)) bad.push({ id, code: 'not_executable' });
      }
      if (bad.length) throw httpError(400, 'not_executable', '选中的条目不可执行', bad);
    }
    const selected = (itemIds ? plan.items.filter((it) => itemIds.includes(String(it.id))) : plan.items.filter((it) => it.selected));
    const executable = selected.filter((it) => ['ready', 'needs-confirm'].includes(it.status) && !it.conflict && !it.excluded);
    if (!executable.length) throw httpError(400, 'nothing_to_execute', '没有选中的可执行条目');
    if (executable.some((it) => it.overwrite) && p.confirmOverwrite !== true) {
      throw httpError(400, 'overwrite_not_confirmed', '选中的条目需要覆盖旧文件，必须二次确认');
    }
    activeJob = plan;
    currentPlan = plan;
    // 执行状态由 executor.run 在校验通过后设置；这里不能提前改成 executing，
    // 否则 run 会因“只有预览中的计划可以执行”而立即失败。
    plan.error = null;
    plan.updatedAt = now();
    await store.writePlan(plan).catch(() => {});
    runPromise = executeJob(plan, { auto: false, itemIds, confirmOverwrite: p.confirmOverwrite === true }).catch((err) => {
      log.warn(`[115drive] organize: 执行任务异常：${err.message}`);
    });
    return { jobId: plan.jobId, state: 'executing' };
  }

  async function retry(jobId, payload = {}) {
    ensureNoActive();
    const p = payload && typeof payload === 'object' ? payload : {};
    if (p.confirm !== true) throw httpError(400, 'bad_request', '重试需要 confirm:true 确认');
    const plan = await readPlan(jobId || (currentPlan && currentPlan.jobId));
    if (!plan) throw httpError(404, 'not_found', '计划不存在');
    if (!['completed', 'failed', 'cancelled', 'interrupted', 'rate-limited'].includes(plan.state)) {
      throw httpError(409, 'invalid_state', '当前状态不可重试');
    }
    const itemIds = Array.isArray(p.itemIds) && p.itemIds.length ? p.itemIds.map(String) : null;
    const runtime = createRuntime();
    activeJob = plan;
    currentPlan = plan;
    pauseRequested = false;
    cancelRequested = false;
    runPromise = (async () => {
      try {
        const result = await runtime.executor.retry(plan, {
          itemIds,
          confirm: true,
          confirmOverwrite: p.confirmOverwrite === true,
          onUpdate: (pl) => {
            if (pl && pl.jobId) {
              currentPlan = pl;
              if (activeJob && activeJob.jobId === pl.jobId) activeJob = pl;
              store.writePlan(pl).catch(() => {});
            }
          },
        });
        if (result) {
          currentPlan = result;
          if (activeJob && activeJob.jobId === result.jobId) activeJob = result;
          if (['paused', 'paused-by-throttle'].includes(result.state)) {
            await persistPlan(result);
            return result;
          }
          result.finishedAt = result.finishedAt || now();
          if (result.state === 'completed') await linkStrm(result);
          await finishTerminal(result);
        }
        return result;
      } catch (err) {
        plan.state = 'failed';
        plan.error = { code: (err && err.code) || 'retry_failed', message: sanitizeError(err) };
        plan.finishedAt = now();
        await finishTerminal(plan);
        return plan;
      } finally {
        if (activeJob && activeJob.jobId === plan.jobId && !['paused', 'paused-by-throttle'].includes(activeJob.state)) activeJob = null;
        scheduleAuto();
      }
    })().catch((err) => {
      log.warn(`[115drive] organize: 重试异常：${err.message}`);
    });
    return { jobId: plan.jobId, state: 'executing' };
  }

  async function pause(jobId) {
    const plan = activeJob && (!jobId || activeJob.jobId === jobId) ? activeJob : null;
    if (!plan) throw httpError(409, 'invalid_state', '没有可暂停的任务');
    if (['paused', 'paused-by-throttle'].includes(plan.state)) {
      return { ok: true, state: plan.state };
    }
    if (!['executing', 'running'].includes(plan.state)) {
      throw httpError(409, 'invalid_state', '当前状态不可暂停');
    }
    plan.pauseRequested = true;
    pauseRequested = true;
    await persistPlan(plan);
    return { ok: true, state: plan.state, pauseRequested: true };
  }

  async function resume(jobId) {
    const targetId = String(jobId || (currentPlan && currentPlan.jobId) || '');
    // 暂停中的任务仍持有 activeJob 锁，resume 必须允许同一个任务继续；其他任务仍然拒绝。
    if (activeJob && activeJob.jobId !== targetId) {
      throw httpError(409, 'job_busy', '已有整理任务正在运行或暂停中，请先完成或取消', { jobId: activeJob.jobId });
    }
    const plan = await readPlan(targetId);
    if (!plan) throw httpError(404, 'not_found', '计划不存在');
    if (!['paused', 'paused-by-throttle'].includes(plan.state)) {
      throw httpError(409, 'invalid_state', '当前状态不可继续');
    }
    activeJob = plan;
    currentPlan = plan;
    plan.state = 'executing';
    plan.phase = 'execute';
    plan.pausedAt = 0;
    await store.writePlan(plan).catch(() => {});
    runPromise = executeJob(plan, { auto: Boolean(plan.auto), resume: true }).catch((err) => {
      log.warn(`[115drive] organize: 继续任务异常：${err.message}`);
    });
    return { ok: true, state: 'executing', jobId: plan.jobId };
  }

  async function cancel(jobId) {
    const plan = activeJob && (!jobId || activeJob.jobId === jobId) ? activeJob : null;
    if (!plan) throw httpError(409, 'invalid_state', '没有可取消的任务');
    if (plan.state === 'scanning') {
      plan.cancelRequested = true;
      cancelRequested = true;
      return { ok: true, state: plan.state };
    }
    if (['paused', 'paused-by-throttle'].includes(plan.state)) {
      for (const item of plan.items || []) {
        if (['pending', 'in_flight'].includes(item.status)) {
          item.status = 'skipped';
          item.selected = false;
        }
      }
      plan.state = 'cancelled';
      plan.pauseReason = '';
      plan.cancelRequested = false;
      plan.pausedAt = 0;
      plan.finishedAt = now();
      if (activeJob && activeJob.jobId === plan.jobId) activeJob = null;
      currentPlan = plan;
      await finishTerminal(plan);
      return { ok: true, state: 'cancelled' };
    }
    if (['executing', 'running'].includes(plan.state)) {
      plan.cancelRequested = true;
      cancelRequested = true;
      return { ok: true, state: plan.state };
    }
    throw httpError(409, 'invalid_state', '当前状态不可取消');
  }

  async function history(limit = 50) {
    const n = Math.max(1, Math.min(200, Number(limit) || 50));
    return { items: historyList.slice(0, n) };
  }

  async function historyDetail(id) {
    const jobId = String(id || '');
    if (!jobId) throw httpError(400, 'bad_request', '缺少任务 ID');
    const plan = currentPlan && currentPlan.jobId === jobId ? currentPlan : await store.readPlan(jobId);
    if (plan) return { plan };
    const found = historyList.find((h) => h && h.jobId === jobId);
    if (found) return { plan: found };
    throw httpError(404, 'not_found', '历史任务不存在');
  }

  async function runAutoNow() {
    return runAuto();
  }

  return {
    load,
    start,
    close,
    getStatus,
    getPublicSettings,
    getStrategy,
    getPlan,
    readPlan,
    saveSettings,
    validateAndSaveStrategy,
    validateStrategy,
    resetStrategy,
    scan,
    override,
    execute,
    retry,
    pause,
    resume,
    cancel,
    history,
    historyDetail,
    testTmdb,
    searchTmdb,
    dirs,
    nextAutoRunAt,
    runAutoNow,
    tickAuto,
    invalidatePlan,
    sourceSignature,
    _getSettings: () => settings,
    _getPlanner: () => planner,
  };
}

module.exports = { createOrganizeManager, summarizePlan, historyEntry };
