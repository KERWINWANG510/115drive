'use strict';

const path = require('node:path');
const { recognize } = require('./recognize');
const { renderTemplate, buildTemplateContext } = require('./template');
const { resolveCategory } = require('./category-strategy');

const BATCH_SIZE = 20;
const ROOT_NAMES = new Set(['', '全部文件', '根目录', '根', 'root', '/', '0']);
const SKIP_DIRS = new Set(['#recycle', '@eadir', '.trash', '$recycle.bin', 'system volume information']);
const ATTACHMENT_EXTS = new Set(['.srt', '.ass', '.ssa', '.sup', '.nfo']);
const RESERVED_TOP = ['电影', '电视剧'];
const TYPE_DIRS = { movie: '电影', tv: '电视剧' };
const DEFAULT_TARGET_ROOT = { cid: '0', name: '网盘根目录', path: '/' };

function str(v) {
  return String(v == null ? '' : v);
}

function normSegments(list) {
  return (Array.isArray(list) ? list : [])
    .map((x) => str(x).trim())
    .filter((x) => x && !ROOT_NAMES.has(x.toLowerCase()));
}

function safeSegments(value) {
  const out = [];
  for (const raw of str(value).split('/')) {
    const seg = raw.trim();
    if (!seg || seg === '.') continue;
    if (seg === '..' || /[\\:*?"<>|\u0000-\u001f]/.test(seg)) return null;
    out.push(seg);
  }
  return out;
}

function splitPath(value) {
  const segs = safeSegments(value);
  if (!segs || segs.length === 0) return null;
  return segs;
}

function sourceSegments(folder) {
  const fromPath = splitPath(folder && folder.path);
  if (fromPath && fromPath.length) return fromPath;
  return [str(folder && folder.name)].filter(Boolean);
}

function isUnder(segments, prefix) {
  if (!Array.isArray(segments) || !Array.isArray(prefix) || segments.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) if (segments[i] !== prefix[i]) return false;
  return true;
}

function overlaps(a, b) {
  return isUnder(a, b) || isUnder(b, a);
}

function targetRootOf(s) {
  const raw = s && s.targetRoot && typeof s.targetRoot === 'object' ? s.targetRoot : null;
  const cid = str(raw && (raw.cid || raw.id)).trim();
  if (!cid || cid === '0' || ROOT_NAMES.has(cid.toLowerCase())) return { ...DEFAULT_TARGET_ROOT, segments: [] };
  let segs = splitPath(raw && raw.path) || [];
  const name = str(raw && raw.name).trim();
  if (!segs.length && name) segs = [name];
  if (!segs.length) return { ...DEFAULT_TARGET_ROOT, segments: [] };
  return { cid, name: name || segs[segs.length - 1], path: `/${segs.join('/')}`, segments: segs };
}

// 将目标路径归一化为“相对整理目标根”的段；兼容只写 /电影/... 的旧手工路径。
function targetRelativeSegments(segs, targetRoot) {
  if (!Array.isArray(segs) || !segs.length) return null;
  const base = targetRoot && Array.isArray(targetRoot.segments) ? targetRoot.segments : [];
  if (base.length && isUnder(segs, base)) {
    const rel = segs.slice(base.length);
    return rel.length ? rel : null;
  }
  if (RESERVED_TOP.includes(segs[0])) return segs;
  return null;
}

function normalizeExt(name) {
  const ext = path.extname(str(name)).toLowerCase();
  return ext;
}

function stemOf(name) {
  const base = path.basename(str(name));
  const ext = path.extname(base);
  return ext ? base.slice(0, -ext.length) : base;
}

function extOf(name) {
  return normalizeExt(name);
}

function countByState(items) {
  const counts = {
    videos: items.length,
    ready: 0,
    needsConfirm: 0,
    conflicts: 0,
    excluded: 0,
    done: 0,
    partial: 0,
    failed: 0,
    skipped: 0,
    unknown: 0,
  };
  for (const it of items) {
    if (it.status === 'ready') counts.ready += 1;
    else if (it.status === 'needs-confirm') counts.needsConfirm += 1;
    else if (it.status === 'conflict') counts.conflicts += 1;
    else if (it.status === 'excluded') counts.excluded += 1;
    else if (it.status === 'done') counts.done += 1;
    else if (it.status === 'partial') counts.partial += 1;
    else if (it.status === 'failed') counts.failed += 1;
    else if (it.status === 'skipped') counts.skipped += 1;
    else if (it.status === 'unknown') counts.unknown += 1;
  }
  return counts;
}

function isExecutableItem(item) {
  return Boolean(item && !item.conflict && ['ready', 'needs-confirm'].includes(item.status));
}

function defaultAction(settings) {
  return settings && settings.mode === 'copy' ? 'copy' : 'move';
}

function createPlanner({
  api,
  index,
  tmdb,
  getSettings,
  getStrategy,
  logger,
  now = () => Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
} = {}) {
  function settings() {
    return typeof getSettings === 'function' ? getSettings() : (getSettings || {});
  }

  function strategy() {
    return typeof getStrategy === 'function' ? getStrategy() : (getStrategy || null);
  }

  // ---------------------------------------------------------------- sources
  async function validateTargetRoot(input) {
    const raw = input && input.targetRoot && typeof input.targetRoot === 'object' ? input.targetRoot : input;
    const cid = str(raw && (raw.cid || raw.id)).trim();
    if (!cid || cid === '0') {
      return { ok: true, targetRoot: { ...DEFAULT_TARGET_ROOT, segments: [] }, errors: [] };
    }
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(cid)) {
      return {
        ok: false,
        targetRoot: null,
        errors: [{ code: 'target_root_invalid', cid, message: '整理目标目录 ID 非法' }],
      };
    }
    let info;
    try {
      info = await api.getDirInfo(cid);
    } catch (err) {
      return {
        ok: false,
        targetRoot: null,
        errors: [{ code: 'target_root_missing', cid, message: `无法读取整理目标目录：${err.message}` }],
      };
    }
    if (!info || !info.isDir) {
      return {
        ok: false,
        targetRoot: null,
        errors: [{ code: 'target_root_not_dir', cid, message: '整理目标必须是文件夹' }],
      };
    }
    let segs = normSegments((info.paths || []).map((p) => p.name));
    const name = str(info.name).trim() || str(raw.name).trim();
    if (name && segs[segs.length - 1] !== name) segs = [...segs, name];
    if (!segs.length) {
      return {
        ok: false,
        targetRoot: null,
        errors: [{ code: 'target_root_path', cid, message: '无法解析整理目标目录的完整路径' }],
      };
    }
    return {
      ok: true,
      targetRoot: { cid, name: name || segs[segs.length - 1], path: `/${segs.join('/')}`, segments: segs },
      errors: [],
    };
  }

  async function validateSourceFolders(input, targetRootInput) {
    const cids = [];
    for (const raw of Array.isArray(input) ? input : []) {
      const cid = str(raw && (raw.cid || raw.id || raw));
      if (cid && !cids.includes(cid)) cids.push(cid);
    }
    const targetRoot = targetRootInput ? targetRootOf({ targetRoot: targetRootInput }) : targetRootOf(settings());
    const folders = [];
    const errors = [];
    for (const cid of cids) {
      if (cid === '0') {
        errors.push({ code: 'source_root', cid, path: '/', message: '不能选择网盘根目录作为来源，请选择具体文件夹' });
        continue;
      }
      let info;
      try {
        info = await api.getDirInfo(cid);
      } catch (err) {
        errors.push({ code: 'source_missing', cid, message: `无法读取来源文件夹：${err.message}` });
        continue;
      }
      if (!info || !info.isDir) {
        errors.push({ code: 'source_not_dir', cid, message: '来源必须是文件夹' });
        continue;
      }
      let segs = normSegments((info.paths || []).map((p) => p.name));
      const name = str(info.name).trim();
      if (name && segs[segs.length - 1] !== name) segs = [...segs, name];
      if (!segs.length) {
        errors.push({ code: 'source_root', cid, message: '不能选择网盘根目录作为来源' });
        continue;
      }
      const abs = `/${segs.join('/')}`;
      if (RESERVED_TOP.includes(segs[0])) {
        errors.push({
          code: 'source_media_dir',
          cid,
          path: abs,
          message: `来源不能是「${RESERVED_TOP.join('」或「')}」或其子目录，请选择待整理的下载/暂存目录`,
        });
        continue;
      }
      if (targetRoot.segments.length && overlaps(segs, targetRoot.segments)) {
        errors.push({
          code: 'source_target_overlap',
          cid,
          path: abs,
          targetRoot: targetRoot.path,
          message: `来源「${abs}」不能与整理目标「${targetRoot.path}」相同或互相包含`,
        });
        continue;
      }
      folders.push({ cid, name, path: abs, segments: segs });
    }
    for (let i = 0; i < folders.length; i += 1) {
      for (let j = i + 1; j < folders.length; j += 1) {
        if (overlaps(folders[i].segments, folders[j].segments)) {
          errors.push({
            code: 'source_overlap',
            cid: folders[j].cid,
            path: folders[j].path,
            message: `来源「${folders[i].path}」与「${folders[j].path}」不能相同或互相包含`,
          });
        }
      }
    }
    return {
      ok: errors.length === 0,
      folders: folders.map((f) => ({ cid: f.cid, name: f.name, path: f.path })),
      _folders: folders,
      errors,
    };
  }

  // ------------------------------------------------------------- candidates
  async function listAllSafe(cid, refresh = false) {
    if (typeof api.listAll === 'function') return api.listAll(cid, refresh ? { refresh: true } : {});
    const out = [];
    let offset = 0;
    for (;;) {
      const page = await api.listDir(cid, { offset, limit: 1150, ...(refresh ? { refresh: true } : {}) });
      out.push(...(page.files || []));
      offset += (page.files || []).length;
      if (!page.files || page.files.length === 0 || offset >= page.total) break;
    }
    return out;
  }

  async function collectFromIndex(source) {
    const srcSegs = sourceSegments(source);
    const files = index.collectFiles({ cids: [String(source.cid)] });
    const all = [];
    for (const node of files) {
      const segs = normSegments(node.segments || []);
      if (!isUnder(segs, srcSegs)) continue;
      const relParts = segs.slice(srcSegs.length);
      if (!relParts.length) continue;
      all.push({
        fileId: str(node.id),
        sourceCid: String(source.cid),
        sourcePid: str(node.pid),
        sourceName: str(node.name),
        sourceRelPath: relParts.join('/'),
        relDirParts: relParts.slice(0, -1),
        size: Number(node.size) || 0,
        fileExt: extOf(node.name),
      });
    }
    return all;
  }

  async function collectFromApi(source, { maxDepth, refreshSources, onProgress, isCancelled }) {
    const out = [];
    const visited = new Set();
    let scanned = 0;
    async function walk(cid, relParts, depth) {
      if (visited.has(cid)) return;
      visited.add(cid);
      if (isCancelled && isCancelled()) {
        const err = new Error('已取消');
        err.code = 'cancelled';
        throw err;
      }
      const items = await listAllSafe(cid, refreshSources && depth === 0);
      for (const node of items) {
        if (!node || !node.name) continue;
        const name = str(node.name);
        if (node.isDir) {
          if (name.startsWith('.') || SKIP_DIRS.has(name.toLowerCase())) continue;
          if (depth >= maxDepth) continue;
          await walk(str(node.id), [...relParts, name], depth + 1);
        } else {
          const relPartsNow = [...relParts, name];
          out.push({
            fileId: str(node.id),
            sourceCid: String(source.cid),
            sourcePid: cid,
            sourceName: name,
            sourceRelPath: relPartsNow.join('/'),
            relDirParts: relParts,
            size: Number(node.size) || 0,
            fileExt: extOf(name),
          });
          scanned += 1;
          if (onProgress && scanned % 25 === 0) onProgress({ scanned, source: source.path, videos: 0 });
        }
      }
      if (onProgress) onProgress({ scanned, source: source.path, videos: 0 });
    }
    await walk(String(source.cid), [], 0);
    return out;
  }

  function indexCanServeSource(source) {
    if (!index || !index.ready) return false;
    if (typeof index.node !== 'function' || !index.node(String(source.cid))) return false;
    if (!index.children || typeof index.children.has !== 'function') return false;
    return index.children.has(String(source.cid));
  }

  function matchAttachments(allFiles, videos) {
    const byDir = new Map();
    const add = (key, val) => {
      if (!byDir.has(key)) byDir.set(key, []);
      byDir.get(key).push(val);
    };
    for (const f of allFiles) add(`${f.sourceCid}|${f.relDirParts.join('/')}`, f);
    const used = new Set();
    for (const video of videos) {
      const dirFiles = byDir.get(`${video.sourceCid}|${video.relDirParts.join('/')}`) || [];
      const vStem = stemOf(video.sourceName).toLowerCase();
      const list = [];
      for (const f of dirFiles) {
        if (f.fileId === video.fileId || used.has(f.fileId)) continue;
        if (!ATTACHMENT_EXTS.has(f.fileExt)) continue;
        if (video.fileExt === f.fileExt) continue;
        const stem = stemOf(f.sourceName).toLowerCase();
        if (stem === vStem || stem.startsWith(`${vStem}.`) || stem.startsWith(`${vStem}-`) || stem.startsWith(`${vStem}_`)) {
          list.push(f);
          used.add(f.fileId);
        }
      }
      video._attachments = list;
    }
    return videos;
  }

  async function collectCandidates({ sourceFolders, refreshSources = false, onProgress, isCancelled } = {}) {
    const s = settings();
    const foldersIn = Array.isArray(sourceFolders) ? sourceFolders : s.sourceFolders || [];
    const warnings = [];
    const allFiles = [];
    const seen = new Set();
    let scanned = 0;
    for (const folder of foldersIn) {
      const source = { cid: str(folder.cid), name: str(folder.name), path: str(folder.path) || `/${folder.name || folder.cid}` };
      if (!source.cid) continue;
      let files = [];
      if (!refreshSources && indexCanServeSource(source)) {
        try {
          files = await collectFromIndex(source);
        } catch (err) {
          warnings.push(`读取本地索引失败，回退 115 列表：${err.message}`);
          files = [];
        }
      }
      if (!files.length) {
        try {
          files = await collectFromApi(source, {
            maxDepth: s.maxDepth,
            refreshSources,
            onProgress,
            isCancelled,
          });
        } catch (err) {
          if (err && err.code === 'cancelled') throw err;
          warnings.push(`读取来源「${source.path}」失败：${err.message}`);
          continue;
        }
      }
      scanned += files.length;
      for (const f of files) {
        if (!f.fileId || seen.has(f.fileId)) continue;
        seen.add(f.fileId);
        allFiles.push(f);
      }
      if (onProgress) onProgress({ scanned, source: source.path, videos: 0 });
    }

    const extSet = new Set((s.extensions || []).map((e) => e.toLowerCase()));
    const minBytes = Number(s.minSizeMB || 0) * 1024 * 1024;
    const words = (s.excludeWords || []).map((w) => w.toLowerCase()).filter(Boolean);
    let skipped = 0;
    const videoFiles = [];
    for (const f of allFiles) {
      if (!extSet.has(f.fileExt)) continue;
      if (words.some((w) => f.sourceName.toLowerCase().includes(w) || f.sourceRelPath.toLowerCase().includes(w))) {
        skipped += 1;
        continue;
      }
      if (minBytes > 0 && f.size > 0 && f.size < minBytes) {
        skipped += 1;
        continue;
      }
      videoFiles.push(f);
    }
    matchAttachments(allFiles, videoFiles);
    let videos = videoFiles.map((f) => ({
      fileId: f.fileId,
      sourceCid: f.sourceCid,
      sourcePid: f.sourcePid,
      sourceName: f.sourceName,
      sourceRelPath: f.sourceRelPath,
      size: f.size,
      fileExt: f.fileExt,
      relDirParts: f.relDirParts,
      attachments: (f._attachments || []).map((a) => ({
        fileId: a.fileId,
        sourcePid: a.sourcePid,
        sourceName: a.sourceName,
        fileExt: a.fileExt,
        size: a.size,
      })),
    }));
    if (onProgress) onProgress({ scanned, videos: videos.length, done: true });
    return {
      candidates: videos,
      stats: { scanned, videos: videos.length, skipped, sources: foldersIn.length },
      warnings,
    };
  }

  // ------------------------------------------------------------- recognition
  function applyMetadata(item, metadata) {
    if (!metadata) return;
    const m = metadata;
    if (m.title) item.title = str(m.title);
    if (m.original_title) item.originalTitle = str(m.original_title);
    if (m.year != null) item.year = Number(m.year) || item.year;
    if (m.mediaType === 'tv' || m.type === 'tv') item.mediaType = 'tv';
    if (m.mediaType === 'movie' || m.type === 'movie') item.mediaType = 'movie';
    if (m.tmdbid || m.id) item.tmdbId = str(m.tmdbid || m.id);
    if (m.imdbid != null) item.imdbId = str(m.imdbid);
    if (m.season != null) item.season = Number(m.season) || null;
    if (m.episode != null) item.episode = Number(m.episode) || null;
    if (m.episode_title || m.episodeTitle) item.episodeTitle = str(m.episode_title || m.episodeTitle);
    if (m.season_year != null) item.seasonYear = Number(m.season_year) || item.seasonYear;
    item.metadata = m;
  }

  async function enrichWithTmdb(items, s, warnings) {
    const keyOn = Boolean(s.metadata && s.metadata.tmdbEnabled && s.metadata.tmdbKey && tmdb);
    if (!keyOn) return;
    const concurrency = 4;
    let cursor = 0;
    async function worker() {
      for (;;) {
        const i = cursor++;
        if (i >= items.length) return;
        const item = items[i];
        try {
          const res = await tmdb.match({
            mediaType: item.mediaType,
            title: item.title,
            year: item.year,
            season: item.season,
            episode: item.episode,
          });
          if (res && res.matched && res.metadata) {
            applyMetadata(item, res.metadata);
            item.tmdbMatched = true;
            if (res.ambiguous) {
              item.tmdbAmbiguous = true;
              item.confidence = 'medium';
            }
          } else if (res && res.ambiguous) {
            item.tmdbAmbiguous = true;
            item.confidence = 'medium';
          }
        } catch (err) {
          warnings.push(`TMDB 匹配失败（${item.sourceName}）：${err.message}`);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  }

  function classify(item, s, strat) {
    if (!s.categoryEnabled) return '';
    try {
      const res = resolveCategory({
        strategy: strat,
        mediaType: item.mediaType,
        metadata: item.metadata || null,
        categoryEnabled: true,
      });
      return res && res.category ? str(res.category) : '';
    } catch (err) {
      if (logger && logger.warn) logger.warn(`[115drive] organize: 分类失败 ${item.sourceName}：${err.message}`);
      return '';
    }
  }

  function renderTarget(item, s, typeDir) {
    const tpl = item.mediaType === 'tv' ? s.tvTemplate : s.movieTemplate;
    const ctx = buildTemplateContext(item);
    const rendered = renderTemplate(tpl, ctx);
    let segments = [];
    let fileName = '';
    if (rendered && typeof rendered === 'object') {
      if (Array.isArray(rendered.segments)) segments = rendered.segments.map(str).filter(Boolean);
      else if (Array.isArray(rendered.path)) segments = rendered.path.map(str).filter(Boolean);
      fileName = str(rendered.fileName || rendered.file || rendered.name || '');
    } else if (typeof rendered === 'string') {
      segments = rendered.split('/').filter(Boolean);
      fileName = segments.pop() || '';
    }
    if (!fileName && segments.length) fileName = segments.pop() || '';
    // template 返回的 segments 是全部相对路径段（最后一段为文件名）；目录只取去掉文件名的部分。
    const dirSegments = (rendered && Array.isArray(rendered.dirSegments))
      ? rendered.dirSegments.map(str).filter(Boolean)
      : (fileName && segments.length && segments[segments.length - 1] === fileName ? segments.slice(0, -1) : segments);
    const root = targetRootOf(s);
    const dirs = [...root.segments, typeDir, item.category, ...dirSegments].filter(Boolean);
    return {
      targetDirPath: `/${dirs.join('/')}`,
      targetName: fileName,
      segments: dirs,
    };
  }

  function attachmentTargetName(video, att) {
    const vExt = extOf(video.targetName || video.sourceName);
    const vStem = stemOf(video.targetName || video.sourceName);
    const attExt = extOf(att.sourceName);
    const srcStem = stemOf(att.sourceName);
    const videoSrcStem = stemOf(video.sourceName).toLowerCase();
    if (attExt === '.nfo') return `${vStem}.nfo`;
    let suffix = '';
    if (srcStem.toLowerCase().startsWith(videoSrcStem)) suffix = srcStem.slice(stemOf(video.sourceName).length);
    if (!suffix) suffix = '';
    return `${vStem}${suffix}${attExt}`;
  }

  function buildAttachments(item, s) {
    const out = [];
    for (const att of item.attachments || []) {
      const targetName = attachmentTargetName(item, att);
      out.push({
        fileId: att.fileId,
        sourceName: att.sourceName,
        sourcePid: att.sourcePid || item.sourcePid,
        fileExt: att.fileExt,
        targetName,
        action: item.action || defaultAction(s),
        overwrite: false,
        status: 'ready',
        error: null,
      });
    }
    return out;
  }

  function applyOverrideToItem(item, patch) {
    const p = patch && typeof patch === 'object' ? patch : {};
    if (p.mediaType === 'movie' || p.mediaType === 'tv') {
      item.mediaType = p.mediaType;
      item.overridden = true;
    }
    const fields = ['title', 'originalTitle', 'year', 'season', 'episode', 'episodeEnd', 'episodeTitle', 'part', 'edition', 'variant', 'videoFormat', 'resourceType', 'effect', 'videoCodec', 'audioCodec', 'releaseGroup', 'tmdbId', 'imdbId'];
    for (const key of fields) {
      if (p[key] === undefined) continue;
      if (['year', 'season', 'episode', 'episodeEnd'].includes(key)) {
        const n = p[key] === null || p[key] === '' ? null : Number(p[key]);
        item[key] = Number.isFinite(n) ? n : null;
      } else {
        item[key] = str(p[key]);
      }
      item.overridden = true;
    }
    if (p.excluded !== undefined) {
      item.excluded = Boolean(p.excluded);
      item.overridden = true;
    }
    if (p.extra !== undefined) {
      item.extra = Boolean(p.extra);
      item.overridden = true;
    }
    if (p.category !== undefined) {
      item.category = str(p.category);
      item.categoryOverridden = true;
      item.overridden = true;
    }
  }

  function parseEpisodeRange(value) {
    const text = str(value).trim();
    if (!text) return [];
    const out = [];
    for (const part of text.split(',')) {
      const chunk = part.trim();
      if (!chunk) continue;
      const m = /^(\d+)\s*-\s*(\d+)$/.exec(chunk);
      if (m) {
        const a = Number(m[1]);
        const b = Number(m[2]);
        if (!Number.isFinite(a) || !Number.isFinite(b) || a < 1 || b < a) return null;
        for (let n = a; n <= b; n += 1) {
          out.push(n);
          if (out.length > 10000) return null;
        }
      } else if (/^\d+$/.test(chunk)) {
        const n = Number(chunk);
        if (n < 1) return null;
        out.push(n);
      } else {
        return null;
      }
    }
    return out;
  }

  function recomputeAutoFields(item, s, strat) {
    if (item.restoreAuto) {
      const auto = item.auto || {};
      for (const key of ['mediaType', 'title', 'originalTitle', 'year', 'season', 'episode', 'episodeEnd', 'episodeTitle', 'part', 'edition', 'variant', 'videoFormat', 'resourceType', 'effect', 'videoCodec', 'audioCodec', 'releaseGroup', 'tmdbId', 'imdbId', 'confidence', 'category', 'targetDirPath', 'targetName']) {
        if (auto[key] !== undefined) item[key] = auto[key];
      }
      item.attachments = (auto.attachments || item.attachments || []).map((a) => ({ ...a }));
      item.targetOverridden = false;
      item.categoryOverridden = false;
      item.overridden = false;
      item.excluded = false;
      if (auto.metadata) item.metadata = auto.metadata;
    }
    if (!item.targetOverridden) {
      const typeDir = TYPE_DIRS[item.mediaType] || '电影';
      const target = renderTarget(item, s, typeDir);
      item.targetDirPath = target.targetDirPath;
      item.targetName = target.targetName;
    }
    if (!item.categoryOverridden) {
      item.category = classify(item, s, strat);
      if (!item.targetOverridden) {
        const typeDir = TYPE_DIRS[item.mediaType] || '电影';
        const target = renderTarget(item, s, typeDir);
        item.targetDirPath = target.targetDirPath;
        item.targetName = target.targetName;
      }
    }
    if (!item.action) item.action = defaultAction(s);
    item.attachments = buildAttachments(item, s);
  }

  // ---------------------------------------------------------------- conflicts
  async function rootAndDirCache({ refresh = false, targetRoot = null } = {}) {
    const root = targetRoot || targetRootOf(settings());
    const dirs = new Map();
    async function getChildren(cid) {
      const key = String(cid);
      if (dirs.has(key)) return dirs.get(key);
      let items;
      try {
        items = await listAllSafe(key, refresh);
      } catch (err) {
        throw err;
      }
      const map = new Map();
      for (const node of items || []) {
        if (node && node.name) map.set(str(node.name), node);
      }
      dirs.set(key, map);
      return map;
    }
    const rootMap = await getChildren(root.cid);
    const rootFiles = [];
    for (const top of RESERVED_TOP) {
      const n = rootMap.get(top);
      if (n && !n.isDir) rootFiles.push(top);
    }
    return { getChildren, rootFiles, targetRoot: root };
  }

  async function resolveTargetDir(segments, cache) {
    let cid = cache.targetRoot ? cache.targetRoot.cid : '0';
    let names = await cache.getChildren(cid);
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const node = names.get(seg);
      if (!node) return { exists: false, cid: null, existingNames: new Set() };
      if (!node.isDir) return { exists: false, cid: null, existingNames: new Set(), isFile: true, at: seg };
      cid = str(node.id);
      names = await cache.getChildren(cid);
    }
    return { exists: true, cid, existingNames: new Set(names.keys()) };
  }

  function resetConflictState(item, s) {
    item.conflict = null;
    item.overwrite = false;
    item._needsConfirm = Boolean(item._needsConfirm);
    if (!item.attachments) item.attachments = [];
    for (const a of item.attachments) {
      a.overwrite = false;
    }
  }

  function applyItemState(item, s) {
    if (item.status === 'excluded' || item.status === 'skipped') return;
    if (item.excluded) {
      item.status = 'excluded';
      item.selected = false;
      return;
    }
    if (item.conflict) {
      item.status = 'conflict';
      item.selected = false;
      return;
    }
    if (item.overwrite) {
      item.status = 'ready';
      item.selected = false;
      return;
    }
    if (item._needsConfirm || item.confidence !== 'high' || item.tmdbAmbiguous || item.extra) {
      item.status = 'needs-confirm';
      item.selected = false;
      return;
    }
    item.status = 'ready';
    item.selected = true;
  }

  async function checkConflicts(plan, { refresh = false } = {}) {
    const s = settings();
    const targetRoot = targetRootOf(s);
    const cache = await rootAndDirCache({ refresh, targetRoot });
    if (cache.rootFiles.length) {
      plan.error = {
        code: 'target_root_file',
        message: `整理目标「${targetRoot.path}」下存在同名文件「${cache.rootFiles[0]}」，无法创建影视目录`,
      };
      plan.state = 'failed';
      return plan;
    }
    const byDir = new Map();
    for (const item of plan.items) {
      if (item.status === 'excluded') continue;
      resetConflictState(item, s);
      const segs = splitPath(item.targetDirPath);
      const rel = segs ? targetRelativeSegments(segs, targetRoot) : null;
      if (!segs || !rel || rel.length < 2 || !RESERVED_TOP.includes(rel[0])) {
        item.conflict = {
          type: 'invalid-path',
          path: item.targetDirPath,
          detail: `目标目录必须位于整理目标「${targetRoot.path}」下的 /电影 或 /电视剧`,
        };
        continue;
      }
      if (!item.targetName || /[\\/:*?"<>|]/.test(item.targetName)) {
        item.conflict = { type: 'invalid-path', path: item.targetName, detail: '目标文件名非法' };
        continue;
      }
      let resolved;
      try {
        resolved = await resolveTargetDir(rel, cache);
      } catch (err) {
        item.conflict = { type: 'check-failed', detail: err.message };
        continue;
      }
      if (resolved.isFile) {
        item.conflict = { type: 'target-is-file', path: `/${segs.join('/')}`, detail: `路径「${resolved.at}」是文件` };
        continue;
      }
      item.targetDirCid = resolved.exists ? resolved.cid : '';
      const key = item.targetDirPath;
      if (!byDir.has(key)) byDir.set(key, []);
      byDir.get(key).push(item);
      if (resolved.exists && resolved.existingNames.has(item.targetName)) {
        if (s.overwrite) {
          item.overwrite = true;
          item._oldTargetId = null;
        } else {
          item.conflict = { type: 'target-exists', path: `/${[...segs, item.targetName].join('/')}`, detail: '目标目录已有同名文件' };
        }
      }
      if (!item.conflict && resolved.exists && item.sourceName !== item.targetName && resolved.existingNames.has(item.sourceName)) {
        item.conflict = {
          type: 'source-name-exists',
          path: `/${[...segs, item.sourceName].join('/')}`,
          detail: '目标目录已有与源文件同名的文件，无法安全移动/复制',
        };
      }
      if (!item.conflict && resolved.exists) {
        for (const att of item.attachments) {
          if (resolved.existingNames.has(att.targetName)) {
            if (s.overwrite) att.overwrite = true;
            else {
              item.conflict = {
                type: 'target-exists',
                path: `/${[...segs, att.targetName].join('/')}`,
                detail: `附件「${att.targetName}」在目标目录已存在`,
              };
              break;
            }
          }
        }
      }
      if (!item.conflict && resolved.exists) {
        const srcName = item.sourceName;
        if (srcName !== item.targetName && resolved.existingNames.has(srcName)) {
          item.conflict = { type: 'source-name-exists', path: `/${[...segs, srcName].join('/')}`, detail: '目标目录已有同名源文件' };
        }
      }
      if (!item.conflict) {
        const sameSourceDir = String(item.sourcePid) === String(item.targetDirCid) && item.targetDirCid;
        if (sameSourceDir && item.sourceName === item.targetName) {
          item.conflict = { type: 'same-file', path: item.targetDirPath, detail: '目标就是源文件' };
        }
      }
    }
    // 同目标目录内：源名重复、源名与其它项目标名相同、目标名重复（批量保留源名阶段会撞名）
    for (const [dirPath, items] of byDir) {
      const targetCount = new Map();
      for (const it of items) targetCount.set(it.targetName, (targetCount.get(it.targetName) || 0) + 1);
      for (const it of items) {
        if (it.conflict) continue;
        if ((targetCount.get(it.targetName) || 0) > 1) {
          it.conflict = { type: 'target-exists', path: `${dirPath}/${it.targetName}`, detail: '多个待整理文件将写入同一目标文件名' };
          continue;
        }
        for (const other of items) {
          if (other === it) continue;
          if (other.targetName === it.sourceName || other.sourceName === it.sourceName) {
            it.conflict = {
              type: 'source-name-exists',
              path: `${dirPath}/${it.sourceName}`,
              detail: '与其他待整理文件的源文件名相同，批量移动/复制会撞名',
            };
            break;
          }
        }
      }
    }
    for (const item of plan.items) {
      if (item.status === 'excluded') continue;
      applyItemState(item, s);
    }
    return plan;
  }

  // ---------------------------------------------------------------- build plan
  async function buildPlan({
    jobId,
    accountUid = '',
    auto = false,
    signature = '',
    strategyHash = '',
    candidates = [],
    settings: settingsOverride,
    refreshSources = false,
    onProgress,
    isCancelled,
  } = {}) {
    const s = settingsOverride ? settingsOverride : settings();
    const strat = strategy();
    const warnings = [];
    const items = [];
    let seq = 0;
    for (const cand of candidates) {
      if (isCancelled && isCancelled()) {
        const err = new Error('已取消');
        err.code = 'cancelled';
        throw err;
      }
      let rec;
      try {
        rec = recognize({ name: cand.sourceName, relDirParts: cand.relDirParts || [] });
      } catch (err) {
        rec = { mediaType: 'unknown', title: '', year: null, confidence: 'low', reasons: [err.message] };
      }
      if (s.mediaTypes !== 'all' && rec.mediaType !== s.mediaTypes) continue;
      if (!['movie', 'tv'].includes(rec.mediaType)) continue;
      seq += 1;
      const item = {
        id: `it_${String(seq).padStart(4, '0')}`,
        fileId: cand.fileId,
        sourceCid: cand.sourceCid,
        sourcePid: cand.sourcePid,
        sourceName: cand.sourceName,
        sourceRelPath: cand.sourceRelPath,
        size: cand.size,
        fileExt: cand.fileExt,
        mediaType: rec.mediaType,
        title: rec.title || stemOf(cand.sourceName),
        originalTitle: rec.originalTitle || '',
        year: rec.year || null,
        season: rec.season || null,
        episode: rec.episodeStart != null ? rec.episodeStart : (rec.episode || null),
        episodeEnd: rec.episodeEnd != null ? rec.episodeEnd : null,
        episodeTitle: rec.episodeTitle || '',
        part: rec.part || '',
        edition: rec.edition || '',
        variant: rec.variant || '',
        videoFormat: rec.videoFormat || '',
        resourceType: rec.resourceType || '',
        effect: rec.effect || '',
        videoCodec: rec.videoCodec || '',
        audioCodec: rec.audioCodec || '',
        releaseGroup: rec.releaseGroup || '',
        confidence: rec.confidence || 'low',
        tmdbId: '',
        imdbId: '',
        metadata: null,
        category: '',
        categoryOverridden: false,
        targetDirPath: '',
        targetDirCid: '',
        targetName: '',
        targetOverridden: false,
        action: defaultAction(s),
        overwrite: false,
        conflict: null,
        status: 'needs-confirm',
        selected: false,
        overridden: false,
        extra: false,
        groupKey: '',
        attachments: (cand.attachments || []).map((a) => ({
          fileId: a.fileId,
          sourcePid: a.sourcePid,
          sourceName: a.sourceName,
          fileExt: a.fileExt,
          targetName: a.sourceName,
          action: defaultAction(s),
          overwrite: false,
          status: 'ready',
          error: null,
        })),
        error: null,
        result: { moved: 0, failed: 0, at: 0, note: '' },
        _needsConfirm: false,
        _auto: null,
      };
      if (['low', 'medium'].includes(item.confidence)) item._needsConfirm = true;
      if (rec.episodeEnd != null && rec.episodeEnd !== rec.episodeStart) item._needsConfirm = true;
      if (rec.variant && /extra|ova|special|花絮|预告/i.test(rec.variant)) item._needsConfirm = true;
      if (/sample|trailer/i.test(item.variant)) item._needsConfirm = true;
      items.push(item);
      if (onProgress && items.length % 10 === 0) onProgress({ phase: 'recognize', done: items.length, total: candidates.length });
    }

    await enrichWithTmdb(items, s, warnings);
    for (const item of items) {
      if (item.mediaType !== 'tv') {
        item.season = null;
        item.episode = null;
        item.episodeEnd = null;
      }
      if (item.mediaType === 'tv' && !item.season) item.season = 1;
      item.category = classify(item, s, strat);
      const typeDir = TYPE_DIRS[item.mediaType] || '电影';
      const target = renderTarget(item, s, typeDir);
      item.targetDirPath = target.targetDirPath;
      item.targetName = target.targetName;
      item.attachments = buildAttachments(item, s);
      item.groupKey = item.mediaType === 'tv'
        ? `tv|${item.tmdbId || item.title}|${item.year || ''}|${item.season || ''}`
        : `movie|${item.tmdbId || item.title}|${item.year || ''}|${item.title}`;
      item.auto = {
        mediaType: item.mediaType,
        title: item.title,
        originalTitle: item.originalTitle,
        year: item.year,
        season: item.season,
        episode: item.episode,
        episodeEnd: item.episodeEnd,
        episodeTitle: item.episodeTitle,
        part: item.part,
        edition: item.edition,
        variant: item.variant,
        videoFormat: item.videoFormat,
        resourceType: item.resourceType,
        effect: item.effect,
        videoCodec: item.videoCodec,
        audioCodec: item.audioCodec,
        releaseGroup: item.releaseGroup,
        tmdbId: item.tmdbId,
        imdbId: item.imdbId,
        confidence: item.confidence,
        category: item.category,
        targetDirPath: item.targetDirPath,
        targetName: item.targetName,
        metadata: item.metadata,
        attachments: item.attachments.map((a) => ({ ...a })),
      };
    }

    const planTargetRoot = targetRootOf(s);
    const plan = {
      jobId,
      createdAt: now(),
      updatedAt: now(),
      version: 1,
      auto: Boolean(auto),
      signature,
      strategyHash,
      accountUid: str(accountUid),
      state: 'preview',
      phase: 'scan',
      pauseReason: '',
      lastThrottleError: null,
      stale: false,
      staleReason: '',
      items,
      batches: [],
      counts: countByState(items),
      estimated: { batches: 0, requests: 0, seconds: 0 },
      linkage: { index: 'skipped', strm: 'skipped', mediaProxy: 'skipped', details: [] },
      error: null,
      cancelRequested: false,
      pauseRequested: false,
      warnings,
      targetRoot: { cid: planTargetRoot.cid, name: planTargetRoot.name, path: planTargetRoot.path },
    };

    if (items.length > Number(s.maxItems || 2000)) {
      // 允许预览截断？主方案：拒绝生成执行计划；保留已识别项供查看，状态 failed 且不可执行。
      plan.state = 'failed';
      plan.error = {
        code: 'too_many_items',
        message: `扫描到 ${items.length} 个视频，超过上限 ${s.maxItems}；请缩小来源或调高 maxItems 后重新扫描`,
      };
      plan.counts = countByState(items);
      return plan;
    }

    await checkConflicts(plan, { refresh: false });
    if (plan.error) return plan;
    plan.counts = countByState(items);
    const est = estimate(plan, s);
    plan.estimated = est;
    return plan;
  }

  function buildOps(items, s) {
    const ops = [];
    let opSeq = 0;
    for (const item of items) {
      const action = item.action || defaultAction(s);
      const make = (kind, fileId, sourcePid, sourceName, targetName, overwrite) => {
        opSeq += 1;
        return {
          opId: `o_${String(opSeq).padStart(4, '0')}`,
          itemId: item.id,
          kind,
          fileId: str(fileId),
          sourcePid: str(sourcePid),
          sourceName: str(sourceName),
          targetName: str(targetName),
          action,
          overwrite: Boolean(overwrite),
          needsRename: str(sourceName) !== str(targetName),
          status: 'pending',
          error: null,
          targetFileId: '',
        };
      };
      ops.push(make('video', item.fileId, item.sourcePid, item.sourceName, item.targetName, item.overwrite));
      for (const att of item.attachments || []) {
        ops.push(make('attachment', att.fileId, att.sourcePid || item.sourcePid, att.sourceName, att.targetName, att.overwrite));
      }
    }
    return ops;
  }

  function buildBatches(plan, { items = null } = {}) {
    const s = settings();
    const chosen = (items || plan.items || []).filter((it) => it && !it.conflict && ['ready', 'needs-confirm', 'pending'].includes(it.status));
    const batches = [];
    let bSeq = 0;
    const used = new Set();
    const makeBatch = (item, action) => {
      bSeq += 1;
      const ops = buildOps([item], s);
      return {
        id: `b_${String(bSeq).padStart(4, '0')}`,
        index: bSeq,
        action,
        targetDirPath: item.targetDirPath,
        targetDirCid: item.targetDirCid || '',
        ops,
        state: 'pending',
        attempts: 0,
        startedAt: 0,
        finishedAt: 0,
      };
    };
    // 覆盖项一律单文件批
    const normal = [];
    for (const item of chosen) {
      if (used.has(item.id)) continue;
      used.add(item.id);
      const action = item.action || defaultAction(s);
      if (item.overwrite || (item.attachments || []).some((a) => a.overwrite)) {
        batches.push(makeBatch(item, action));
      } else {
        normal.push({ item, action });
      }
    }
    normal.sort((a, b) => {
      const ka = `${a.action}|${a.item.targetDirPath}`;
      const kb = `${b.action}|${b.item.targetDirPath}`;
      if (ka !== kb) return ka < kb ? -1 : 1;
      return a.item.id < b.item.id ? -1 : 1;
    });
    const groups = new Map();
    for (const entry of normal) {
      const key = `${entry.action}|${entry.item.targetDirPath}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    }
    for (const entries of groups.values()) {
      let current = null;
      let names = null;
      for (const entry of entries) {
        const ops = buildOps([entry.item], s);
        const itemNames = ops.map((o) => o.sourceName);
        const conflicts = (set) => itemNames.some((n) => set.has(n));
        const needNew = !current
          || current.ops.length + ops.length > BATCH_SIZE
          || conflicts(names)
          || ops.some((o) => names.has(o.targetName) && o.sourceName !== o.targetName);
        if (needNew) {
          bSeq += 1;
          current = {
            id: `b_${String(bSeq).padStart(4, '0')}`,
            index: batches.length + 1,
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
        for (const op of ops) {
          current.ops.push(op);
          names.add(op.sourceName);
          names.add(op.targetName);
        }
      }
    }
    batches.forEach((b, idx) => { b.index = idx + 1; });
    // 保证同一目标目录中跨批的源名/目标名仍不冲突；冲突项标记并剔除
    const perDir = new Map();
    for (const b of batches) {
      if (!perDir.has(b.targetDirPath)) perDir.set(b.targetDirPath, { source: new Set(), target: new Set() });
      const state = perDir.get(b.targetDirPath);
      for (const op of b.ops) {
        if (state.source.has(op.sourceName)) {
          op.error = '批量源文件名冲突，已跳过该项';
          op.status = 'skipped';
        } else if (state.target.has(op.sourceName) && op.sourceName !== op.targetName) {
          op.error = '源文件名与已执行的目标文件名冲突，已跳过该项';
          op.status = 'skipped';
        }
      }
      for (const op of b.ops) {
        if (op.status === 'skipped') continue;
        state.source.add(op.sourceName);
        state.target.add(op.targetName);
      }
    }
    return batches;
  }

  function estimate(plan, s) {
    const batches = buildBatches(plan, { items: plan.items.filter(isExecutableItem) });
    let requests = 0;
    for (const b of batches) {
      const dirs = splitPath(b.targetDirPath) || [];
      requests += Math.max(0, dirs.length - 1) + 1 + b.ops.filter((o) => o.needsRename).length + 2;
    }
    const lim = (s && s.limits) || {};
    const concurrency = 2;
    const minInterval = 400;
    const seconds = Math.ceil((requests * Math.max(minInterval, 50)) / 1000 / Math.max(1, concurrency));
    return { batches: batches.length, requests, seconds };
  }

  async function applyOverride(plan, { itemIds = [], patch = {}, restoreAuto = false, settings: settingsOverride } = {}) {
    const s = settingsOverride || settings();
    const strat = strategy();
    const idSet = new Set((itemIds || []).map(String));
    const targets = plan.items.filter((it) => idSet.has(String(it.id)));
    if (!targets.length) {
      const err = new Error('未找到要修改的条目');
      err.code = 'not_found';
      throw err;
    }
    for (const item of targets) {
      if (restoreAuto) {
        item.restoreAuto = true;
        recomputeAutoFields(item, s, strat);
        item.restoreAuto = false;
        continue;
      }
      applyOverrideToItem(item, patch);
    }
    // 批量集数：按 itemIds 顺序分配
    if (!restoreAuto && patch.episodeRange !== undefined) {
      const eps = parseEpisodeRange(patch.episodeRange);
      if (!eps) {
        const err = new Error('集数范围格式无效，示例：1-12、1,3、1-12,15');
        err.code = 'bad_request';
        throw err;
      }
      const offset = Number.isFinite(Number(patch.episodeOffset)) ? Number(patch.episodeOffset) : 0;
      let idx = 0;
      for (const id of itemIds.map(String)) {
        const item = plan.items.find((it) => String(it.id) === id);
        if (!item) continue;
        if (item.mediaType !== 'tv') continue;
        if (idx >= eps.length) break;
        item.episode = eps[idx] + offset;
        item.overridden = true;
        idx += 1;
      }
    }
    // TMDB 选择
    if (!restoreAuto && patch.tmdb && typeof patch.tmdb === 'object') {
      if (!tmdb) {
        const err = new Error('TMDB 未配置');
        err.code = 'tmdb_not_configured';
        throw err;
      }
      let detail;
      try {
        detail = await tmdb.details({
          mediaType: patch.tmdb.type || patch.tmdb.mediaType,
          id: patch.tmdb.id,
          season: patch.tmdb.season,
        });
      } catch (err) {
        const e = new Error(`TMDB 详情获取失败：${err.message}`);
        e.code = 'tmdb_unavailable';
        throw e;
      }
      for (const item of targets) {
        applyMetadata(item, { ...detail, mediaType: patch.tmdb.type || patch.tmdb.mediaType || detail.mediaType });
        item.tmdbId = str(patch.tmdb.id);
        item.tmdbAmbiguous = false;
        item.tmdbMatched = true;
        item.overridden = true;
      }
    } else if (!restoreAuto && patch.tmdb === null) {
      for (const item of targets) {
        item.metadata = null;
        item.tmdbId = '';
        item.tmdbMatched = false;
        item.tmdbAmbiguous = false;
        item.overridden = true;
      }
    }
    for (const item of targets) {
      if (restoreAuto) continue;
      if (patch.targetDirPath !== undefined) {
        const segs = splitPath(patch.targetDirPath);
        const tr = targetRootOf(s);
        const rel = segs ? targetRelativeSegments(segs, tr) : null;
        if (!segs || !rel || rel.length < 2 || !RESERVED_TOP.includes(rel[0])) {
          const err = new Error(`目标路径必须位于整理目标「${tr.path}」下的 /电影 或 /电视剧`);
          err.code = 'bad_request';
          throw err;
        }
        const full = tr.segments.length && isUnder(segs, tr.segments) ? segs : [...tr.segments, ...segs];
        item.targetDirPath = `/${full.join('/')}`;
        item.targetOverridden = true;
        item.overridden = true;
      }
      if (patch.targetName !== undefined) {
        let name = str(patch.targetName).trim();
        if (!name || /[\\/:*?"<>|]/.test(name)) {
          const err = new Error('目标文件名非法');
          err.code = 'bad_request';
          throw err;
        }
        if (!path.extname(name) && item.fileExt) name += item.fileExt;
        item.targetName = name;
        item.targetOverridden = true;
        item.overridden = true;
      }
      // 未手工覆盖目标时，重新按字段/分类/模板计算
      if (!item.targetOverridden) {
        const typeDir = TYPE_DIRS[item.mediaType] || '电影';
        if (!item.categoryOverridden) item.category = classify(item, s, strat);
        const target = renderTarget(item, s, typeDir);
        item.targetDirPath = target.targetDirPath;
        item.targetName = target.targetName;
      } else if (!item.categoryOverridden) {
        item.category = classify(item, s, strat);
      }
      item.attachments = buildAttachments(item, s);
      for (const att of item.attachments) {
        att.status = 'pending';
        att.error = null;
      }
      if (item.excluded) {
        item.status = 'excluded';
        item.selected = false;
      } else {
        item._needsConfirm = false;
        item.confidence = 'high';
        item.status = 'ready';
      }
    }
    plan.updatedAt = now();
    plan.version = (plan.version || 1) + 1;
    await checkConflicts(plan, { refresh: false });
    plan.counts = countByState(plan.items);
    plan.estimated = estimate(plan, s);
    return plan;
  }

  return {
    BATCH_SIZE,
    validateTargetRoot,
    validateSourceFolders,
    collectCandidates,
    buildPlan,
    buildOps,
    buildBatches,
    estimate,
    checkConflicts,
    applyOverride,
    parseEpisodeRange,
    countByState,
  };
}

module.exports = { createPlanner, BATCH_SIZE, ROOT_NAMES, TYPE_DIRS, RESERVED_TOP, isExecutableItem, countByState, splitPath };
