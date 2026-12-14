'use strict';

const crypto = require('crypto');

const DEFAULT_MOVIE_TEMPLATE =
  '{{title}}{% if year %} ({{year}}){% endif %}/{{title}}{% if year %} ({{year}}){% endif %}{% if part %}-{{part}}{% endif %}{% if videoFormat %} - {{videoFormat}}{% endif %}{{fileExt}}';
const DEFAULT_TV_TEMPLATE =
  '{{title}}{% if year %} ({{year}}){% endif %}/Season {{season}}/{{title}} - {{season_episode}}{% if part %}-{{part}}{% endif %}{% if episode %} - 第 {{episode}} 集{% endif %}{{fileExt}}';

const DEFAULT_EXTENSIONS = [
  '.mkv', '.mp4', '.ts', '.m2ts', '.avi', '.mov', '.wmv', '.flv', '.rmvb', '.webm', '.mpg', '.mpeg', '.m4v',
];

const DEFAULT_METADATA = {
  tmdbEnabled: true,
  tmdbKey: '',
  tmdbBase: 'https://api.themoviedb.org/3',
  tmdbProxy: '',
  language: 'zh-CN',
};

const DEFAULT_TARGET_ROOT = { cid: '0', name: '网盘根目录', path: '/' };

function defaultOrganizeSettings() {
  return {
    targetRoot: { ...DEFAULT_TARGET_ROOT },
    sourceFolders: [],
    mode: 'move',
    mediaTypes: 'all',
    categoryEnabled: true,
    movieTemplate: DEFAULT_MOVIE_TEMPLATE,
    tvTemplate: DEFAULT_TV_TEMPLATE,
    overwrite: false,
    extensions: [...DEFAULT_EXTENSIONS],
    excludeWords: ['sample', 'trailer'],
    minSizeMB: 50,
    maxDepth: 10,
    maxItems: 2000,
    metadata: { ...DEFAULT_METADATA },
    auto: {
      enabled: false,
      mode: 'preview',
      schedule: { mode: 'daily', time: '03:00', hours: 24, enabled: false },
    },
  };
}

function cleanString(value, fallback = '') {
  return String(value == null ? fallback : value).trim();
}

function normalizeExtensions(list) {
  const arr = Array.isArray(list) ? list : String(list || '').split(/[,，\s]+/);
  const out = [];
  for (const raw of arr) {
    if (typeof raw !== 'string') continue;
    let ext = cleanString(raw).toLowerCase();
    if (!ext) continue;
    if (!ext.startsWith('.')) ext = `.${ext}`;
    if (!/^\.[a-z0-9]{1,10}$/.test(ext)) continue;
    if (!out.includes(ext)) out.push(ext);
  }
  return out.length ? out : [...DEFAULT_EXTENSIONS];
}

function normalizeWords(list) {
  const arr = Array.isArray(list) ? list : String(list || '').split(/[,，\n]+/);
  const out = [];
  for (const raw of arr) {
    const w = cleanString(raw).toLowerCase();
    if (w && !out.includes(w)) out.push(w);
  }
  return out.slice(0, 100);
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function normalizeAuto(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const scheduleRaw = input.schedule && typeof input.schedule === 'object' ? input.schedule : {};
  const schedule = {
    mode: scheduleRaw.mode === 'interval' ? 'interval' : 'daily',
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(scheduleRaw.time || '')) ? String(scheduleRaw.time) : '03:00',
    hours: clampNumber(scheduleRaw.hours, 1, 168, 24),
    enabled: false,
  };
  const enabled = Boolean(input.enabled);
  schedule.enabled = enabled;
  return {
    enabled,
    mode: input.mode === 'execute-high-confidence' ? 'execute-high-confidence' : 'preview',
    schedule,
  };
}

function normalizeSourceFolders(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    if (!raw) continue;
    const cid = cleanString(raw.cid || raw.id);
    if (!cid || !/^[A-Za-z0-9_-]{1,64}$/.test(cid)) continue;
    if (seen.has(cid)) continue;
    seen.add(cid);
    out.push({
      cid,
      name: cleanString(raw.name || cid),
      path: cleanString(raw.path || `/${cleanString(raw.name || cid)}`),
    });
  }
  return out;
}

function normalizeTargetRoot(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const cid = cleanString(input.cid || input.id);
  if (!cid || cid === '0' || !/^[A-Za-z0-9_-]{1,64}$/.test(cid)) return { ...DEFAULT_TARGET_ROOT };
  let segs = cleanString(input.path)
    .split('/')
    .map((x) => x.trim())
    .filter((x) => x && x !== '.');
  if (segs.some((x) => x === '..' || /[\\:*?"<>|\u0000-\u001f]/.test(x))) segs = [];
  const name = cleanString(input.name) || (segs.length ? segs[segs.length - 1] : cid);
  if (!segs.length) segs = name ? [name] : [];
  return {
    cid,
    name,
    path: segs.length ? `/${segs.join('/')}` : `/${name}`,
  };
}

function normalizeOrganizeSettings(raw) {
  const base = defaultOrganizeSettings();
  const input = raw && typeof raw === 'object' ? raw : {};
  const metaIn = input.metadata && typeof input.metadata === 'object' ? input.metadata : {};
  const metadata = {
    tmdbEnabled: metaIn.tmdbEnabled == null ? base.metadata.tmdbEnabled : Boolean(metaIn.tmdbEnabled),
    tmdbKey: cleanString(metaIn.tmdbKey),
    tmdbBase: cleanString(metaIn.tmdbBase) || base.metadata.tmdbBase,
    tmdbProxy: cleanString(metaIn.tmdbProxy),
    language: cleanString(metaIn.language) || base.metadata.language,
  };
  return {
    targetRoot: normalizeTargetRoot(input.targetRoot),
    sourceFolders: normalizeSourceFolders(input.sourceFolders),
    mode: input.mode === 'copy' ? 'copy' : 'move',
    mediaTypes: ['all', 'movie', 'tv'].includes(input.mediaTypes) ? input.mediaTypes : 'all',
    categoryEnabled: input.categoryEnabled == null ? true : Boolean(input.categoryEnabled),
    movieTemplate: cleanString(input.movieTemplate) || base.movieTemplate,
    tvTemplate: cleanString(input.tvTemplate) || base.tvTemplate,
    overwrite: Boolean(input.overwrite),
    extensions: normalizeExtensions(input.extensions == null ? base.extensions : input.extensions),
    excludeWords: normalizeWords(input.excludeWords == null ? base.excludeWords : input.excludeWords),
    minSizeMB: clampNumber(input.minSizeMB, 0, 100000, base.minSizeMB),
    maxDepth: clampNumber(input.maxDepth, 1, 30, base.maxDepth),
    maxItems: clampNumber(input.maxItems, 1, 10000, base.maxItems),
    metadata,
    auto: normalizeAuto(input.auto),
  };
}

function maskSecret(value) {
  return value ? '••••••••' : '';
}

function maskProxy(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    const auth = url.username || url.password ? `${url.username ? '***' : ''}${url.password ? ':****' : ''}@` : '';
    return `${url.protocol}//${auth}${url.host}`;
  } catch {
    return '••••••••';
  }
}

function publicOrganizeSettings(settings) {
  const s = normalizeOrganizeSettings(settings);
  return {
    targetRoot: s.targetRoot,
    sourceFolders: s.sourceFolders,
    mode: s.mode,
    mediaTypes: s.mediaTypes,
    categoryEnabled: s.categoryEnabled,
    movieTemplate: s.movieTemplate,
    tvTemplate: s.tvTemplate,
    overwrite: s.overwrite,
    extensions: s.extensions,
    excludeWords: s.excludeWords,
    minSizeMB: s.minSizeMB,
    maxDepth: s.maxDepth,
    maxItems: s.maxItems,
    metadata: {
      tmdbEnabled: s.metadata.tmdbEnabled,
      tmdbKeyConfigured: Boolean(s.metadata.tmdbKey),
      tmdbKeyMasked: maskSecret(s.metadata.tmdbKey),
      tmdbBase: s.metadata.tmdbBase,
      tmdbProxyConfigured: Boolean(s.metadata.tmdbProxy),
      // 2.4.1：TMDB 代理按用户要求以明文返回给已登录的设置页，便于查看/修改/测试。
      tmdbProxy: s.metadata.tmdbProxy,
      language: s.metadata.language,
    },
    auto: s.auto,
  };
}

/**
 * 计划有效性摘要：包含来源、整理方式、媒体类型、分类开关、模板、过滤与 TMDB 启用/地址/语言/Key 摘要。
 * overwrite、auto 不影响识别与目标路径，不纳入摘要。
 */
function settingsSignature(settings) {
  const s = normalizeOrganizeSettings(settings);
  const keyDigest = s.metadata.tmdbKey
    ? crypto.createHash('sha256').update(s.metadata.tmdbKey).digest('hex').slice(0, 16)
    : '';
  const payload = {
    targetRoot: { cid: s.targetRoot.cid, path: s.targetRoot.path },
    sourceFolders: s.sourceFolders.map((f) => ({ cid: f.cid, path: f.path })),
    mode: s.mode,
    mediaTypes: s.mediaTypes,
    categoryEnabled: s.categoryEnabled,
    movieTemplate: s.movieTemplate,
    tvTemplate: s.tvTemplate,
    extensions: s.extensions,
    excludeWords: s.excludeWords,
    minSizeMB: s.minSizeMB,
    maxDepth: s.maxDepth,
    maxItems: s.maxItems,
    tmdbEnabled: s.metadata.tmdbEnabled,
    tmdbBase: s.metadata.tmdbBase,
    tmdbProxyDigest: s.metadata.tmdbProxy
      ? crypto.createHash('sha256').update(s.metadata.tmdbProxy).digest('hex').slice(0, 16)
      : '',
    tmdbKeyDigest: keyDigest,
    language: s.metadata.language,
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function validateUrl(value, { allowEmpty = true } = {}) {
  const text = cleanString(value);
  if (!text) {
    return allowEmpty ? { ok: true, url: '' } : { ok: false, message: '地址不能为空' };
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, message: `地址无效：${text}` };
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    return { ok: false, message: '仅支持 http:// 或 https:// 地址' };
  }
  if (!url.hostname) return { ok: false, message: '地址缺少主机名' };
  return { ok: true, url: text.replace(/\/+$/, '') };
}

function validateMetadataUrls(metadata) {
  const m = metadata || {};
  const errors = [];
  const base = validateUrl(m.tmdbBase, { allowEmpty: false });
  if (!base.ok) errors.push({ field: 'tmdbBase', message: `TMDB 地址${base.message}` });
  if (m.tmdbProxy) {
    const proxy = validateUrl(m.tmdbProxy);
    if (!proxy.ok) errors.push({ field: 'tmdbProxy', message: `TMDB 代理${proxy.message}` });
    else {
      const u = new URL(proxy.url);
      if (u.pathname && u.pathname !== '/') {
        errors.push({ field: 'tmdbProxy', message: 'TMDB 代理只支持 http/https 主机和端口，不支持路径' });
      }
    }
  }
  return errors;
}

module.exports = {
  DEFAULT_MOVIE_TEMPLATE,
  DEFAULT_TV_TEMPLATE,
  DEFAULT_EXTENSIONS,
  DEFAULT_TARGET_ROOT,
  defaultOrganizeSettings,
  normalizeTargetRoot,
  normalizeOrganizeSettings,
  publicOrganizeSettings,
  settingsSignature,
  maskSecret,
  maskProxy,
  validateUrl,
  validateMetadataUrls,
};
