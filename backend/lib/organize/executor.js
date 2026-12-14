'use strict';

const { isThrottleError } = require('../ratelimit');
const { TYPE_DIRS, splitPath, countByState } = require('./planner');

const COOLDOWN_POLL_MS = 250;
const COPY_POLL_MS = 1000;
const COPY_TIMEOUT_MS = 30000;

function cleanText(v) {
  return String(v == null ? '' : v);
}

function sanitizeError(err) {
  const msg = cleanText(err && err.message ? err.message : err);
  return msg.replace(/(api_key|token|cookie|password|authorization)\s*[=:]\s*[^\s&]+/gi, '$1=***').slice(0, 300);
}

function createExecutor({
  api,
  index,
  planner,
  mediaProxy,
  getSettings,
  getLimits,
  logger,
  now = () => Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  onProgress,
  onUpdate,
  isPauseRequested,
  isCancelRequested,
  checkAccount,
} = {}) {
  function settings() {
    return typeof getSettings === 'function' ? getSettings() : (getSettings || {});
  }

  async function listAllSafe(cid, refresh = false) {
    if (typeof api.listAll === 'function') return api.listAll(cid, refresh ? { refresh: true } : {});
    const out = [];
    let offset = 0;
    for (;;) {
      const page = await api.listDir(cid, { offset, limit: 1150, ...(refresh ? { refresh: true } : {}) });
      const files = page.files || [];
      out.push(...files);
      offset += files.length;
      if (!files.length || offset >= page.total) break;
    }
    return out;
  }

  function persist(plan, update) {
    plan.updatedAt = now();
    if (typeof onUpdate === 'function') {
      try { onUpdate(plan); } catch { /* ignore */ }
    }
  }

  function checkFlags(plan) {
    if (isCancelRequested && isCancelRequested()) return 'cancel';
    if (isPauseRequested && isPauseRequested()) return 'pause';
    return '';
  }

  async function waitCooldown(plan) {
    if (!api || !api.limiter || typeof api.limiter.snapshot !== 'function') return false;
    for (;;) {
      const flag = checkFlags(plan);
      if (flag === 'cancel') return true;
      if (flag === 'pause') return true;
      const snap = api.limiter.snapshot();
      const ms = Number(snap && snap.cooldownMs) || 0;
      if (ms <= 0) return false;
      await sleep(Math.min(COOLDOWN_POLL_MS, ms));
    }
  }

  async function ensureDirCached(plan, targetDirPath) {
    if (!plan._dirCache) plan._dirCache = new Map();
    if (plan._dirCache.has(targetDirPath)) return plan._dirCache.get(targetDirPath);
    const segs = splitPath(targetDirPath);
    if (!segs || segs.length < 2) throw new Error('目标目录非法');
    let parentCid = '0';
    let current = '';
    for (const seg of segs) {
      current = `${current}/${seg}`;
      if (plan._dirCache.has(current)) {
        parentCid = plan._dirCache.get(current);
        continue;
      }
      const items = await listAllSafe(parentCid, true);
      let node = (items || []).find((n) => cleanText(n.name) === seg);
      if (node && !node.isDir) throw new Error(`路径「${current}」是文件，不能作为目标目录`);
      if (!node) {
        const created = await api.mkdir(parentCid, seg);
        if (!created || !created.id) throw new Error(`创建目录失败：${current}`);
        node = { id: cleanText(created.id), name: cleanText(created.name || seg), isDir: true };
        if (index && index.ready && typeof index.insertDir === 'function') {
          try { index.insertDir({ id: cleanText(node.id), name: node.name, pid: parentCid }); } catch { /* ignore */ }
        }
      }
      parentCid = cleanText(node.id);
      plan._dirCache.set(current, parentCid);
    }
    plan._dirCache.set(targetDirPath, parentCid);
    return parentCid;
  }

  function batchForItem(plan, item, action) {
    const ops = [];
    let n = (plan._opSeq || 0);
    const add = (kind, fileId, sourcePid, sourceName, targetName, overwrite) => {
      n += 1;
      ops.push({
        opId: `o_${String(n).padStart(4, '0')}`,
        itemId: item.id,
        kind,
        fileId: cleanText(fileId),
        sourcePid: cleanText(sourcePid),
        sourceName: cleanText(sourceName),
        targetName: cleanText(targetName),
        action,
        overwrite: Boolean(overwrite),
        needsRename: cleanText(sourceName) !== cleanText(targetName),
        status: 'pending',
        error: null,
        targetFileId: '',
      });
    };
    if (!item._attachOnly && !item._videoDone) {
      add('video', item.fileId, item.sourcePid, item.sourceName, item.targetName, item.overwrite);
    }
    for (const att of item.attachments || []) {
      if (att.status === 'done') continue;
      add('attachment', att.fileId, att.sourcePid || item.sourcePid, att.sourceName, att.targetName, att.overwrite);
    }
    plan._opSeq = n;
    return ops;
  }

  function buildBatchesFor(items, plan, actionByItem) {
    const s = settings();
    const batches = [];
    let seq = 0;
    const actionOf = (item) => actionByItem.get(item.id) || (item.action === 'copy' ? 'copy' : item.action === 'rename' ? 'rename' : s.mode === 'copy' ? 'copy' : 'move');
    const overwriteItems = [];
    const normal = [];
    for (const item of items) {
      const action = actionOf(item);
      if (action === 'rename') {
        overwriteItems.push({ item, action });
      } else if (item.overwrite || (item.attachments || []).some((a) => a.overwrite)) {
        overwriteItems.push({ item, action });
      } else {
        normal.push({ item, action });
      }
    }
    const addBatch = (item, action, single) => {
      seq += 1;
      return {
        id: `b_${String(seq).padStart(4, '0')}`,
        index: 0,
        action,
        targetDirPath: item.targetDirPath,
        targetDirCid: item.targetDirCid || '',
        ops: batchForItem(plan, item, action),
        state: 'pending',
        attempts: 0,
        startedAt: 0,
        finishedAt: 0,
        _single: Boolean(single),
      };
    };
    for (const entry of overwriteItems) batches.push(addBatch(entry.item, entry.action, true));
    normal.sort((a, b) => {
      const ka = `${a.action}|${a.item.targetDirPath}|${a.item.id}`;
      const kb = `${b.action}|${b.item.targetDirPath}|${b.item.id}`;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
    const groups = new Map();
    for (const entry of normal) {
      const key = `${entry.action}|${entry.item.targetDirPath}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    }
    for (const entries of groups.values()) {
      let current = null;
      let names = new Set();
      for (const entry of entries) {
        const ops = batchForItem(plan, entry.item, entry.action);
        const needNew = !current
          || current.ops.length + ops.length > 20
          || ops.some((o) => names.has(o.sourceName) || (names.has(o.targetName) && o.sourceName !== o.targetName));
        if (needNew) {
          seq += 1;
          current = {
            id: `b_${String(seq).padStart(4, '0')}`,
            index: 0,
            action: entry.action,
            targetDirPath: entry.item.targetDirPath,
            targetDirCid: entry.item.targetDirCid || '',
            ops: [],
            state: 'pending',
            attempts: 0,
            startedAt: 0,
            finishedAt: 0,
          };
          batches.push(current);
          names = new Set();
        }
        current.ops.push(...ops);
        for (const o of ops) { names.add(o.sourceName); names.add(o.targetName); }
      }
    }
    batches.forEach((b, idx) => { b.index = idx + 1; });
    return batches;
  }

  function opResultToItem(item) {
    // 由 plan.batches 的 ops 汇总 item 状态
    const ops = [];
    for (const b of planBatchesOfItem(item)) ops.push(...b.ops);
    if (!ops.length) return item;
    const video = ops.find((o) => o.kind === 'video');
    const atts = ops.filter((o) => o.kind === 'attachment');
    if (video && video.status === 'done') {
      if (atts.every((o) => o.status === 'done')) item.status = 'done';
      else if (atts.some((o) => ['failed', 'unknown'].includes(o.status))) item.status = 'partial';
      else item.status = 'partial';
      if (item.status === 'done') item.selected = false;
    } else if (video && video.status === 'unknown') {
      item.status = 'unknown';
    } else if (video && video.status === 'failed') {
      item.status = 'failed';
    } else if (video && video.status === 'skipped') {
      item.status = 'skipped';
    } else if (!video) {
      if (atts.length && atts.every((o) => o.status === 'done')) item.status = 'done';
      else if (atts.some((o) => o.status === 'failed')) item.status = 'failed';
    } else {
      item.status = 'pending';
    }
    if (item.status === 'done' || item.status === 'partial') {
      item.result = { ...(item.result || {}), at: now(), moved: ops.filter((o) => o.status === 'done').length };
    }
    return item;
  }

  function planBatchesOfItem(item) {
    // 当前执行上下文通过闭包 plan 查找
    const plan = currentPlan;
    if (!plan) return [];
    return (plan.batches || []).filter((b) => b.ops.some((o) => o.itemId === item.id));
  }

  let currentPlan = null;

  async function reconcileBatch(plan, batch, refreshLists = true) {
    const targetCid = batch.targetDirCid;
    let targetItems = [];
    try {
      targetItems = await listAllSafe(targetCid, refreshLists);
    } catch {
      targetItems = [];
    }
    const byName = new Map();
    for (const node of targetItems) {
      if (!byName.has(cleanText(node.name))) byName.set(cleanText(node.name), []);
      byName.get(cleanText(node.name)).push(node);
    }
    let sourceItems = null;
    const sourceCids = [...new Set(batch.ops.map((o) => o.sourcePid).filter(Boolean))];
    const getSourceNames = async (cid) => {
      if (!sourceItems) sourceItems = new Map();
      if (!sourceItems.has(cid)) {
        let list = [];
        try { list = await listAllSafe(cid, false); } catch { list = []; }
        sourceItems.set(cid, new Set((list || []).map((n) => cleanText(n.name))));
      }
      return sourceItems.get(cid);
    };
    for (const op of batch.ops) {
      if (op.status !== 'in_flight') continue;
      let found = byName.get(op.sourceName) || [];
      if (found.length > 1 && op.fileId) {
        const exact = found.find((n) => cleanText(n.id) === op.fileId);
        if (exact) found = [exact];
      }
      const node = found[0];
      if (node) {
        op.status = 'done';
        op.targetFileId = cleanText(node.id);
        continue;
      }
      const srcNames = await getSourceNames(op.sourcePid);
      if (srcNames.has(op.sourceName)) {
        // move/copy 后源仍在，可能是失败；但 move 也可能因同名被改名；保守标记 pending 由逐项重试或 unknown
        op.status = op.action === 'copy' ? 'failed' : 'unknown';
        op.error = op.error || '对账未在目标目录找到文件';
      } else {
        op.status = op.action === 'copy' ? 'failed' : 'unknown';
        op.error = op.error || '源文件已消失且目标目录未找到，需人工确认';
      }
    }
  }

  async function renameOps(plan, batch) {
    for (const op of batch.ops) {
      if (op.status !== 'done' || !op.needsRename || !op.targetFileId) continue;
      try {
        await api.rename(op.targetFileId, op.targetName);
        op.status = 'done';
        op.error = null;
      } catch (err) {
        op.status = 'failed';
        op.error = `重命名失败：${sanitizeError(err)}`;
      }
    }
  }

  async function executeBatch(plan, batch, { auto } = {}) {
    const s = settings();
    batch.state = 'running';
    batch.attempts = (batch.attempts || 0) + 1;
    batch.startedAt = now();
    const ops = batch.ops.filter((o) => o.status === 'pending');
    if (!ops.length) {
      batch.state = 'done';
      batch.finishedAt = now();
      return batch;
    }
    for (const op of ops) op.status = 'in_flight';
    for (const op of ops) {
      const item = plan.items.find((it) => it.id === op.itemId);
      if (item) item.status = 'in_flight';
    }
    persist(plan);
    const action = batch.action;
    try {
      if (action === 'rename') {
        for (const op of ops) {
          try {
            await api.rename(op.fileId, op.targetName);
            op.status = 'done';
            op.targetFileId = op.fileId;
          } catch (err) {
            op.status = 'failed';
            op.error = sanitizeError(err);
          }
        }
        batch.finishedAt = now();
        batch.state = batch.ops.every((o) => o.status === 'done') ? 'done' : 'partial';
        return batch;
      }
      // 覆盖：同一目标名只处理单文件批；先移除旧目标
      for (const op of ops.filter((o) => o.overwrite)) {
        let targetList = [];
        try { targetList = await listAllSafe(batch.targetDirCid, true); } catch (err) {
          op.status = 'failed';
          op.error = `覆盖前读取目标目录失败：${sanitizeError(err)}`;
          continue;
        }
        const old = (targetList || []).find((n) => cleanText(n.name) === op.targetName);
        if (old) {
          try {
            await api.remove([cleanText(old.id)]);
          } catch (err) {
            op.status = 'failed';
            op.error = `删除旧文件失败：${sanitizeError(err)}`;
          }
        }
      }
      const runnable = ops.filter((o) => o.status === 'in_flight');
      if (runnable.length) {
        const fileIds = runnable.map((o) => o.fileId);
        try {
          if (action === 'copy') await api.copy(fileIds, batch.targetDirCid);
          else await api.move(fileIds, batch.targetDirCid);
          if (action === 'copy') {
            // 复制可能异步：轮询目标目录直到出现或超时
            const deadline = now() + COPY_TIMEOUT_MS;
            for (;;) {
              await sleep(COPY_POLL_MS);
              const list = await listAllSafe(batch.targetDirCid, true);
              const names = new Set((list || []).map((n) => cleanText(n.name)));
              if (runnable.every((o) => names.has(o.sourceName))) break;
              if (now() >= deadline) break;
            }
          }
        } catch (err) {
          if (isThrottleError(err)) {
            for (const op of runnable) op.status = 'pending';
            throw err;
          }
          // 非限流批错误：降级逐项执行；先对账确认未生效
          await reconcileBatch(plan, { ...batch, ops: runnable }, true);
          for (const op of runnable.filter((o) => o.status === 'in_flight')) {
            try {
              if (action === 'copy') await api.copy([op.fileId], batch.targetDirCid);
              else await api.move([op.fileId], batch.targetDirCid);
            } catch (err2) {
              if (isThrottleError(err2)) {
                for (const o of runnable.filter((x) => x.status === 'in_flight')) o.status = 'pending';
                throw err2;
              }
              op.status = 'failed';
              op.error = sanitizeError(err2);
            }
          }
        }
      }
      await reconcileBatch(plan, batch, true);
      await renameOps(plan, batch);
      // 更新批次/条目
      const failed = batch.ops.some((o) => ['failed', 'unknown'].includes(o.status));
      batch.state = failed ? 'partial' : 'done';
      batch.finishedAt = now();
      for (const item of plan.items) {
        if (!batch.ops.some((o) => o.itemId === item.id)) continue;
        // 只更新本批涉及的 item；该项的其他批次若未执行，状态仍按汇总
        const allOps = plan.batches.filter((b) => b.ops.some((o) => o.itemId === item.id)).flatMap((b) => b.ops);
        const video = allOps.find((o) => o.kind === 'video');
        const atts = allOps.filter((o) => o.kind === 'attachment');
        if (video) {
          if (video.status === 'done') {
            item.status = atts.every((o) => o.status === 'done') ? 'done' : atts.some((o) => o.status === 'failed' || o.status === 'unknown') ? 'partial' : 'pending';
          } else if (video.status === 'failed') item.status = 'failed';
          else if (video.status === 'unknown') item.status = 'unknown';
          else if (video.status === 'skipped') item.status = 'skipped';
          else item.status = 'pending';
        } else {
          item.status = atts.length && atts.every((o) => o.status === 'done') ? 'done' : 'pending';
        }
        if (item.status === 'done' || item.status === 'partial') {
          item.result = { ...(item.result || {}), at: now(), moved: allOps.filter((o) => o.status === 'done').length };
        }
        // 回写 item 附件状态
        for (const att of item.attachments || []) {
          const op = allOps.find((o) => o.kind === 'attachment' && o.fileId === att.fileId);
          if (op && op.status === 'done') att.status = 'done';
          else if (op && ['failed', 'unknown'].includes(op.status)) att.status = op.status;
        }
      }
      return batch;
    } catch (err) {
      if (isThrottleError(err)) throw err;
      // 未知批错误：标记未完成的 op 失败
      for (const op of batch.ops) {
        if (op.status === 'in_flight') {
          op.status = 'failed';
          op.error = sanitizeError(err);
        }
      }
      batch.state = 'failed';
      batch.finishedAt = now();
      for (const item of plan.items) {
        if (!batch.ops.some((o) => o.itemId === item.id)) continue;
        const video = batch.ops.find((o) => o.itemId === item.id && o.kind === 'video');
        if (video && video.status === 'failed') item.status = 'failed';
        else if (item.status === 'in_flight') item.status = 'pending';
      }
      return batch;
    }
  }

  function linkageForBatch(plan, batch) {
    const details = plan.linkage.details || [];
    for (const op of batch.ops) {
      if (op.status !== 'done') continue;
      if (!index || !index.ready) {
        if (plan.linkage.index === 'skipped') plan.linkage.index = 'skipped';
        continue;
      }
      try {
        const item = plan.items.find((it) => it.id === op.itemId);
        if (batch.action === 'move') {
          if (typeof index.moveNodes === 'function') index.moveNodes([op.fileId], batch.targetDirCid);
          if (op.needsRename && op.targetFileId) {
            if (typeof index.renameNode === 'function') index.renameNode(op.targetFileId, op.targetName);
          } else if (typeof index.renameNode === 'function') index.renameNode(op.fileId, op.targetName);
          plan.linkage.index = 'ok';
        } else if (batch.action === 'rename') {
          if (typeof index.renameNode === 'function') index.renameNode(op.fileId, op.targetName);
          plan.linkage.index = 'ok';
        } else if (batch.action === 'copy') {
          // 复制是异步的，索引需要刷新目标目录
          if (typeof index.refreshDir === 'function') {
            index.refreshDir(batch.targetDirCid).catch(() => {});
            plan.linkage.index = 'partial';
            details.push(`复制后请刷新索引目录：${batch.targetDirPath}`);
          }
        }
        if (item) item.result = { ...(item.result || {}), note: 'index linked' };
      } catch (err) {
        plan.linkage.index = 'partial';
        details.push(`索引联动失败：${sanitizeError(err)}`);
      }
    }
    plan.linkage.details = details;
  }

  async function finalize(plan, { auto = false } = {}) {
    plan.counts = countByState(plan.items);
    const selected = plan.items.filter((it) => it._touched || ['done', 'partial', 'failed', 'unknown'].includes(it.status));
    const success = plan.items.filter((it) => ['done', 'partial'].includes(it.status)).length;
    const failed = plan.items.filter((it) => ['failed', 'unknown'].includes(it.status)).length;
    if (plan.error && plan.error.code === 'account_changed') plan.state = 'failed';
    else if (success === 0 && failed > 0) plan.state = 'failed';
    else plan.state = 'completed';
    plan.phase = 'execute';
    plan.pauseReason = '';
    plan.pauseRequested = false;
    plan.cancelRequested = false;
    if (success > 0 && mediaProxy && typeof mediaProxy.clearCache === 'function') {
      try {
        mediaProxy.clearCache('organize');
        plan.linkage.mediaProxy = 'ok';
      } catch (err) {
        plan.linkage.mediaProxy = 'failed';
        plan.linkage.details.push(`媒体反代缓存清理失败：${sanitizeError(err)}`);
      }
    } else if (plan.linkage.mediaProxy === 'skipped') {
      plan.linkage.mediaProxy = 'skipped';
    }
    plan.updatedAt = now();
    return plan;
  }

  async function run(plan, { itemIds = null, confirmOverwrite = false, auto = false, resume = false, onUpdate: updateCb } = {}) {
    currentPlan = plan;
    if (typeof updateCb === 'function') onUpdate = updateCb;
    const s = settings();
    if (!resume) {
      if (plan.state !== 'preview') {
        const err = new Error('计划状态不可执行');
        err.code = 'invalid_state';
        throw err;
      }
      const selectedIds = Array.isArray(itemIds) && itemIds.length ? new Set(itemIds.map(String)) : new Set(plan.items.filter((it) => it.selected).map((it) => String(it.id)));
      const chosen = [];
      for (const item of plan.items) {
        if (selectedIds.has(String(item.id))) {
          if (item.conflict || item.excluded || !['ready', 'needs-confirm'].includes(item.status)) {
            const err = new Error(`条目不可执行：${item.id}`);
            err.code = 'not_executable';
            err.itemId = item.id;
            throw err;
          }
          if (auto && (item.overwrite || item.confidence !== 'high' || item._needsConfirm || item.tmdbAmbiguous || item.extra)) {
            const err = new Error(`自动整理不能执行需要确认的条目：${item.id}`);
            err.code = 'not_executable';
            throw err;
          }
          chosen.push(item);
        } else if (['ready', 'needs-confirm'].includes(item.status) && item.selected) {
          item.selected = false;
          item.status = 'skipped';
        }
      }
      if (!chosen.length) {
        const err = new Error('没有选中的可执行条目');
        err.code = 'nothing_to_execute';
        throw err;
      }
      if (chosen.some((it) => it.overwrite) && !confirmOverwrite) {
        const err = new Error('选中的条目需要覆盖旧文件，必须二次确认');
        err.code = 'overwrite_not_confirmed';
        throw err;
      }
      for (const item of chosen) {
        item.selected = true;
        item.status = 'pending';
        item.error = null;
        item._touched = true;
        for (const att of item.attachments || []) {
          if (att.status !== 'done') {
            att.status = 'pending';
            att.error = null;
          }
        }
      }
      plan._selectedIds = chosen.map((it) => it.id);
      plan.state = 'executing';
      plan.phase = 'execute';
      plan.error = null;
    } else {
      plan.state = 'executing';
      plan.error = null;
      plan.pauseRequested = false;
      plan.cancelRequested = false;
      for (const item of plan.items) {
        if (item.status === 'pending' || item.status === 'in_flight') {
          item.status = 'pending';
          item._touched = true;
          for (const att of item.attachments || []) {
            if (['in_flight', 'failed', 'unknown'].includes(att.status)) att.status = 'pending';
          }
        }
      }
    }
    plan.updatedAt = now();
    persist(plan);

    if (typeof checkAccount === 'function') {
      try {
        const res = await checkAccount();
        if (res && res.ok === false) throw new Error(res.message || '账号不一致');
      } catch (err) {
        plan.state = 'failed';
        plan.error = { code: 'account_changed', message: sanitizeError(err) };
        plan.updatedAt = now();
        return plan;
      }
    }

    const targetItems = plan.items.filter((it) => it.status === 'pending' || it.status === 'in_flight');
    // 先确保目标目录存在
    plan._dirCache = plan._dirCache || new Map();
    const failedDirs = new Map();
    for (const item of targetItems) {
      try {
        const cid = await ensureDirCached(plan, item.targetDirPath);
        item.targetDirCid = cid;
      } catch (err) {
        failedDirs.set(item.id, sanitizeError(err));
        item.status = 'failed';
        item.error = `目标目录准备失败：${sanitizeError(err)}`;
      }
    }
    // 源文件预检（每源目录一次；失败只影响对应项）
    const sourceCheck = new Map();
    const sourceDirCache = new Map();
    for (const item of targetItems) {
      if (item.status === 'failed') continue;
      const srcKey = item.sourcePid;
      if (!sourceCheck.has(srcKey)) {
        try {
          const list = await listAllSafe(srcKey, true);
          sourceDirCache.set(srcKey, new Set((list || []).map((n) => cleanText(n.name))));
          sourceCheck.set(srcKey, true);
        } catch {
          sourceCheck.set(srcKey, false);
        }
      }
      const set = sourceDirCache.get(srcKey);
      if (sourceCheck.get(srcKey) && set && !set.has(item.sourceName)) {
        item.status = 'failed';
        item.error = '源文件不存在或已被移动';
      }
    }
    const runnable = targetItems.filter((it) => it.status === 'pending');
    if (!runnable.length) {
      await finalize(plan, { auto });
      return plan;
    }
    plan.state = 'executing';
    const actionByItem = new Map();
    for (const item of runnable) {
      if (item.targetDirCid && item.sourcePid && cleanText(item.targetDirCid) === cleanText(item.sourcePid)) {
        actionByItem.set(item.id, 'rename');
      } else {
        actionByItem.set(item.id, item.action === 'copy' ? 'copy' : 'move');
      }
    }
    plan.batches = buildBatchesFor(runnable, plan, actionByItem);
    plan.batchCursor = 0;
    persist(plan);

    for (let i = 0; i < plan.batches.length; i += 1) {
      const batch = plan.batches[i];
      plan.activeBatchIndex = i + 1;
      if (batch.state === 'done' || batch.state === 'partial') continue;
      if (batch.ops.every((o) => o.status === 'done')) { batch.state = 'done'; continue; }
      const flag = checkFlags(plan);
      if (flag === 'cancel') break;
      if (flag === 'pause') break;
      if (await waitCooldown(plan)) {
        const flag2 = checkFlags(plan);
        if (flag2 === 'cancel') break;
        if (flag2 === 'pause') break;
      }
      try {
        await executeBatch(plan, batch, { auto });
        if (batch.state === 'done' || batch.state === 'partial') linkageForBatch(plan, batch);
      } catch (err) {
        if (isThrottleError(err)) {
          for (const op of batch.ops) {
            if (op.status === 'in_flight') op.status = 'pending';
          }
          for (const item of plan.items) {
            if (item.status === 'in_flight') item.status = 'pending';
          }
          plan.state = auto ? 'rate-limited' : 'paused-by-throttle';
          plan.pauseReason = 'throttle';
          plan.lastThrottleError = {
            code: err.code || 'throttled',
            message: sanitizeError(err),
            at: now(),
          };
          plan.updatedAt = now();
          persist(plan);
          return plan;
        }
        throw err;
      }
      plan.updatedAt = now();
      if (typeof onProgress === 'function') {
        onProgress({ jobId: plan.jobId, batch: i + 1, total: plan.batches.length, counts: countByState(plan.items) });
      }
      persist(plan);
      const after = checkFlags(plan);
      if (after === 'cancel' || after === 'pause') break;
    }

    // 取消 / 暂停：未执行的保持 pending，等待用户继续或取消
    const flag = checkFlags(plan);
    if (flag === 'cancel' || plan.cancelRequested) {
      for (const item of plan.items) {
        if (['pending', 'in_flight'].includes(item.status)) {
          item.status = 'skipped';
          item.selected = false;
        }
      }
      plan.cancelRequested = false;
      plan.state = 'cancelled';
      plan.pauseReason = '';
      plan.counts = countByState(plan.items);
      plan.updatedAt = now();
      persist(plan);
      return plan;
    }
    if (flag === 'pause' || plan.pauseRequested) {
      plan.pauseRequested = false;
      plan.pauseReason = 'user';
      plan.state = 'paused';
      plan.counts = countByState(plan.items);
      plan.updatedAt = now();
      persist(plan);
      return plan;
    }
    return finalize(plan, { auto });
  }

  async function retry(plan, { itemIds = null, confirmOverwrite = false, confirm = false, onUpdate: updateCb } = {}) {
    currentPlan = plan;
    if (typeof updateCb === 'function') onUpdate = updateCb;
    if (!confirm) {
      const err = new Error('重试需要确认');
      err.code = 'bad_request';
      throw err;
    }
    if (plan.state !== 'completed' && plan.state !== 'failed' && plan.state !== 'cancelled' && plan.state !== 'interrupted' && plan.state !== 'rate-limited') {
      const err = new Error('当前状态不可重试');
      err.code = 'invalid_state';
      throw err;
    }
    const idSet = Array.isArray(itemIds) && itemIds.length ? new Set(itemIds.map(String)) : null;
    const retryable = [];
    for (const item of plan.items) {
      if (idSet && !idSet.has(String(item.id))) continue;
      const isRetry = ['failed', 'partial', 'unknown', 'pending'].includes(item.status);
      if (!isRetry) continue;
      retryable.push(item);
    }
    if (!retryable.length) {
      const err = new Error('没有可重试的条目');
      err.code = 'nothing_to_retry';
      throw err;
    }
    if (retryable.some((it) => it.overwrite) && !confirmOverwrite) {
      const err = new Error('重试包含覆盖项，必须二次确认');
      err.code = 'overwrite_not_confirmed';
      throw err;
    }
    for (const item of retryable) {
      if (item.status === 'partial') {
        item._videoDone = true;
        for (const att of item.attachments || []) {
          if (['failed', 'unknown', 'pending', 'in_flight'].includes(att.status)) {
            att.status = 'pending';
            att.error = null;
          }
        }
        item.status = 'pending';
      } else {
        item.status = 'pending';
        item.error = null;
        for (const att of item.attachments || []) {
          if (att.status !== 'done') {
            att.status = 'pending';
            att.error = null;
          }
        }
      }
      item.selected = true;
      item._touched = true;
    }
    // 只处理重试项，避免动已 done 的项；已选中的其它项保持
    plan.state = 'preview'; // 便于 run 走非 resume 冻结逻辑？直接走 resume 分支
    plan.state = 'completed';
    plan._retryIds = retryable.map((it) => it.id);
    plan.state = 'executing';
    plan.error = null;
    plan.pauseRequested = false;
    plan.cancelRequested = false;
    // run 的 resume 分支只处理 pending/in_flight；其他项不会动
    return run(plan, { resume: true, confirmOverwrite, auto: false, onUpdate: updateCb });
  }

  return { run, retry };
}

module.exports = { createExecutor, sanitizeError };
