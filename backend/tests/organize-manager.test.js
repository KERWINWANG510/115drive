'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createOrganizeStore } = require('../lib/organize/store');
const { createOrganizeManager } = require('../lib/organize/manager');
const { defaultOrganizeSettings } = require('../lib/organize/settings');

function createFakeEnv({ tmdbMatch, strm, strmConfig, strmBaseUrl } = {}) {
  const tree = {
    0: [
      { id: '1', name: '待整理', isDir: true, size: 0 },
      { id: '2', name: '电影', isDir: true, size: 0 },
      { id: '3', name: '电视剧', isDir: true, size: 0 },
      { id: '4', name: '影视库', isDir: true, size: 0 },
    ],
    1: [
      { id: 'f1', name: '流浪地球.2019.2160p.mkv', isDir: false, size: 500 * 1024 * 1024 },
      { id: 'a1', name: '流浪地球.2019.2160p.chs.srt', isDir: false, size: 1000 },
      { id: 'f2', name: '三体.S01E01.2023.2160p.mkv', isDir: false, size: 500 * 1024 * 1024 },
      { id: 'f3', name: '三体.S01E02.2023.2160p.mkv', isDir: false, size: 500 * 1024 * 1024 },
    ],
    2: [],
    3: [],
    4: [{ id: '5', name: '待整理', isDir: true, size: 0 }],
    5: [],
  };
  const ops = [];
  let nextId = 100;
  const find = (id) => {
    for (const cid of Object.keys(tree)) {
      const node = tree[cid].find((n) => n.id === id);
      if (node) return { cid, node };
    }
    return null;
  };
  const removeNode = (id) => {
    const f = find(id);
    if (!f) return null;
    tree[f.cid] = tree[f.cid].filter((n) => n.id !== id);
    return f.node;
  };
  const api = {
    userId: '10086',
    limiter: { snapshot: () => ({ cooldownMs: 0, stats: { requests: ops.length } }) },
    async listDir(cid) {
      const files = tree[String(cid)] || [];
      return { cid: String(cid), total: files.length, offset: 0, files };
    },
    async listAll(cid) { return (tree[String(cid)] || []).slice(); },
    async getDirInfo(cid) {
      const info = {
        0: { id: '0', name: '', isDir: true, paths: [] },
        1: { id: '1', name: '待整理', isDir: true, paths: [{ id: '1', name: '待整理' }] },
        2: { id: '2', name: '电影', isDir: true, paths: [{ id: '2', name: '电影' }] },
        3: { id: '3', name: '电视剧', isDir: true, paths: [{ id: '3', name: '电视剧' }] },
        4: { id: '4', name: '影视库', isDir: true, paths: [{ id: '4', name: '影视库' }] },
        5: { id: '5', name: '待整理', isDir: true, paths: [{ id: '4', name: '影视库' }, { id: '5', name: '待整理' }] },
      }[String(cid)];
      if (info) return info;
      const f = find(String(cid));
      if (f) return { id: String(cid), name: f.node.name, isDir: Boolean(f.node.isDir), paths: [] };
      throw new Error(`not found ${cid}`);
    },
    async mkdir(pid, name) {
      const existing = (tree[String(pid)] || []).find((n) => n.isDir && n.name === name);
      if (existing) return { id: existing.id, name };
      const id = String(nextId++);
      (tree[String(pid)] = tree[String(pid)] || []).push({ id, name, isDir: true, size: 0 });
      tree[id] = [];
      ops.push(['mkdir', String(pid), name, id]);
      return { id, name };
    },
    async move(ids, pid) {
      ops.push(['move', ids.slice(), String(pid)]);
      for (const id of ids) {
        const n = removeNode(id);
        if (n) tree[String(pid)].push(n);
      }
      return { ok: true };
    },
    async copy(ids, pid) {
      ops.push(['copy', ids.slice(), String(pid)]);
      for (const id of ids) {
        const f = find(id);
        if (f) tree[String(pid)].push({ ...f.node, id: String(nextId++) });
      }
      return { ok: true };
    },
    async rename(id, name) {
      const f = find(id);
      if (!f) return { ok: false };
      ops.push(['rename', id, name]);
      f.node.name = name;
      return { ok: true };
    },
    async remove(ids) {
      ops.push(['remove', ids.slice()]);
      for (const id of ids) removeNode(id);
      return { ok: true };
    },
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orgmgr-'));
  const store = createOrganizeStore({ dataDir: tmp, logger: { warn() {} } });
  const strmCalls = [];
  const fakeStrm = strm === undefined
    ? { scan: async (opts) => { strmCalls.push(opts); return { ok: true }; } }
    : strm;
  const memory = {};
  const settingsStore = {
    get: (k) => memory[k],
    set: (k, v) => { memory[k] = v; },
    save: async () => {},
  };
  const defaultTmdb = {
    id: 1,
    matched: false,
    metadata: null,
    candidates: [],
  };
  const createTmdb = () => ({
    configure() {},
    async match() {
      if (typeof tmdbMatch === 'function') return tmdbMatch(arguments[0]);
      return defaultTmdb;
    },
    async search() { return { results: [] }; },
    async testConnection() { return { ok: false, latencyMs: 0, message: 'stub', error: { code: 'stub', message: 'stub' } }; },
    async details() { return null; },
    status() { return { cache: 0 }; },
    clearCache() {},
  });
  const manager = createOrganizeManager({
    store,
    settingsStore,
    getApi: () => api,
    getLimits: () => ({ concurrency: 2, minIntervalMs: 400, maxPerMinute: 60, cooldownMs: 30000 }),
    getStrmConfig: () => (strmConfig === undefined ? { dir: '/fake-strm' } : strmConfig),
    getStrmBaseUrl: () => (strmBaseUrl === undefined ? 'http://nas:8099' : strmBaseUrl),
    index: { ready: false },
    strm: fakeStrm,
    mediaProxy: { clearCache() { ops.push(['clearCache']); } },
    logger: { info() {}, warn() {}, error() {} },
    dataDir: tmp,
    createTmdb,
    autoRunDelayMs: 0,
  });
  return { tree, ops, api, store, manager, tmp, strmCalls, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

async function waitFor(fn, { timeoutMs = 8000, intervalMs = 30 } = {}) {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error('waitFor timeout');
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

test('organize manager: scan with TMDB categories, execute move+rename+attachments, clear media proxy cache', async () => {
  const env = createFakeEnv({
    tmdbMatch: (q) => {
      if (q.mediaType === 'movie') {
        return {
          matched: true,
          metadata: {
            id: 1,
            mediaType: 'movie',
            title: '流浪地球',
            original_title: 'The Wandering Earth',
            year: 2019,
            release_date: '2019-02-05',
            original_language: 'zh',
            production_countries: [{ iso_3166_1: 'CN' }],
            genre_ids: [878, 18],
          },
        };
      }
      return {
        matched: true,
        metadata: {
          id: 2,
          mediaType: 'tv',
          title: '三体',
          original_title: 'Three-Body',
          year: 2023,
          first_air_date: '2023-01-15',
          original_language: 'zh',
          origin_country: ['CN'],
          genre_ids: [18, 10765],
        },
      };
    },
  });
  try {
    await env.manager.load();
    const saved = await env.manager.saveSettings({
      sourceFolders: [{ cid: '1', name: '待整理', path: '/待整理' }],
      metadata: { tmdbEnabled: true, tmdbKey: 'test-key-1234567890', tmdbBase: 'https://api.themoviedb.org/3', tmdbProxy: '' },
    });
    assert.equal(saved.settings.sourceFolders.length, 1);

    const { jobId } = await env.manager.scan({});
    const plan = await waitFor(() => {
      const p = env.manager.getPlan(jobId);
      return p && p.state === 'preview' ? p : null;
    });
    assert.equal(plan.state, 'preview');
    const movie = plan.items.find((it) => it.sourceName.startsWith('流浪地球'));
    const e1 = plan.items.find((it) => it.sourceName.includes('S01E01'));
    const e2 = plan.items.find((it) => it.sourceName.includes('S01E02'));
    assert.equal(movie.mediaType, 'movie');
    assert.equal(movie.category, '华语电影');
    assert.equal(movie.targetDirPath, '/电影/华语电影/流浪地球 (2019)');
    assert.equal(movie.targetName, '流浪地球 (2019) - 2160p.mkv');
    assert.equal(e1.mediaType, 'tv');
    assert.equal(e1.category, '国产剧');
    assert.equal(e1.targetDirPath, '/电视剧/国产剧/三体 (2023)/Season 01');
    assert.equal(e2.targetName, '三体 - S01E02 - 第 02 集.mkv');
    assert.equal(movie.attachments.length, 1);
    assert.equal(movie.attachments[0].targetName, '流浪地球 (2019) - 2160p.chs.srt');

    // 未确认不执行
    await assert.rejects(
      () => env.manager.execute(jobId, {}),
      (err) => err && err.code === 'bad_request',
    );

    const ids = plan.items.map((it) => it.id);
    const run = await env.manager.execute(jobId, { confirm: true, confirmOverwrite: false, itemIds: ids });
    assert.equal(run.state, 'executing');
    const final = await waitFor(() => {
      const p = env.manager.getPlan(jobId);
      return p && p.state === 'completed' ? p : null;
    });
    assert.equal(final.state, 'completed');
    assert.equal(final.counts.done, 3);
    assert.equal(final.counts.ready, 0);
    assert.equal(final.linkage.mediaProxy, 'ok');
    assert.equal(final.linkage.strm, 'ok');
    assert.deepEqual(env.strmCalls[0], { baseUrl: 'http://nas:8099', mode: 'incremental' });

    const catDir = env.tree['2'].find((n) => n.name === '华语电影');
    assert.ok(catDir, 'movie category dir created');
    const movieDir = env.tree[catDir.id].find((n) => n.name === '流浪地球 (2019)');
    assert.ok(movieDir, 'movie title dir created under category');
    const movieTarget = env.tree[movieDir.id];
    assert.deepEqual(movieTarget.map((n) => n.name).sort(), ['流浪地球 (2019) - 2160p.chs.srt', '流浪地球 (2019) - 2160p.mkv']);
    assert.equal(env.tree['1'].length, 0, 'source folder emptied');

    const tvDir = env.tree['3'].find((n) => n.name === '国产剧');
    assert.ok(tvDir, 'tv category dir created');
    assert.ok(env.ops.some((op) => op[0] === 'move'), 'move API called');
    assert.ok(env.ops.some((op) => op[0] === 'rename'), 'rename API called');
    assert.ok(env.ops.some((op) => op[0] === 'clearCache'), 'media proxy cache cleared');

    const hist = await env.manager.history(10);
    assert.ok(hist.items.some((h) => h.jobId === jobId));
  } finally {
    await env.manager.close().catch(() => {});
    env.cleanup();
  }
});

test('organize manager: no TMDB match keeps movie unclassified, tv falls to 未分类', async () => {
  const env = createFakeEnv();
  try {
    await env.manager.load();
    await env.manager.saveSettings({
      sourceFolders: [{ cid: '1', name: '待整理', path: '/待整理' }],
      metadata: { tmdbEnabled: true, tmdbKey: 'test-key-1234567890', tmdbBase: 'https://api.themoviedb.org/3', tmdbProxy: '' },
    });
    const { jobId } = await env.manager.scan({});
    const plan = await waitFor(() => {
      const p = env.manager.getPlan(jobId);
      return p && p.state === 'preview' ? p : null;
    });
    const movie = plan.items.find((it) => it.sourceName.startsWith('流浪地球'));
    const tv = plan.items.find((it) => it.sourceName.includes('S01E01'));
    assert.equal(movie.category, '');
    assert.equal(movie.targetDirPath, '/电影/流浪地球 (2019)');
    assert.equal(tv.category, '未分类');
    assert.equal(tv.targetDirPath, '/电视剧/未分类/三体 (2023)/Season 01');
  } finally {
    await env.manager.close().catch(() => {});
    env.cleanup();
  }
});

test('organize manager: 同名目标默认跳过，开启覆盖后仍需二次确认，确认后替换旧文件', async () => {
  const env = createFakeEnv();
  try {
    await env.manager.load();
    await env.manager.saveSettings({
      sourceFolders: [{ cid: '1', name: '待整理', path: '/待整理' }],
    });

    // 第一次整理，把电影移到 /电影/流浪地球 (2019)
    const first = await env.manager.scan({});
    const firstPlan = await waitFor(() => {
      const p = env.manager.getPlan(first.jobId);
      return p && p.state === 'preview' ? p : null;
    });
    const firstMovie = firstPlan.items.find((it) => it.sourceName.startsWith('流浪地球'));
    assert.ok(firstMovie);
    await env.manager.execute(first.jobId, { confirm: true, itemIds: [firstMovie.id] });
    await waitFor(() => {
      const p = env.manager.getPlan(first.jobId);
      return p && p.state === 'completed' ? p : null;
    });
    const targetDir = env.tree['2'].find((n) => n.isDir && n.name === '流浪地球 (2019)');
    assert.ok(targetDir, 'first run created the movie directory');
    const oldTarget = env.tree[targetDir.id].find((n) => n.name === firstMovie.targetName);
    assert.ok(oldTarget, 'first run created the target file');

    // 源目录再放一个同名视频，重新扫描：默认不覆盖，应显示为冲突且旧文件仍在
    env.tree['1'].push({ id: 'f1b', name: firstMovie.sourceName, isDir: false, size: 500 * 1024 * 1024 });
    const second = await env.manager.scan({});
    const secondPlan = await waitFor(() => {
      const p = env.manager.getPlan(second.jobId);
      return p && p.state === 'preview' ? p : null;
    });
    const conflictItem = secondPlan.items.find((it) => it.sourceName === firstMovie.sourceName);
    assert.ok(conflictItem);
    assert.equal(conflictItem.conflict && conflictItem.conflict.type, 'target-exists');
    assert.equal(conflictItem.status, 'conflict');
    assert.equal(conflictItem.selected, false);
    await assert.rejects(
      () => env.manager.execute(second.jobId, { confirm: true, itemIds: [conflictItem.id] }),
      (err) => err && err.code === 'not_executable',
    );
    assert.ok(env.tree[targetDir.id].some((n) => n.id === oldTarget.id), '旧文件在默认跳过时保留');

    // 显式开启覆盖：仍需二次确认；确认后旧文件被替换
    await env.manager.saveSettings({ overwrite: true });
    const third = await env.manager.scan({});
    const thirdPlan = await waitFor(() => {
      const p = env.manager.getPlan(third.jobId);
      return p && p.state === 'preview' ? p : null;
    });
    const overwriteItem = thirdPlan.items.find((it) => it.sourceName === firstMovie.sourceName);
    assert.ok(overwriteItem);
    assert.equal(overwriteItem.conflict, null);
    assert.equal(overwriteItem.overwrite, true);
    assert.equal(overwriteItem.status, 'ready');
    await assert.rejects(
      () => env.manager.execute(third.jobId, { confirm: true, itemIds: [overwriteItem.id] }),
      (err) => err && err.code === 'overwrite_not_confirmed',
    );
    assert.ok(env.tree[targetDir.id].some((n) => n.id === oldTarget.id), '未二次确认时不删除旧文件');

    const busy = await env.manager.execute(third.jobId, {
      confirm: true, confirmOverwrite: true, itemIds: [overwriteItem.id],
    });
    assert.equal(busy.state, 'executing');
    const done = await waitFor(() => {
      const p = env.manager.getPlan(third.jobId);
      return p && p.state === 'completed' ? p : null;
    });
    assert.equal(done.counts.done, 1);
    const after = env.tree[targetDir.id];
    assert.equal(after.filter((n) => n.name === overwriteItem.targetName).length, 1, '目标位置只有新文件');
    assert.ok(!after.some((n) => n.id === oldTarget.id), '旧文件已被移除');
  } finally {
    await env.manager.close().catch(() => {});
    env.cleanup();
  }
});

test('organize manager: 整理目标目录可选，来源不能与目标相同或互相包含', async () => {
  const env = createFakeEnv();
  try {
    await env.manager.load();
    await assert.rejects(
      () => env.manager.saveSettings({ targetRoot: { cid: '99', name: '不存在', path: '/不存在' } }),
      (err) => err && err.code === 'invalid_target_root' && err.status === 400,
    );
    await assert.rejects(
      () => env.manager.saveSettings({
        targetRoot: { cid: '4', name: '影视库', path: '/影视库' },
        sourceFolders: [{ cid: '5', name: '待整理', path: '/影视库/待整理' }],
      }),
      (err) => err && err.code === 'invalid_sources'
        && Array.isArray(err.details)
        && err.details.some((d) => d.code === 'source_target_overlap'),
    );

    const saved = await env.manager.saveSettings({
      targetRoot: { cid: '4', name: '影视库', path: '/影视库' },
      sourceFolders: [{ cid: '1', name: '待整理', path: '/待整理' }],
    });
    assert.equal(saved.settings.targetRoot.cid, '4');
    assert.equal(saved.settings.targetRoot.path, '/影视库');

    const { jobId } = await env.manager.scan({});
    const plan = await waitFor(() => {
      const p = env.manager.getPlan(jobId);
      return p && p.state === 'preview' ? p : null;
    });
    const movie = plan.items.find((it) => it.sourceName.startsWith('流浪地球'));
    const e1 = plan.items.find((it) => it.sourceName.includes('S01E01'));
    assert.equal(plan.targetRoot.path, '/影视库');
    assert.equal(movie.targetDirPath, '/影视库/电影/流浪地球 (2019)');
    assert.equal(e1.targetDirPath, '/影视库/电视剧/未分类/三体 (2023)/Season 01');
    assert.ok(!plan.error, '源文件仍在整理目标之外时应可正常预览');

    await env.manager.execute(jobId, { confirm: true, itemIds: [movie.id] });
    await waitFor(() => {
      const p = env.manager.getPlan(jobId);
      return p && p.state === 'completed' ? p : null;
    });
    const top = env.tree['4'].find((n) => n.isDir && n.name === '电影');
    assert.ok(top, '电影目录创建在所选整理目标下，而不是网盘根目录');
    assert.equal(env.tree['0'].filter((n) => n.isDir && n.name === '电影').length, 1);
  } finally {
    await env.manager.close().catch(() => {});
    env.cleanup();
  }
});
