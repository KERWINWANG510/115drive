'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const JOB_ID_RE = /^\d{8}-\d{6}-[a-z0-9]{4,12}$/;

function cleanJobId(id) {
  const text = String(id || '').trim();
  return JOB_ID_RE.test(text) ? text : '';
}

function createOrganizeStore({ dataDir, logger, now = () => Date.now() } = {}) {
  if (!dataDir) throw new Error('organize store: dataDir 不能为空');
  const root = path.join(dataDir, 'organize');
  const plansDir = path.join(root, 'plans');
  const paths = {
    root,
    plans: plansDir,
    history: path.join(root, 'history.json'),
    strategy: path.join(root, 'category-strategy.yaml'),
    tmdbCache: path.join(root, 'tmdb-cache.json'),
    autoState: path.join(root, 'auto-state.json'),
  };
  let chain = Promise.resolve();

  function enqueue(fn) {
    const run = chain.then(fn);
    chain = run.catch((err) => {
      if (logger && logger.warn) logger.warn(`[115drive] organize store: ${err.message}`);
    });
    return run;
  }

  async function ensure() {
    await fs.promises.mkdir(paths.plans, { recursive: true });
  }

  async function writeFileAtomic(file, text, mode = 0o600) {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await fs.promises.writeFile(tmp, text, { mode });
        await fs.promises.rename(tmp, file);
        try { await fs.promises.chmod(file, mode); } catch { /* best effort */ }
        return;
      } catch (err) {
        lastErr = err;
        try { await fs.promises.unlink(tmp); } catch { /* ignore */ }
        if (attempt < 2) await new Promise((r) => setTimeout(r, 20 * (attempt + 1)));
      }
    }
    throw lastErr;
  }

  async function readText(file, fallback = '') {
    try {
      return (await fs.promises.readFile(file, 'utf8')).replace(/^\uFEFF/, '');
    } catch (err) {
      if (err.code === 'ENOENT') return fallback;
      throw err;
    }
  }

  async function readJson(file, fallback = null, { badSuffix = '.bad' } = {}) {
    let text;
    try {
      text = await readText(file, '');
    } catch (err) {
      if (logger && logger.warn) logger.warn(`[115drive] organize: 读取 ${path.basename(file)} 失败：${err.message}`);
      return fallback;
    }
    if (!text.trim()) return fallback;
    try {
      return JSON.parse(text);
    } catch (err) {
      const bad = `${file}${badSuffix}`;
      try {
        await fs.promises.rename(file, bad);
      } catch { /* ignore */ }
      if (logger && logger.warn) logger.warn(`[115drive] organize: ${path.basename(file)} 损坏，已移到 ${path.basename(bad)}`);
      return fallback;
    }
  }

  function writeJsonAtomic(file, value) {
    return enqueue(() => writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`));
  }

  function writeTextAtomic(file, text) {
    return enqueue(() => writeFileAtomic(file, String(text)));
  }

  function planFile(jobId) {
    const id = cleanJobId(jobId);
    if (!id) throw new Error('非法任务 ID');
    return path.join(paths.plans, `${id}.json`);
  }

  async function readPlan(jobId) {
    const id = cleanJobId(jobId);
    if (!id) return null;
    return readJson(planFile(id), null);
  }

  async function writePlan(plan) {
    if (!plan || !cleanJobId(plan.jobId)) throw new Error('非法计划');
    await ensure();
    return writeJsonAtomic(planFile(plan.jobId), plan);
  }

  async function deletePlan(jobId) {
    const id = cleanJobId(jobId);
    if (!id) return false;
    try {
      await fs.promises.unlink(planFile(id));
      return true;
    } catch (err) {
      if (err.code === 'ENOENT') return false;
      throw err;
    }
  }

  async function listPlanIds() {
    try {
      const names = await fs.promises.readdir(paths.plans);
      return names
        .filter((n) => n.endsWith('.json') && cleanJobId(n.replace(/\.json$/, '')))
        .map((n) => n.replace(/\.json$/, ''))
        .sort()
        .reverse();
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  async function loadHistory() {
    const data = await readJson(paths.history, []);
    return Array.isArray(data) ? data : [];
  }

  async function saveHistory(list) {
    return writeJsonAtomic(paths.history, Array.isArray(list) ? list : []);
  }

  async function readStrategy() {
    try {
      return await readText(paths.strategy, '');
    } catch (err) {
      if (logger && logger.warn) logger.warn(`[115drive] organize: 读取分类策略失败：${err.message}`);
      return '';
    }
  }

  async function writeStrategy(yaml) {
    await ensure();
    return writeTextAtomic(paths.strategy, String(yaml || ''));
  }

  async function deleteStrategy() {
    try {
      await fs.promises.unlink(paths.strategy);
      return true;
    } catch (err) {
      if (err.code === 'ENOENT') return false;
      throw err;
    }
  }

  async function readTmdbCache() {
    const data = await readJson(paths.tmdbCache, null);
    return data && typeof data === 'object' ? data : {};
  }

  async function writeTmdbCache(obj) {
    await ensure();
    return writeJsonAtomic(paths.tmdbCache, obj || {});
  }

  async function readAutoState() {
    const data = await readJson(paths.autoState, null);
    return data && typeof data === 'object' ? data : {};
  }

  async function writeAutoState(obj) {
    await ensure();
    return writeJsonAtomic(paths.autoState, obj || {});
  }

  async function prune({ keepHistory = 100, keepPlans = 100, maxAgeDays = 30 } = {}) {
    await ensure();
    const history = await loadHistory();
    const trimmed = history.slice(0, keepHistory);
    if (trimmed.length !== history.length) await saveHistory(trimmed);
    const keepIds = new Set(trimmed.map((h) => cleanJobId(h && h.jobId)).filter(Boolean));
    const all = await listPlanIds();
    const nowMs = now();
    const removed = [];
    for (const id of all) {
      const file = planFile(id);
      let stat = null;
      try { stat = await fs.promises.stat(file); } catch { /* ignore */ }
      const old = stat && nowMs - stat.mtimeMs > maxAgeDays * 86400 * 1000;
      if (!keepIds.has(id) && (old || all.indexOf(id) >= keepPlans)) {
        await deletePlan(id).catch(() => {});
        removed.push(id);
      }
    }
    return { plans: removed, history: trimmed.length };
  }

  return {
    root,
    paths,
    ensure,
    enqueue,
    readText,
    readJson,
    writeJsonAtomic,
    writeTextAtomic,
    planFile,
    readPlan,
    writePlan,
    deletePlan,
    listPlanIds,
    loadHistory,
    saveHistory,
    readStrategy,
    writeStrategy,
    deleteStrategy,
    readTmdbCache,
    writeTmdbCache,
    readAutoState,
    writeAutoState,
    prune,
  };
}

module.exports = { createOrganizeStore, cleanJobId, JOB_ID_RE };
