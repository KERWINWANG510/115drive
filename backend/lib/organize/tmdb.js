'use strict';

/**
 * 115 网盘助手 — 影视整理 TMDB 客户端（2.4.0）
 *
 * 设计要点（详见 docs/design/media-organize-dev-plan.md §5.4）：
 * - 零第三方依赖：只用 node:fs / node:path / node:net / node:tls / node:zlib 与内置 URL/Buffer。
 * - Key 只出现在请求 query（api_key）；不写日志、不进错误文本、不写缓存文件。
 * - 独立 RateLimiter（每次请求前按 getLimits() 的 concurrency/minIntervalMs/maxPerMinute/cooldownMs 重配），
 *   TMDB 冷却（429 Retry-After → penalize）只影响本 limiter，不触碰 115 的全局 limiter。
 * - 专用代理：http://[user:pass@]host:port 与 https://...；目标 http 走绝对 URI + Proxy-Authorization，
 *   目标 https 先 CONNECT 再 tls.connect({socket, servername})；不支持 SOCKS。
 * - 缓存 data/organize/tmdb-cache.json：搜索 7 天、空结果 2 小时、详情 7 天；最多 5000 条；原子写；不存 Key/代理。
 *
 * 导出：
 *   createTmdb({ getSettings, getLimits, logger, dataDir, now, request, timeoutMs, retryBackoffMs, maxRetries, sleep, tlsOptions })
 *     -> { configure, testConnection, search, match, details, clearCache, status }
 */

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const tls = require('node:tls');
const zlib = require('node:zlib');
const { RateLimiter } = require('../ratelimit');

const DEFAULT_TMDB_BASE = 'https://api.themoviedb.org/3';
const DEFAULT_LANGUAGE = 'zh-CN';
const DEFAULT_TMDB_TIMEOUT_MS = 15000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 5000;
const SEARCH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EMPTY_SEARCH_TTL_MS = 2 * 60 * 60 * 1000;
const DETAILS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RETRIES = 2;
const DEFAULT_RETRY_BACKOFF_MS = 200;
const DEFAULT_RETRY_AFTER_MS = 1000;
const MAX_RETRY_AFTER_MS = 60000;
const USER_AGENT = '115drive-organize/2.4.0';
const LIMIT_FIELDS = ['concurrency', 'minIntervalMs', 'maxPerMinute', 'cooldownMs'];
const RESPONSE_HEADER_LIMIT = 64 * 1024;
const PROXY_CONNECT_HEADER_LIMIT = 32 * 1024;
const PARSE_FAIL = Symbol('tmdb.parseFail');

// 匹配评分常量
const SCORE_TITLE_EXACT = 100;
const SCORE_ORIGINAL_EXACT = 95;
const SCORE_TITLE_CONTAINS = 70;
const SCORE_ORIGINAL_CONTAINS = 65;
const YEAR_SAME_BONUS = 30;
const YEAR_NEAR_BONUS = 5;
const YEAR_MISMATCH_PENALTY = 60;
const MIN_MATCH_SCORE = 60;
const AMBIGUITY_GAP = 15;

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function compactError(value, max = 180) {
  const text = String(value === undefined || value === null ? '' : value)
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
}

function firstString(...values) {
  for (const value of values) {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed !== '') return trimmed;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }
  return '';
}

function normalizeMediaType(value) {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (text === 'movie' || text === 'tv') return text;
  return null;
}

function toYear(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n)) return null;
  if (n < 1800 || n > 2100) return null;
  return n;
}

function yearFromDate(value) {
  const text = firstString(value);
  const matched = /^(\d{4})/.exec(text);
  if (!matched) return null;
  const year = Number(matched[1]);
  return year >= 1800 && year <= 2100 ? year : null;
}

/** 解析季/集序号：允许 0（特别篇），非法/缺省返回 null */
function toNonNegativeInt(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 100000) return null;
  return n;
}

function formatBytesLimit(bytes) {
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))}MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${bytes}B`;
}

// ---------------------------------------------------------------------------
// 错误
// ---------------------------------------------------------------------------

class TmdbError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'TmdbError';
    this.code = code;
    if (extra.reason) this.reason = extra.reason;
    if (extra.status !== undefined && extra.status !== null) this.status = extra.status;
  }
}

function tmdbError(code, message, extra) {
  return new TmdbError(code, message, extra);
}

function badConfig(message, reason = 'invalid_base') {
  return tmdbError('bad_config', message, { reason, status: 400 });
}

function sanitizeError(err, redact) {
  if (err instanceof TmdbError) {
    const message = redact(compactError(err.message, 300)) || 'TMDB 请求失败';
    const status = typeof err.status === 'number' ? err.status : 502;
    return new TmdbError(err.code, message, { reason: err.reason, status });
  }
  const rawMessage = err && typeof err.message === 'string' ? err.message : String(err === undefined ? '' : err);
  const message = redact(compactError(rawMessage, 300)) || 'TMDB 请求失败';
  return new TmdbError('api', message, { status: 502 });
}

function publicError(err) {
  const out = { code: err && err.code ? err.code : 'api', message: err && err.message ? err.message : 'TMDB 请求失败' };
  if (err && err.reason) out.reason = err.reason;
  return out;
}

// ---------------------------------------------------------------------------
// 脱敏
// ---------------------------------------------------------------------------

function makeRedactor(secrets) {
  const list = [];
  for (const secret of secrets || []) {
    if (typeof secret !== 'string' || secret.length < 3) continue;
    list.push(secret);
    try {
      const encoded = encodeURIComponent(secret);
      if (encoded !== secret && encoded.length >= 3) list.push(encoded);
    } catch {
      /* ignore */
    }
  }
  const uniq = Array.from(new Set(list)).sort((a, b) => b.length - a.length);
  return function redact(value) {
    let out = String(value === undefined || value === null ? '' : value);
    for (const secret of uniq) {
      if (out.includes(secret)) out = out.split(secret).join('***');
    }
    out = out.replace(/([?&]api_key=)[^&\s#'"]+/gi, '$1***');
    out = out.replace(/(Proxy-Authorization:\s*Basic\s+)[A-Za-z0-9+/=]+/gi, '$1***');
    out = out.replace(/(\/\/[^/\s:@]+:)[^@\s/]+@/g, '$1***@');
    return out;
  };
}

// ---------------------------------------------------------------------------
// 配置解析：tmdbBase / tmdbProxy
// ---------------------------------------------------------------------------

function parseBase(raw) {
  let text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) text = DEFAULT_TMDB_BASE;
  text = text.replace(/\/+$/, '');
  if (!text) text = DEFAULT_TMDB_BASE;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw badConfig('TMDB API 地址无效（需 http:// 或 https:// 完整地址，例如 https://api.themoviedb.org/3）', 'invalid_base');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw badConfig('TMDB API 地址仅支持 http:// 或 https:// 开头', 'invalid_base');
  }
  if (!url.hostname) {
    throw badConfig('TMDB API 地址缺少主机名', 'invalid_base');
  }
  if (url.search || url.hash) {
    throw badConfig('TMDB API 地址不能包含查询参数或 # 片段', 'invalid_base');
  }
  return { base: text, url };
}

function parseProxy(raw) {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (/^socks(?:4|4a|5|5h)?:/i.test(text)) {
    throw badConfig('TMDB 专用代理不支持 SOCKS，请使用 http:// 或 https:// 代理', 'socks_unsupported');
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    throw badConfig('TMDB 代理地址无效（需形如 http://[user:pass@]host:port）', 'invalid_proxy');
  }
  if (url.protocol === 'socks:' || url.protocol === 'socks4:' || url.protocol === 'socks5:' || url.protocol === 'socks5h:') {
    throw badConfig('TMDB 专用代理不支持 SOCKS，请使用 http:// 或 https:// 代理', 'socks_unsupported');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw badConfig('TMDB 代理仅支持 http:// 或 https:// 开头', 'invalid_proxy');
  }
  if (!url.hostname) {
    throw badConfig('TMDB 代理地址缺少主机名（需形如 http://[user:pass@]host:port）', 'invalid_proxy');
  }
  if (url.pathname && url.pathname !== '/') {
    throw badConfig('TMDB 代理地址不支持路径，仅支持 http://[user:pass@]host:port', 'invalid_proxy');
  }
  if (url.search || url.hash) {
    throw badConfig('TMDB 代理地址不支持查询参数或 # 片段', 'invalid_proxy');
  }
  const portText = url.port;
  let port = url.protocol === 'https:' ? 443 : 80;
  if (portText) {
    port = Number(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw badConfig('TMDB 代理端口无效（需 1–65535）', 'invalid_proxy');
    }
  }
  let username = '';
  let password = '';
  try {
    username = decodeURIComponent(url.username || '');
  } catch {
    username = url.username || '';
  }
  try {
    password = decodeURIComponent(url.password || '');
  } catch {
    password = url.password || '';
  }
  let authHeader = '';
  if (url.username || url.password) {
    authHeader = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  }
  // display 仅含协议 + 主机 + 端口，绝不含用户名/密码
  const display = `${url.protocol}//${url.host}`;
  return {
    protocol: url.protocol,
    hostname: url.hostname.replace(/^\[|\]$/g, ''),
    port,
    authHeader,
    display,
    username,
    password,
    raw: text,
  };
}

function redactorForConfig(cfg) {
  const secrets = [];
  if (cfg) {
    secrets.push(cfg.key, cfg.rawBase, cfg.rawProxy);
    if (cfg.proxy) secrets.push(cfg.proxy.password, cfg.proxy.authHeader, cfg.proxy.raw);
  }
  return makeRedactor(secrets);
}

function redactorForRaw(key, baseRaw, proxyRaw) {
  const secrets = [key, baseRaw, proxyRaw];
  try {
    const proxy = parseProxy(proxyRaw);
    if (proxy) secrets.push(proxy.password, proxy.authHeader);
  } catch {
    /* 代理非法时原始字符串已加入 secrets */
  }
  try {
    const url = new URL(String(baseRaw || ''));
    if (url.password) {
      secrets.push(url.password);
      try {
        secrets.push(decodeURIComponent(url.password));
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
  return makeRedactor(secrets);
}

// ---------------------------------------------------------------------------
// Retry-After 解析
// ---------------------------------------------------------------------------

/**
 * 解析 Retry-After：秒数（可带小数）或 HTTP 日期。
 * 返回毫秒（>=0）；无法解析返回 null。
 */
function parseRetryAfter(value, nowMs = Date.now()) {
  if (value === undefined || value === null) return null;
  const raw = Array.isArray(value) ? value[0] : value;
  const text = String(raw).trim();
  if (!text) return null;
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const seconds = Number(text);
    if (!Number.isFinite(seconds)) return null;
    return Math.max(0, Math.round(seconds * 1000));
  }
  // 形如 "-1"、"+2" 的数值串不是合法的 delay-seconds，也不应落入宽松的 Date.parse（"-1" 会被解析成日期）
  if (/^[+-]?\d+(?:\.\d+)?$/.test(text)) return null;
  const at = Date.parse(text);
  if (!Number.isFinite(at)) return null;
  const base = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  return Math.max(0, at - base);
}

// ---------------------------------------------------------------------------
// 标题匹配评分
// ---------------------------------------------------------------------------

const PUNCT_RE = /[\s\u3000·・•:：\-—–_.,，。!！?？'"“”‘’`~@#$%^&*()（）\[\]【】{}《》<>〈〉、\/\\|｜+＋=＝;；]/g;

function normalizeTitle(value) {
  let text = String(value === undefined || value === null ? '' : value).normalize('NFKC').toLowerCase();
  text = text.replace(PUNCT_RE, '');
  return text;
}

/** 在候选标题上做精确/包含匹配；返回 { kind: 'exact'|'contains', score } 或 null */
function matchTitleField(queryNorm, candidateRaw, exactScore, containsScore) {
  const candidate = normalizeTitle(candidateRaw);
  if (!candidate || !queryNorm) return null;
  if (candidate === queryNorm) return { kind: 'exact', score: exactScore };
  const latin = /^[a-z0-9]+$/.test(queryNorm) && /^[a-z0-9]+$/.test(candidate);
  const minLen = latin ? 3 : 2;
  if (Math.min(queryNorm.length, candidate.length) >= minLen && (candidate.includes(queryNorm) || queryNorm.includes(candidate))) {
    return { kind: 'contains', score: containsScore };
  }
  return null;
}

/**
 * 对单个搜索候选评分：
 * - 标题/原名精确：100/95；包含：70/65
 * - 年份：相同 +30；相差 1 年 +5；相差 >1 年 -60；候选缺年份不加减
 * - 同分时精确优先；popularity 仅用于排序打平
 */
function scoreCandidate(title, year, candidate) {
  const queryNorm = normalizeTitle(title);
  if (!queryNorm || !candidate) {
    return { score: 0, titleScore: 0, titleKind: 'none', yearDelta: null };
  }
  let best = null;
  const titleMatch = matchTitleField(queryNorm, candidate.title, SCORE_TITLE_EXACT, SCORE_TITLE_CONTAINS);
  if (titleMatch) best = { ...titleMatch, field: 'title' };
  const originalMatch = matchTitleField(queryNorm, candidate.originalTitle, SCORE_ORIGINAL_EXACT, SCORE_ORIGINAL_CONTAINS);
  if (originalMatch) {
    if (!best || originalMatch.score > best.score || (originalMatch.score === best.score && best.field !== 'title')) {
      best = { ...originalMatch, field: 'original_title' };
    }
  }
  if (!best) return { score: 0, titleScore: 0, titleKind: 'none', yearDelta: null };

  let total = best.score;
  let yearDelta = null;
  if (year !== null && year !== undefined) {
    const candidateYear = candidate.year === undefined ? null : candidate.year;
    if (candidateYear !== null && Number.isFinite(Number(candidateYear))) {
      yearDelta = Math.abs(Number(candidateYear) - year);
      if (yearDelta === 0) total += YEAR_SAME_BONUS;
      else if (yearDelta === 1) total += YEAR_NEAR_BONUS;
      else total -= YEAR_MISMATCH_PENALTY;
    }
  }
  return { score: total, titleScore: best.score, titleKind: best.kind, yearDelta };
}

function compareScoredCandidates(a, b) {
  if (b.score !== a.score) return b.score - a.score;
  const popA = Number(a.popularity) || 0;
  const popB = Number(b.popularity) || 0;
  if (popB !== popA) return popB - popA;
  return Number(a.id) - Number(b.id);
}

// ---------------------------------------------------------------------------
// 响应归一化
// ---------------------------------------------------------------------------

function normalizeSearchResult(mediaType, raw) {
  if (!isObject(raw)) return null;
  const id = Number(raw.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const isTv = mediaType === 'tv';
  const title = firstString(isTv ? raw.name : raw.title, raw.title, raw.name);
  const originalTitle = firstString(isTv ? raw.original_name : raw.original_title, raw.original_title, raw.original_name);
  if (!title && !originalTitle) return null;
  const dateText = firstString(isTv ? raw.first_air_date : raw.release_date);
  const year = yearFromDate(dateText);
  const popularityRaw = Number(raw.popularity);
  const popularity = Number.isFinite(popularityRaw) ? popularityRaw : 0;
  return { id, mediaType, title, originalTitle, year, popularity };
}

function normalizeSeasonPayload(payload) {
  const episodes = [];
  if (Array.isArray(payload.episodes)) {
    for (const ep of payload.episodes) {
      if (!isObject(ep)) continue;
      const number = Number(ep.episode_number);
      if (!Number.isInteger(number)) continue;
      episodes.push({
        episode_number: number,
        name: firstString(ep.name),
        air_date: firstString(ep.air_date),
      });
    }
  }
  return {
    air_date: firstString(payload.air_date),
    name: firstString(payload.name),
    episodes,
  };
}

function buildMetadata(mediaType, detail, extras = {}) {
  const isTv = mediaType === 'tv';
  const releaseDate = firstString(detail.release_date);
  const firstAirDate = firstString(detail.first_air_date);
  const year = yearFromDate(isTv ? firstAirDate : releaseDate);

  let genreIds = [];
  if (Array.isArray(detail.genres) && detail.genres.length) {
    genreIds = detail.genres
      .map((genre) => Number(genre && genre.id))
      .filter((n) => Number.isInteger(n));
  } else if (Array.isArray(detail.genre_ids)) {
    genreIds = detail.genre_ids.map((n) => Number(n)).filter((n) => Number.isInteger(n));
  }

  const originCountry = Array.isArray(detail.origin_country)
    ? detail.origin_country.map((code) => firstString(code)).filter(Boolean)
    : [];
  const productionCountries = Array.isArray(detail.production_countries)
    ? detail.production_countries.map((country) => firstString(country && country.iso_3166_1)).filter(Boolean)
    : [];

  const voteRaw = detail.vote_average;
  const voteAverage =
    voteRaw !== undefined && voteRaw !== null && voteRaw !== '' && Number.isFinite(Number(voteRaw))
      ? Number(voteRaw)
      : null;

  let imdbId = '';
  if (isTv) {
    imdbId = firstString(detail.external_ids && detail.external_ids.imdb_id);
  } else {
    imdbId = firstString(detail.imdb_id);
  }
  const tmdbId = detail.id !== undefined && detail.id !== null && detail.id !== '' ? String(detail.id) : '';

  const metadata = {
    mediaType,
    title: firstString(isTv ? detail.name : detail.title, detail.title, detail.name),
    original_title: firstString(
      isTv ? detail.original_name : detail.original_title,
      detail.original_title,
      detail.original_name,
    ),
    year,
    release_date: releaseDate,
    first_air_date: firstAirDate,
    genre_ids: genreIds,
    original_language: firstString(detail.original_language),
    origin_country: originCountry,
    production_countries: productionCountries,
    status: firstString(detail.status),
    vote_average: voteAverage,
    type: firstString(detail.type),
    tmdbid: tmdbId,
    imdbid: imdbId,
    episode_title: firstString(extras.episodeTitle),
    season_year: extras.seasonYear === undefined || extras.seasonYear === null ? null : extras.seasonYear,
    raw: detail,
  };
  if (isTv) {
    if (extras.seasonNo !== undefined && extras.seasonNo !== null) metadata.season = extras.seasonNo;
    if (extras.episodeNo !== undefined && extras.episodeNo !== null) metadata.episode = extras.episodeNo;
  }
  return metadata;
}

// ---------------------------------------------------------------------------
// 传输层（默认 request 实现）：原生 socket 上的 HTTP/1.1
//   - 直连 http/https
//   - 代理 + http 目标：绝对 URI + Proxy-Authorization: Basic
//   - 代理 + https 目标：CONNECT host:port → 200 → tls.connect({socket, servername})
// ---------------------------------------------------------------------------

function isTlsError(err) {
  if (!err) return false;
  const code = String(err.code || '');
  if (/^(ERR_TLS_|ERR_SSL_|CERT_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_|HOSTNAME_MISMATCH|ERR_TLS_CERT)/i.test(code)) return true;
  const message = String(err.message || '');
  return /(tls|ssl|certificate|self[- ]signed|altname|handshake)/i.test(message);
}

function mapConnectError(err, options = {}) {
  const viaProxy = Boolean(options.viaProxy);
  const host = options.host || 'target';
  const port = options.port;
  const addr = port ? `${host}:${port}` : host;
  if (isTlsError(err)) {
    return tmdbError('tls', `TMDB TLS 连接失败（${compactError(err && err.message, 160)}）`);
  }
  const code = String((err && err.code) || '');
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EAI_FAIL' || code === 'ENODATA') {
    return viaProxy
      ? tmdbError('proxy_unreachable', `TMDB 代理主机无法解析（${host}）`)
      : tmdbError('dns', `TMDB 主机无法解析（${host}）`);
  }
  if (code === 'ETIMEDOUT') {
    return viaProxy
      ? tmdbError('proxy_unreachable', `TMDB 代理连接超时（${addr}）`)
      : tmdbError('timeout', `TMDB 连接超时（${addr}）`);
  }
  if (viaProxy) {
    return tmdbError('proxy_unreachable', `TMDB 代理无法连接（${addr}${code ? `，${code}` : ''}）`);
  }
  return tmdbError('api', `TMDB 服务无法连接（${addr}${code ? `，${code}` : ''}）`);
}

function mapReadError(err) {
  if (isTlsError(err)) {
    return tmdbError('tls', `TMDB TLS 连接失败（${compactError(err && err.message, 160)}）`);
  }
  const code = String((err && err.code) || '');
  const message = compactError((err && err.message) || '', 100);
  const detail = code || message;
  return tmdbError('api', `TMDB 连接中断${detail ? `（${detail}）` : ''}`);
}

function isIpHost(host) {
  return net.isIP(String(host || '').replace(/^\[|\]$/g, '')) !== 0;
}

function hostForAuthority(host) {
  const text = String(host || '');
  if (text.includes(':') && !text.startsWith('[')) return `[${text}]`;
  return text;
}

function parseHeaderLines(lines) {
  const out = {};
  for (const line of lines) {
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (!key) continue;
    out[key] = out[key] !== undefined ? `${out[key]}, ${value}` : value;
  }
  return out;
}

function buildRequestText({ method = 'GET', requestTarget, hostHeader, headers = {} }) {
  const merged = {
    Host: hostHeader,
    Accept: 'application/json',
    'Accept-Encoding': 'identity',
    'User-Agent': USER_AGENT,
    Connection: 'close',
    ...headers,
  };
  const lines = [`${String(method || 'GET').toUpperCase()} ${requestTarget} HTTP/1.1`];
  for (const [key, value] of Object.entries(merged)) {
    if (value === undefined || value === null || value === '') continue;
    lines.push(`${key}: ${value}`);
  }
  return `${lines.join('\r\n')}\r\n\r\n`;
}

function connectTcpSocket({ host, port, viaProxy = false }) {
  return new Promise((resolve, reject) => {
    let socket;
    try {
      socket = net.connect({ host, port });
    } catch (err) {
      reject(mapConnectError(err, { viaProxy, host, port }));
      return;
    }
    let done = false;
    const cleanup = () => {
      socket.removeListener('error', onError);
      socket.removeListener('connect', onConnect);
      socket.removeListener('close', onClose);
    };
    const onError = (err) => {
      if (done) return;
      done = true;
      cleanup();
      try {
        socket.destroy();
      } catch {
        /* ignore */
      }
      reject(mapConnectError(err, { viaProxy, host, port }));
    };
    const onConnect = () => {
      if (done) return;
      done = true;
      cleanup();
      resolve(socket);
    };
    const onClose = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(mapConnectError(Object.assign(new Error('连接已关闭'), { code: 'ECONNRESET' }), { viaProxy, host, port }));
    };
    socket.once('error', onError);
    socket.once('connect', onConnect);
    socket.once('close', onClose);
  });
}

function connectTlsSocket({ host, port, socket, servername, tlsOptions, viaProxy = false }) {
  return new Promise((resolve, reject) => {
    const config = { ...(isObject(tlsOptions) ? tlsOptions : {}) };
    if (socket) {
      config.socket = socket;
      config.host = host;
    } else {
      config.host = host;
      config.port = port;
    }
    if (servername) config.servername = servername;
    else delete config.servername;
    if (config.rejectUnauthorized === undefined) config.rejectUnauthorized = true;
    let tlsSocket;
    try {
      tlsSocket = tls.connect(config);
    } catch (err) {
      reject(mapConnectError(err, { viaProxy, host: host || 'target', port }));
      return;
    }
    let done = false;
    const cleanup = () => {
      tlsSocket.removeListener('secureConnect', onSecure);
      tlsSocket.removeListener('error', onError);
      tlsSocket.removeListener('close', onClose);
    };
    const onSecure = () => {
      if (done) return;
      done = true;
      cleanup();
      resolve(tlsSocket);
    };
    const onError = (err) => {
      if (done) return;
      done = true;
      cleanup();
      try {
        tlsSocket.destroy();
      } catch {
        /* ignore */
      }
      reject(mapConnectError(err, { viaProxy, host: host || 'target', port }));
    };
    const onClose = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(mapConnectError(Object.assign(new Error('TLS 连接已关闭'), { code: 'ECONNRESET' }), { viaProxy, host: host || 'target', port }));
    };
    tlsSocket.once('secureConnect', onSecure);
    tlsSocket.once('error', onError);
    tlsSocket.once('close', onClose);
  });
}

function readConnectResponse(socket, authority, headers) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    let settled = false;
    const cleanup = () => {
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const onError = (err) => {
      fail(mapConnectError(err, { viaProxy: true, host: authority }));
    };
    const onClose = () => {
      fail(tmdbError('proxy_unreachable', 'TMDB 代理在 CONNECT 阶段关闭了连接'));
    };
    const onData = (chunk) => {
      if (settled) return;
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
      const idx = buffer.indexOf('\r\n\r\n');
      if (idx === -1) {
        if (buffer.length > PROXY_CONNECT_HEADER_LIMIT) {
          fail(tmdbError('proxy_unreachable', 'TMDB 代理响应头过大'));
        }
        return;
      }
      const headText = buffer.subarray(0, idx).toString('latin1');
      const rest = Buffer.from(buffer.subarray(idx + 4));
      const firstLine = headText.split('\r\n')[0] || '';
      const matched = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(firstLine);
      if (!matched) {
        fail(tmdbError('proxy_unreachable', 'TMDB 代理响应格式无效'));
        return;
      }
      settled = true;
      cleanup();
      resolve({ status: Number(matched[1]), rest });
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
    const lines = [`CONNECT ${authority} HTTP/1.1`];
    for (const [key, value] of Object.entries(headers || {})) {
      if (value === undefined || value === null || value === '') continue;
      lines.push(`${key}: ${value}`);
    }
    lines.push('Connection: keep-alive');
    try {
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
    } catch (err) {
      fail(mapConnectError(err, { viaProxy: true, host: authority }));
    }
  });
}

function exchange(socket, requestText, options = {}) {
  const maxBytes = Number.isFinite(Number(options.maxBytes)) && Number(options.maxBytes) > 0
    ? Number(options.maxBytes)
    : MAX_RESPONSE_BYTES;
  const limitLabel = formatBytesLimit(maxBytes);
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let status = 0;
    let headers = {};
    let state = 'headers';
    let contentLength = 0;
    const chunks = [];
    let bodyBytes = 0;
    let chunkRemaining = 0;

    const cleanup = () => {
      socket.removeListener('data', onData);
      socket.removeListener('end', onEnd);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };
    const settleOk = (body) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ status, headers, body });
    };
    const settleErr = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const finish = (body) => {
      if (settled) return;
      const encoding = String(headers['content-encoding'] || '').toLowerCase().trim();
      let decode = null;
      if (encoding === 'gzip' || encoding === 'x-gzip') decode = zlib.gunzip;
      else if (encoding === 'deflate') decode = zlib.inflate;
      else if (encoding === 'br') decode = zlib.brotliDecompress;
      if (!decode) {
        settleOk(body);
        return;
      }
      decode(body, (err, out) => {
        if (settled) return;
        if (err) {
          settleErr(tmdbError('api', 'TMDB 响应解压失败'));
          return;
        }
        const result = Buffer.isBuffer(out) ? out : Buffer.from(out || '');
        if (result.length > maxBytes) {
          settleErr(tmdbError('api', `TMDB 响应体过大（超过 ${limitLabel} 上限）`));
          return;
        }
        settleOk(result);
      });
    };
    const tooLarge = () => settleErr(tmdbError('api', `TMDB 响应体过大（超过 ${limitLabel} 上限）`));

    const appendBody = (chunk) => {
      if (!chunk || !chunk.length) return true;
      bodyBytes += chunk.length;
      if (bodyBytes > maxBytes) {
        tooLarge();
        return false;
      }
      chunks.push(chunk);
      return true;
    };

    const pump = () => {
      for (;;) {
        if (settled) return;
        if (state === 'headers') {
          const idx = buffer.indexOf('\r\n\r\n');
          if (idx === -1) {
            if (buffer.length > RESPONSE_HEADER_LIMIT) {
              settleErr(tmdbError('api', 'TMDB 响应头过大'));
            }
            return;
          }
          const headText = buffer.subarray(0, idx).toString('latin1');
          buffer = buffer.subarray(idx + 4);
          const lines = headText.split('\r\n');
          const matched = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(lines[0] || '');
          if (!matched) {
            settleErr(tmdbError('api', 'TMDB 响应格式无效'));
            return;
          }
          status = Number(matched[1]);
          headers = parseHeaderLines(lines.slice(1));
          if (status >= 100 && status < 200 && status !== 101) {
            state = 'headers';
            continue;
          }
          if (status === 204 || status === 205 || status === 304 || status === 101) {
            finish(Buffer.alloc(0));
            return;
          }
          const transferEncoding = String(headers['transfer-encoding'] || '').toLowerCase();
          if (transferEncoding.includes('chunked')) {
            state = 'chunk-size';
            continue;
          }
          const lengthHeader = headers['content-length'];
          if (lengthHeader !== undefined && /^\d+$/.test(String(lengthHeader).trim())) {
            contentLength = Number(String(lengthHeader).trim());
            if (contentLength > maxBytes) {
              tooLarge();
              return;
            }
            state = 'body';
            continue;
          }
          state = 'eof';
          continue;
        }
        if (state === 'body') {
          if (buffer.length < contentLength) return;
          const body = Buffer.from(buffer.subarray(0, contentLength));
          buffer = Buffer.alloc(0);
          finish(body);
          return;
        }
        if (state === 'eof') {
          if (buffer.length) {
            const rest = buffer;
            buffer = Buffer.alloc(0);
            if (!appendBody(rest)) return;
          }
          return;
        }
        if (state === 'chunk-size') {
          const idx = buffer.indexOf('\r\n');
          if (idx === -1) {
            if (buffer.length > 4096) settleErr(tmdbError('api', 'TMDB 响应分块格式无效'));
            return;
          }
          const line = buffer.subarray(0, idx).toString('latin1').split(';')[0].trim();
          buffer = buffer.subarray(idx + 2);
          if (!/^[0-9a-fA-F]+$/.test(line)) {
            settleErr(tmdbError('api', 'TMDB 响应分块格式无效'));
            return;
          }
          const size = parseInt(line, 16);
          if (!Number.isFinite(size) || size < 0) {
            settleErr(tmdbError('api', 'TMDB 响应分块格式无效'));
            return;
          }
          if (size === 0) {
            state = 'trailers';
            continue;
          }
          if (bodyBytes + size > maxBytes) {
            tooLarge();
            return;
          }
          chunkRemaining = size;
          state = 'chunk-data';
          continue;
        }
        if (state === 'chunk-data') {
          if (!buffer.length) return;
          const take = Math.min(buffer.length, chunkRemaining);
          const piece = Buffer.from(buffer.subarray(0, take));
          buffer = buffer.subarray(take);
          if (!appendBody(piece)) return;
          chunkRemaining -= take;
          if (chunkRemaining === 0) state = 'chunk-crlf';
          continue;
        }
        if (state === 'chunk-crlf') {
          if (buffer.length < 2) return;
          buffer = buffer.subarray(2);
          state = 'chunk-size';
          continue;
        }
        if (state === 'trailers') {
          const idx = buffer.indexOf('\r\n');
          if (idx === -1) return;
          const line = buffer.subarray(0, idx).toString('latin1');
          buffer = buffer.subarray(idx + 2);
          if (line === '') {
            finish(Buffer.concat(chunks));
            return;
          }
          continue;
        }
        return;
      }
    };

    const onData = (chunk) => {
      if (settled) return;
      try {
        buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
        pump();
      } catch (err) {
        settleErr(tmdbError('api', `TMDB 响应解析失败（${compactError(err && err.message, 80)}）`));
      }
    };
    const onEnd = () => {
      if (settled) return;
      if (state === 'eof') {
        if (buffer.length) {
          const rest = buffer;
          buffer = Buffer.alloc(0);
          if (!appendBody(rest)) return;
        }
        finish(Buffer.concat(chunks));
        return;
      }
      settleErr(tmdbError('api', 'TMDB 连接提前关闭'));
    };
    const onError = (err) => {
      settleErr(mapReadError(err));
    };
    const onClose = () => {
      if (settled) return;
      settleErr(tmdbError('api', 'TMDB 连接中断'));
    };
    socket.on('data', onData);
    socket.once('end', onEnd);
    socket.once('error', onError);
    socket.once('close', onClose);
    try {
      socket.write(requestText);
    } catch (err) {
      settleErr(mapReadError(err));
    }
  });
}

async function viaProxy(proxySocket, ctx) {
  const { target, targetIsHttps, targetHost, targetPort, proxy, headers, method, maxBytes, tlsOptions, track } = ctx;
  if (!targetIsHttps) {
    // 目标 http：向代理发绝对 URI，附带 Proxy-Authorization
    const proxyHeaders = { ...headers };
    if (proxy.authHeader) proxyHeaders['Proxy-Authorization'] = proxy.authHeader;
    const requestText = buildRequestText({
      method,
      requestTarget: target.toString(),
      hostHeader: target.host,
      headers: proxyHeaders,
    });
    return exchange(proxySocket, requestText, { maxBytes });
  }
  // 目标 https：先 CONNECT，再在隧道上做 TLS
  const authority = `${hostForAuthority(targetHost)}:${targetPort}`;
  const connectHeaders = { Host: authority, 'User-Agent': USER_AGENT };
  if (proxy.authHeader) connectHeaders['Proxy-Authorization'] = proxy.authHeader;
  const connectResponse = await readConnectResponse(proxySocket, authority, connectHeaders);
  if (connectResponse.status === 407) {
    throw tmdbError('proxy_auth', 'TMDB 代理认证失败（HTTP 407），请检查代理用户名/密码');
  }
  if (connectResponse.status !== 200) {
    throw tmdbError('proxy_unreachable', `TMDB 代理 CONNECT 失败（HTTP ${connectResponse.status}）`);
  }
  if (connectResponse.rest && connectResponse.rest.length) {
    try {
      proxySocket.unshift(connectResponse.rest);
    } catch {
      /* 通常为空；忽略无法回填的情况 */
    }
  }
  const tlsSocket = track(
    await connectTlsSocket({
      socket: proxySocket,
      host: targetHost,
      servername: isIpHost(targetHost) ? undefined : targetHost,
      tlsOptions,
      viaProxy: false,
    }),
  );
  const requestText = buildRequestText({
    method,
    requestTarget: `${target.pathname}${target.search}`,
    hostHeader: target.host,
    headers,
  });
  return exchange(tlsSocket, requestText, { maxBytes });
}

function runTransport(cfg) {
  const { target, proxy, timeoutMs, maxBytes, tlsOptions, headers, method } = cfg;
  const targetIsHttps = target.protocol === 'https:';
  const targetHost = target.hostname.replace(/^\[|\]$/g, '');
  const targetPort = Number(target.port) || (targetIsHttps ? 443 : 80);
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let activeSocket = null;
    const track = (socket) => {
      activeSocket = socket;
      return socket;
    };
    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      const socket = activeSocket;
      activeSocket = null;
      if (socket && !socket.destroyed) {
        try {
          socket.destroy();
        } catch {
          /* ignore */
        }
      }
    };
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };
    const ok = (value) => settle(resolve, value);
    const fail = (err) => settle(reject, err);
    timer = setTimeout(() => fail(tmdbError('timeout', `TMDB 请求超时（${timeoutMs}ms）`)), timeoutMs);
    (async () => {
      if (proxy) {
        if (proxy.protocol === 'https:') {
          const proxySocket = track(
            await connectTlsSocket({
              host: proxy.hostname,
              port: proxy.port,
              servername: isIpHost(proxy.hostname) ? undefined : proxy.hostname,
              tlsOptions,
              viaProxy: true,
            }),
          );
          return viaProxy(proxySocket, {
            target,
            targetIsHttps,
            targetHost,
            targetPort,
            proxy,
            headers,
            method,
            maxBytes,
            tlsOptions,
            track,
          });
        }
        const proxySocket = track(await connectTcpSocket({ host: proxy.hostname, port: proxy.port, viaProxy: true }));
        return viaProxy(proxySocket, {
          target,
          targetIsHttps,
          targetHost,
          targetPort,
          proxy,
          headers,
          method,
          maxBytes,
          tlsOptions,
          track,
        });
      }
      if (targetIsHttps) {
        const socket = track(
          await connectTlsSocket({
            host: targetHost,
            port: targetPort,
            servername: isIpHost(targetHost) ? undefined : targetHost,
            tlsOptions,
            viaProxy: false,
          }),
        );
        const requestText = buildRequestText({
          method,
          requestTarget: `${target.pathname}${target.search}`,
          hostHeader: target.host,
          headers,
        });
        return exchange(socket, requestText, { maxBytes });
      }
      const socket = track(await connectTcpSocket({ host: targetHost, port: targetPort, viaProxy: false }));
      const requestText = buildRequestText({
        method,
        requestTarget: `${target.pathname}${target.search}`,
        hostHeader: target.host,
        headers,
      });
      return exchange(socket, requestText, { maxBytes });
    })().then(ok, fail);
  });
}

/**
 * 默认 request 实现。契约：
 *   request({ method, url, headers, timeoutMs, maxBytes, proxy, tlsOptions })
 *     -> Promise<{ status:number, headers:object, body:Buffer }>
 * 注入的 request 可返回 body 为 Buffer / string / 已解析对象。
 */
function defaultRequest(options = {}) {
  const opts = isObject(options) ? options : {};
  let target;
  try {
    target = new URL(String(opts.url || ''));
  } catch {
    return Promise.reject(badConfig('TMDB 请求地址无效', 'invalid_base'));
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return Promise.reject(badConfig('TMDB 请求地址仅支持 http/https', 'invalid_base'));
  }
  const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) && Number(opts.timeoutMs) > 0
    ? Number(opts.timeoutMs)
    : DEFAULT_TMDB_TIMEOUT_MS;
  const maxBytes = Number.isFinite(Number(opts.maxBytes)) && Number(opts.maxBytes) > 0
    ? Number(opts.maxBytes)
    : MAX_RESPONSE_BYTES;
  let proxy = null;
  if (opts.proxy) {
    if (typeof opts.proxy === 'string') {
      try {
        proxy = parseProxy(opts.proxy);
      } catch (err) {
        return Promise.reject(err);
      }
    } else {
      const proto = String(opts.proxy.protocol || 'http:');
      proxy = {
        ...opts.proxy,
        protocol: proto === 'https' || proto === 'https:' ? 'https:' : 'http:',
        hostname: String(opts.proxy.hostname || '').replace(/^\[|\]$/g, ''),
        port: Number(opts.proxy.port) || (proto === 'https' || proto === 'https:' ? 443 : 80),
        authHeader: typeof opts.proxy.authHeader === 'string' ? opts.proxy.authHeader : '',
      };
    }
  }
  const tlsOptions = isObject(opts.tlsOptions) ? { ...opts.tlsOptions } : {};
  const headers = isObject(opts.headers) ? { ...opts.headers } : {};
  return runTransport({
    target,
    proxy,
    timeoutMs,
    maxBytes,
    tlsOptions,
    headers,
    method: String(opts.method || 'GET').toUpperCase(),
  });
}

// ---------------------------------------------------------------------------
// 请求/响应辅助
// ---------------------------------------------------------------------------

function normalizeResponseHeaders(raw) {
  const out = {};
  if (!raw) return out;
  if (typeof raw.forEach === 'function' && typeof raw.get === 'function' && !Array.isArray(raw)) {
    try {
      raw.forEach((value, key) => {
        out[String(key).toLowerCase()] = String(value);
      });
      return out;
    } catch {
      /* fallthrough */
    }
  }
  if (Array.isArray(raw)) {
    for (const pair of raw) {
      if (Array.isArray(pair) && pair.length >= 2) {
        const key = String(pair[0]).toLowerCase();
        out[key] = out[key] !== undefined ? `${out[key]}, ${pair[1]}` : String(pair[1]);
      }
    }
    return out;
  }
  if (isObject(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (value === undefined || value === null) continue;
      out[String(key).toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
    }
  }
  return out;
}

function parsePayload(body) {
  if (body === undefined || body === null) return null;
  let text = null;
  if (Buffer.isBuffer(body)) {
    text = body.toString('utf8');
  } else if (ArrayBuffer.isView(body)) {
    text = Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString('utf8');
  } else if (typeof body === 'string') {
    text = body;
  } else if (typeof body === 'object') {
    return body;
  } else {
    return PARSE_FAIL;
  }
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return PARSE_FAIL;
  }
}

function buildUrl(base, pathName, params) {
  const cleanPath = String(pathName || '').replace(/^\/+/, '');
  const url = new URL(`${base}/${cleanPath}`);
  if (isObject(params)) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

// ---------------------------------------------------------------------------
// 缓存键
// ---------------------------------------------------------------------------

function searchCacheKey(apiBase, language, mediaType, query, year) {
  return JSON.stringify(['search', apiBase, language, mediaType, String(query), year === null || year === undefined ? '' : String(year)]);
}

function detailsCacheKey(apiBase, language, mediaType, id) {
  return JSON.stringify(['details', apiBase, language, mediaType, String(id)]);
}

function seasonCacheKey(apiBase, language, id, seasonNo) {
  return JSON.stringify(['season', apiBase, language, 'tv', String(id), String(seasonNo)]);
}

// ---------------------------------------------------------------------------
// createTmdb
// ---------------------------------------------------------------------------

/**
 * @param {object} deps
 * @param {Function} [deps.getSettings] 返回当前设置（含 metadata）；也可直接传对象
 * @param {Function} [deps.getLimits]   返回全局 limits（只读取 4 个字段）
 * @param {object}   [deps.logger]      { info, warn, error }；日志只含 method/path 与脱敏信息
 * @param {string}   [deps.dataDir]     整理数据目录（tmdb-cache.json 所在目录；通常是 <data>/organize）
 * @param {Function} [deps.now]         时钟（缓存过期/延迟计时），默认 Date.now
 * @param {Function} [deps.request]     传输实现注入（默认 defaultRequest）
 * @param {number}   [deps.timeoutMs]   单次请求超时，默认 15000
 * @param {number}   [deps.retryBackoffMs] 5xx/超时退避基数，默认 200
 * @param {number}   [deps.maxRetries]  最大重试次数，默认 2
 * @param {Function} [deps.sleep]       退避等待（测试可注入）
 * @param {object}   [deps.tlsOptions]  透传给 tls.connect（测试用 ca 等）
 */
function createTmdb(deps = {}) {
  const input = isObject(deps) ? deps : {};
  const getSettings = input.getSettings;
  const getLimits = input.getLimits;
  const logger = input.logger;
  const dataDir = typeof input.dataDir === 'string' ? input.dataDir.trim() : '';
  const now = typeof input.now === 'function' ? input.now : () => Date.now();
  const request = typeof input.request === 'function' ? input.request : defaultRequest;
  const timeoutMs =
    Number.isFinite(Number(input.timeoutMs)) && Number(input.timeoutMs) > 0 ? Number(input.timeoutMs) : DEFAULT_TMDB_TIMEOUT_MS;
  const retryBackoffMs =
    Number.isFinite(Number(input.retryBackoffMs)) && Number(input.retryBackoffMs) >= 0
      ? Number(input.retryBackoffMs)
      : DEFAULT_RETRY_BACKOFF_MS;
  const maxRetries =
    Number.isFinite(Number(input.maxRetries)) && Number(input.maxRetries) >= 0
      ? Math.min(5, Math.trunc(Number(input.maxRetries)))
      : MAX_RETRIES;
  const sleep = typeof input.sleep === 'function' ? input.sleep : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const tlsOptionsSafe = isObject(input.tlsOptions) ? { ...input.tlsOptions } : null;

  const cachePath = path.join(
    dataDir ? path.resolve(dataDir) : path.resolve(process.cwd(), 'data', 'organize'),
    'tmdb-cache.json',
  );

  // ---------------- 日志 ----------------
  function log(level, message) {
    const text = `[115drive] organize tmdb: ${message}`;
    try {
      if (typeof logger === 'function') {
        logger(text);
        return;
      }
      if (logger && typeof logger[level] === 'function') {
        logger[level](text);
        return;
      }
      if (logger && typeof logger.log === 'function') {
        logger.log(text);
      }
    } catch {
      /* 日志失败不影响主流程 */
    }
  }

  // ---------------- 设置 ----------------
  let configured = null;

  function normalizeSettings(settings) {
    const root = isObject(settings) ? settings : {};
    const meta = isObject(root.metadata) ? root.metadata : root;
    const enabled = meta.tmdbEnabled !== false;
    const key = typeof meta.tmdbKey === 'string' ? meta.tmdbKey.trim() : '';
    const base = typeof meta.tmdbBase === 'string' ? meta.tmdbBase.trim() : '';
    const proxy = typeof meta.tmdbProxy === 'string' ? meta.tmdbProxy.trim() : '';
    const language = typeof meta.language === 'string' && meta.language.trim() ? meta.language.trim() : DEFAULT_LANGUAGE;
    return { enabled, key, base, proxy, language };
  }

  function readSettingsObject() {
    if (configured) return { ...configured };
    let raw = null;
    try {
      raw = typeof getSettings === 'function' ? getSettings() : getSettings;
    } catch {
      raw = null;
    }
    return normalizeSettings(raw);
  }

  function currentConfig() {
    const settings = readSettingsObject();
    const baseInfo = parseBase(settings.base);
    const proxyInfo = parseProxy(settings.proxy);
    return {
      enabled: settings.enabled,
      key: settings.key,
      base: baseInfo.base,
      baseUrl: baseInfo.url,
      rawBase: settings.base,
      proxy: proxyInfo,
      rawProxy: settings.proxy,
      language: settings.language,
    };
  }

  function assertReady(cfg) {
    if (!cfg.enabled) {
      throw badConfig('TMDB 未启用，请先在设置中开启 TMDB', 'disabled');
    }
    if (!cfg.key) {
      throw badConfig('未配置 TMDB API Key', 'missing_key');
    }
  }

  // ---------------- 限流 ----------------
  /** 读取全局 limits；getLimits 抛错时返回 null（保留当前 limiter 参数） */
  function readLimits() {
    let raw = null;
    try {
      raw = typeof getLimits === 'function' ? getLimits() : getLimits;
    } catch {
      return null;
    }
    return pickLimits(raw);
  }

  function pickLimits(raw) {
    const src = isObject(raw) ? raw : {};
    const picked = {};
    for (const field of LIMIT_FIELDS) {
      if (src[field] !== undefined && src[field] !== null) picked[field] = src[field];
    }
    return picked;
  }

  function applyLimits() {
    const limits = readLimits();
    if (limits) {
      try {
        limiter.configure(limits);
      } catch {
        /* 配置异常不阻塞请求，保留当前参数 */
      }
    }
    return limiter.snapshot();
  }

  const limiter = new RateLimiter(readLimits() || {});

  // ---------------- 缓存 ----------------
  const cache = new Map();
  let cacheLoaded = false;
  let cacheLoadPromise = null;
  let cacheEpoch = 0;
  let cacheWriteChain = Promise.resolve();
  let cacheTempSeq = 0;

  function evictToLimit() {
    if (cache.size <= MAX_CACHE_ENTRIES) return false;
    const sorted = Array.from(cache.entries()).sort((a, b) => a[1].expiresAt - b[1].expiresAt);
    const removeCount = cache.size - MAX_CACHE_ENTRIES;
    for (let i = 0; i < removeCount; i += 1) cache.delete(sorted[i][0]);
    return true;
  }

  async function writeCacheFile() {
    const epoch = cacheEpoch;
    const current = now();
    const entries = [];
    for (const [key, entry] of cache) {
      if (!(entry.expiresAt > current)) continue;
      entries.push({ key, value: entry.value, expiresAt: entry.expiresAt });
    }
    if (epoch !== cacheEpoch) return; // 期间被 clearCache 清理，放弃写入
    const dir = path.dirname(cachePath);
    await fs.promises.mkdir(dir, { recursive: true });
    const tmp = `${cachePath}.tmp-${process.pid}-${Date.now().toString(36)}-${++cacheTempSeq}`;
    await fs.promises.writeFile(tmp, JSON.stringify(entries), { encoding: 'utf8', mode: 0o600 });
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await fs.promises.rename(tmp, cachePath);
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
        try {
          await sleep(20);
        } catch {
          /* ignore */
        }
      }
    }
    if (lastError) {
      try {
        await fs.promises.unlink(tmp);
      } catch {
        /* ignore */
      }
      throw lastError;
    }
  }

  function persistCache() {
    const run = () =>
      writeCacheFile().catch((err) => {
        log('warn', `TMDB 缓存写入失败：${compactError(err && err.message, 120)}`);
      });
    cacheWriteChain = cacheWriteChain.then(run, run);
    return cacheWriteChain;
  }

  async function loadCache() {
    if (cacheLoaded) return;
    if (!cacheLoadPromise) {
      cacheLoadPromise = (async () => {
        const epoch = cacheEpoch;
        let text = null;
        try {
          text = await fs.promises.readFile(cachePath, 'utf8');
        } catch (err) {
          if (!err || err.code !== 'ENOENT') {
            log('warn', `TMDB 缓存读取失败：${compactError(err && err.message, 120)}`);
          }
        }
        try {
          if (epoch === cacheEpoch && typeof text === 'string' && text.trim()) {
            let data = null;
            try {
              data = JSON.parse(text.replace(/^\uFEFF/, ''));
            } catch {
              log('warn', 'TMDB 缓存文件损坏，已忽略');
              data = null;
            }
            const rawEntries = Array.isArray(data) ? data : isObject(data) && Array.isArray(data.entries) ? data.entries : [];
            const current = now();
            let pruned = false;
            for (const entry of rawEntries) {
              if (!isObject(entry) || typeof entry.key !== 'string' || !Number.isFinite(Number(entry.expiresAt))) {
                pruned = true;
                continue;
              }
              if (!(Number(entry.expiresAt) > current)) {
                pruned = true;
                continue;
              }
              cache.set(entry.key, { value: entry.value, expiresAt: Number(entry.expiresAt) });
            }
            if (evictToLimit()) pruned = true;
            if (pruned) {
              try {
                await writeCacheFile();
              } catch {
                /* 清理写失败不阻塞读取 */
              }
            }
          }
        } finally {
          cacheLoaded = true;
        }
      })();
    }
    await cacheLoadPromise;
  }

  async function cacheGet(key) {
    await loadCache();
    const entry = cache.get(key);
    if (!entry) return { hit: false, value: undefined };
    if (!(entry.expiresAt > now())) {
      cache.delete(key);
      return { hit: false, value: undefined };
    }
    return { hit: true, value: entry.value };
  }

  async function cacheSet(key, value, ttlMs) {
    await loadCache();
    const current = now();
    for (const [k, entry] of cache) {
      if (!(entry.expiresAt > current)) cache.delete(k);
    }
    cache.delete(key);
    cache.set(key, { value, expiresAt: current + ttlMs });
    evictToLimit();
    await persistCache();
  }

  async function clearCache() {
    cacheEpoch += 1;
    cache.clear();
    try {
      if (cacheLoadPromise) await cacheLoadPromise;
    } catch {
      /* ignore */
    }
    try {
      await cacheWriteChain;
    } catch {
      /* ignore */
    }
    cache.clear();
    try {
      await fs.promises.unlink(cachePath);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        log('warn', `TMDB 缓存清理失败：${compactError(err && err.message, 120)}`);
      }
    }
    cacheLoaded = true;
    return { cleared: true, entries: 0 };
  }

  // ---------------- 请求 ----------------
  function normalizeRequestError(err, redact) {
    if (err instanceof TmdbError) {
      const status = typeof err.status === 'number' ? err.status : 502;
      return new TmdbError(err.code, redact(compactError(err.message, 300)) || 'TMDB 请求失败', {
        reason: err.reason,
        status,
      });
    }
    if (isObject(err)) {
      const code = String(err.code || '');
      const rawMessage = err.message === undefined || err.message === null ? '' : String(err.message);
      const message = redact(compactError(rawMessage, 300));
      if (['invalid_key', 'proxy_auth', 'proxy_unreachable', 'timeout', 'dns', 'tls', 'api', 'bad_config'].includes(code)) {
        const status = typeof err.status === 'number' ? err.status : code === 'bad_config' ? 400 : 502;
        return new TmdbError(code, message || 'TMDB 请求失败', {
          reason: typeof err.reason === 'string' ? err.reason : undefined,
          status,
        });
      }
      if (isTlsError(err)) {
        return tmdbError('tls', `TMDB TLS 连接失败（${redact(compactError(rawMessage || 'TLS error', 160))}）`, { status: 502 });
      }
      if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EAI_FAIL' || code === 'ENODATA') {
        return tmdbError('dns', `TMDB 主机无法解析（${redact(compactError(rawMessage || code, 120))}）`, { status: 502 });
      }
      if (
        code === 'ETIMEDOUT' ||
        code === 'ESOCKETTIMEDOUT' ||
        code === 'timeout' ||
        code === 'TIMEOUT' ||
        (err && err.name === 'TimeoutError') ||
        /timed?\s*out|timeout/i.test(rawMessage)
      ) {
        return tmdbError('timeout', `TMDB 请求超时（${timeoutMs}ms）`, { status: 502 });
      }
      if (code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH' || code === 'ECONNRESET' || code === 'EPIPE') {
        return tmdbError('api', `TMDB 服务无法连接（${code}）`, { status: 502 });
      }
      return tmdbError('api', `TMDB 请求失败${message ? `：${message}` : ''}`, { status: 502 });
    }
    const message = redact(compactError(String(err === undefined ? '' : err), 300));
    return tmdbError('api', `TMDB 请求失败${message ? `：${message}` : ''}`, { status: 502 });
  }

  function buildRequestOptions(cfg, method, urlText) {
    return {
      method,
      url: urlText,
      headers: { Accept: 'application/json', 'Accept-Encoding': 'identity' },
      timeoutMs,
      maxBytes: MAX_RESPONSE_BYTES,
      proxy: cfg.proxy
        ? {
            protocol: cfg.proxy.protocol,
            hostname: cfg.proxy.hostname,
            port: cfg.proxy.port,
            authHeader: cfg.proxy.authHeader,
            display: cfg.proxy.display,
          }
        : null,
      tlsOptions: tlsOptionsSafe,
    };
  }

  async function requestJson(cfg, method, pathName, params = {}, redactIn) {
    const redact = redactIn || redactorForConfig(cfg);
    const url = buildUrl(cfg.base, pathName, { api_key: cfg.key, language: cfg.language, ...params });
    const requestOptions = buildRequestOptions(cfg, method, url.toString());
    let lastError = null;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      applyLimits();
      let response;
      try {
        response = await limiter.run(() => Promise.resolve().then(() => request(requestOptions)));
      } catch (err) {
        const mapped = normalizeRequestError(err, redact);
        if (mapped.code === 'timeout' && attempt < maxRetries) {
          const delay = retryBackoffMs * 2 ** attempt;
          log('warn', `${method} ${pathName} 超时，${delay}ms 后重试（${attempt + 1}/${maxRetries}）`);
          lastError = mapped;
          if (delay > 0) await sleep(delay);
          continue;
        }
        log('warn', `${method} ${pathName} 失败（${mapped.code}）：${mapped.message}`);
        throw mapped;
      }

      if (!isObject(response) || !Number.isFinite(Number(response.status))) {
        const err = tmdbError('api', 'TMDB 请求实现返回了无效响应', { reason: 'bad_response', status: 502 });
        log('warn', `${method} ${pathName} 失败（${err.code}）：${err.message}`);
        throw err;
      }
      const status = Number(response.status);
      const resHeaders = normalizeResponseHeaders(response.headers);

      if (status === 429) {
        let waitMs = parseRetryAfter(resHeaders['retry-after'], Date.now());
        if (waitMs === null || !Number.isFinite(waitMs)) {
          const cooldown = Number(limiter.snapshot().options.cooldownMs) || DEFAULT_RETRY_AFTER_MS;
          waitMs = Math.min(Math.max(cooldown, 1000), MAX_RETRY_AFTER_MS);
        }
        waitMs = Math.min(Math.max(0, Math.round(waitMs)), MAX_RETRY_AFTER_MS);
        limiter.penalize(waitMs, 'tmdb 429');
        if (attempt < maxRetries) {
          log('warn', `${method} ${pathName} 返回 429，冷却 ${waitMs}ms 后重试（${attempt + 1}/${maxRetries}）`);
          lastError = tmdbError('api', 'TMDB 请求过于频繁（HTTP 429）', { reason: 'rate_limited', status: 429 });
          continue; // 冷却由 limiter 等待，无需额外 sleep
        }
        const err = tmdbError('api', `TMDB 请求过于频繁（HTTP 429），已重试 ${maxRetries} 次`, {
          reason: 'rate_limited',
          status: 429,
        });
        log('warn', `${method} ${pathName} 失败（${err.code}）：${err.message}`);
        throw err;
      }

      if (status === 401 || status === 403) {
        const err = tmdbError('invalid_key', `TMDB API Key 无效或无权限（HTTP ${status}），请检查设置中的 Key`, { status: 502 });
        log('warn', `${method} ${pathName} 失败（${err.code}）：${err.message}`);
        throw err;
      }
      if (status === 407) {
        const err = tmdbError('proxy_auth', 'TMDB 代理认证失败（HTTP 407），请检查代理用户名/密码', { status: 502 });
        log('warn', `${method} ${pathName} 失败（${err.code}）：${err.message}`);
        throw err;
      }
      if (status >= 500 && status <= 599) {
        const delay = retryBackoffMs * 2 ** attempt;
        if (attempt < maxRetries) {
          log('warn', `${method} ${pathName} 返回 HTTP ${status}，${delay}ms 后重试（${attempt + 1}/${maxRetries}）`);
          lastError = tmdbError('api', `TMDB 服务暂时不可用（HTTP ${status}）`, { reason: 'upstream_5xx', status: 502 });
          if (delay > 0) await sleep(delay);
          continue;
        }
        const err = tmdbError('api', `TMDB 服务暂时不可用（HTTP ${status}），已重试 ${maxRetries} 次`, {
          reason: 'upstream_5xx',
          status: 502,
        });
        log('warn', `${method} ${pathName} 失败（${err.code}）：${err.message}`);
        throw err;
      }
      if (status < 200 || status >= 300) {
        const err = tmdbError(
          'api',
          status === 404 ? 'TMDB 未找到请求的资源（HTTP 404）' : `TMDB 请求失败（HTTP ${status}）`,
          { reason: 'http_error', status: 502 },
        );
        log('warn', `${method} ${pathName} 失败（${err.code}）：${err.message}`);
        throw err;
      }

      // 2xx
      const payload = parsePayload(response.body);
      if (payload === PARSE_FAIL) {
        const err = tmdbError('api', 'TMDB 响应不是有效的 JSON', { reason: 'bad_json', status: 502 });
        log('warn', `${method} ${pathName} 失败（${err.code}）：${err.message}`);
        throw err;
      }
      if (isObject(payload) && payload.success === false) {
        const statusMessage = redact(compactError(firstString(payload.status_message, payload.statusMessage), 160));
        const err = tmdbError('api', `TMDB 返回业务错误${statusMessage ? `：${statusMessage}` : ''}`, {
          reason: 'api_error',
          status: 502,
        });
        log('warn', `${method} ${pathName} 失败（${err.code}）：${err.message}`);
        throw err;
      }
      return payload;
    }
    throw lastError || tmdbError('api', 'TMDB 请求失败', { status: 502 });
  }

  // ---------------- 搜索 ----------------
  async function searchInternal(cfg, options) {
    const { mediaType, query, year, allowNetwork = true } = options;
    const redact = redactorForConfig(cfg);
    const cacheKey = searchCacheKey(cfg.base, cfg.language, mediaType, query, year);
    const cached = await cacheGet(cacheKey);
    if (cached.hit && Array.isArray(cached.value)) {
      return { results: cached.value.map((item) => ({ ...item })) };
    }
    if (!allowNetwork) {
      throw tmdbError('api', 'TMDB 搜索结果未缓存（离线模式）', { reason: 'not_cached', status: 502 });
    }
    const params = { query };
    if (year !== null && year !== undefined) {
      if (mediaType === 'movie') params.year = year;
      else params.first_air_date_year = year;
    }
    const payload = await requestJson(cfg, 'GET', `search/${mediaType}`, params, redact);
    const rawResults = isObject(payload) && Array.isArray(payload.results) ? payload.results : [];
    const results = [];
    for (const raw of rawResults) {
      const item = normalizeSearchResult(mediaType, raw);
      if (item) results.push(item);
    }
    const ttl = results.length ? SEARCH_TTL_MS : EMPTY_SEARCH_TTL_MS;
    await cacheSet(cacheKey, results, ttl);
    return { results: results.map((item) => ({ ...item })) };
  }

  // ---------------- 详情 / 季 / 集 ----------------
  async function fetchDetails(cfg, options, redactIn) {
    const redact = redactIn || redactorForConfig(cfg);
    const mediaType = options.mediaType;
    const id = options.id;
    const allowNetwork = options.allowNetwork !== false;
    const seasonNo = toNonNegativeInt(options.season);
    const episodeNo = toNonNegativeInt(options.episode);

    const detailKey = detailsCacheKey(cfg.base, cfg.language, mediaType, id);
    let detail = null;
    const cachedDetail = await cacheGet(detailKey);
    if (cachedDetail.hit && isObject(cachedDetail.value)) {
      detail = cachedDetail.value;
    } else if (!allowNetwork) {
      throw tmdbError('api', 'TMDB 详情未缓存（离线模式）', { reason: 'not_cached', status: 502 });
    } else {
      const payload = await requestJson(cfg, 'GET', mediaType === 'tv' ? `tv/${id}` : `movie/${id}`, {}, redact);
      if (!isObject(payload)) {
        throw tmdbError('api', 'TMDB 详情响应无效', { reason: 'bad_payload', status: 502 });
      }
      detail = payload;
      await cacheSet(detailKey, detail, DETAILS_TTL_MS);
    }

    let seasonData = null;
    if (mediaType === 'tv' && seasonNo !== null) {
      const seasonKey = seasonCacheKey(cfg.base, cfg.language, id, seasonNo);
      try {
        const cachedSeason = await cacheGet(seasonKey);
        if (cachedSeason.hit && isObject(cachedSeason.value)) {
          seasonData = cachedSeason.value;
        } else if (allowNetwork) {
          const payload = await requestJson(cfg, 'GET', `tv/${id}/season/${seasonNo}`, {}, redact);
          if (isObject(payload)) {
            seasonData = normalizeSeasonPayload(payload);
            await cacheSet(seasonKey, seasonData, DETAILS_TTL_MS);
          }
        }
      } catch (err) {
        // 季/集标题获取失败不阻塞匹配与详情
        const safe = sanitizeError(err, redact);
        seasonData = null;
        log('warn', `TMDB 季信息获取失败（不阻塞，tv/${id} S${seasonNo}）：${safe.message}`);
      }
    }

    let episode = null;
    let episodeTitle = '';
    if (episodeNo !== null && seasonData && Array.isArray(seasonData.episodes)) {
      for (const ep of seasonData.episodes) {
        if (isObject(ep) && Number(ep.episode_number) === episodeNo) {
          episode = ep;
          break;
        }
      }
      if (episode) episodeTitle = firstString(episode.name);
    }

    let seasonYear = null;
    if (seasonData) {
      seasonYear = yearFromDate(seasonData.air_date);
      if (seasonYear === null && episode) seasonYear = yearFromDate(episode.air_date);
    }

    return buildMetadata(mediaType, detail, {
      seasonNo: mediaType === 'tv' ? seasonNo : null,
      episodeNo: mediaType === 'tv' ? episodeNo : null,
      episodeTitle,
      seasonYear,
    });
  }

  // ---------------- 公共 API ----------------
  function configure(settings) {
    configured = normalizeSettings(settings);
    applyLimits();
    return status();
  }

  async function testConnection(override) {
    const startedAt = now();
    const elapsed = () => Math.max(0, now() - startedAt);
    let redact = redactorForRaw('', '', '');
    try {
      const baseSettings = readSettingsObject();
      const overrideObj = isObject(override) ? (isObject(override.metadata) ? override.metadata : override) : {};

      // 合并覆盖项（不落盘）：先应用显式值，再应用 clear*（clear 优先）
      let key = baseSettings.key;
      let baseRaw = baseSettings.base;
      let proxyRaw = baseSettings.proxy;
      let language = baseSettings.language;
      if (typeof overrideObj.tmdbKey === 'string' && overrideObj.tmdbKey.trim() !== '') key = overrideObj.tmdbKey.trim();
      if (overrideObj.clearTmdbKey === true) key = '';
      if (typeof overrideObj.tmdbBase === 'string') baseRaw = overrideObj.tmdbBase.trim();
      if (typeof overrideObj.tmdbProxy === 'string' && overrideObj.tmdbProxy.trim() !== '') proxyRaw = overrideObj.tmdbProxy.trim();
      if (overrideObj.clearTmdbProxy === true) proxyRaw = '';
      if (typeof overrideObj.language === 'string' && overrideObj.language.trim() !== '') language = overrideObj.language.trim();

      redact = redactorForRaw(key, baseRaw, proxyRaw);

      const failResult = (err) => {
        const safe = sanitizeError(err, redact);
        const message = safe.message;
        const error = { code: safe.code, message };
        if (safe.reason) error.reason = safe.reason;
        return { ok: false, latencyMs: elapsed(), message, error };
      };

      let baseInfo;
      try {
        baseInfo = parseBase(baseRaw);
      } catch (err) {
        return failResult(err);
      }
      let proxyInfo;
      try {
        proxyInfo = parseProxy(proxyRaw);
      } catch (err) {
        return failResult(err);
      }
      if (!key) {
        const message = '未配置 TMDB API Key';
        return {
          ok: false,
          latencyMs: elapsed(),
          message,
          error: { code: 'bad_config', reason: 'missing_key', message },
        };
      }

      const cfg = {
        enabled: true,
        key,
        base: baseInfo.base,
        baseUrl: baseInfo.url,
        rawBase: baseRaw,
        proxy: proxyInfo,
        rawProxy: proxyRaw,
        language,
      };
      try {
        await requestJson(cfg, 'GET', 'configuration', {}, redact);
      } catch (err) {
        return failResult(err);
      }
      return { ok: true, latencyMs: elapsed(), message: '连接成功' };
    } catch (err) {
      const safe = sanitizeError(err, redact);
      const error = { code: safe.code, message: safe.message };
      if (safe.reason) error.reason = safe.reason;
      return { ok: false, latencyMs: elapsed(), message: safe.message, error };
    }
  }

  async function search(args = {}) {
    const mediaType = normalizeMediaType(args && args.mediaType);
    if (!mediaType) {
      throw badConfig('媒体类型无效（仅支持 movie 或 tv）', 'invalid_args');
    }
    const query = typeof (args && args.query) === 'string' ? args.query.trim() : '';
    if (!query) return { results: [] };
    const year = toYear(args && args.year);

    const settings = readSettingsObject();
    const redact = redactorForRaw(settings.key, settings.base, settings.proxy);
    try {
      const cfg = currentConfig();
      assertReady(cfg);
      return await searchInternal(cfg, { mediaType, query, year, allowNetwork: true });
    } catch (err) {
      throw sanitizeError(err, redact);
    }
  }

  async function details(args = {}) {
    const mediaType = normalizeMediaType(args && args.mediaType);
    if (!mediaType) {
      throw badConfig('媒体类型无效（仅支持 movie 或 tv）', 'invalid_args');
    }
    const idText = args && args.id !== undefined && args.id !== null ? String(args.id).trim() : '';
    if (!/^\d+$/.test(idText) || Number(idText) <= 0) {
      throw badConfig('TMDB 条目 ID 无效（需为正整数）', 'invalid_args');
    }
    const id = Number(idText);
    const season = toNonNegativeInt(args && args.season);
    const episode = toNonNegativeInt(args && args.episode);

    const settings = readSettingsObject();
    const redact = redactorForRaw(settings.key, settings.base, settings.proxy);
    try {
      const cfg = currentConfig();
      assertReady(cfg);
      return await fetchDetails(cfg, { mediaType, id, season, episode, allowNetwork: true }, redact);
    } catch (err) {
      throw sanitizeError(err, redact);
    }
  }

  async function match(args = {}) {
    const settings = readSettingsObject();
    const redact = redactorForRaw(settings.key, settings.base, settings.proxy);
    const failure = (reason, error) => {
      const out = { matched: false, metadata: null, candidates: [], reason, ambiguous: false };
      if (error) out.error = error;
      return out;
    };

    try {
      const mediaType = normalizeMediaType(args && args.mediaType);
      if (!mediaType) {
        return failure('bad_config', { code: 'bad_config', reason: 'invalid_args', message: '媒体类型无效（仅支持 movie 或 tv）' });
      }
      const rawTitle = args && args.title;
      const title = typeof rawTitle === 'string' ? rawTitle.trim() : typeof rawTitle === 'number' ? String(rawTitle) : '';
      if (!title) return failure('no_title');
      const year = toYear(args && args.year);
      const seasonNo = toNonNegativeInt(args && args.season);
      const episodeNo = toNonNegativeInt(args && args.episode);
      const allowNetwork = !(args && args.allowNetwork === false);

      let cfg;
      try {
        cfg = currentConfig();
      } catch (err) {
        const safe = sanitizeError(err, redact);
        return failure('bad_config', publicError(safe));
      }
      if (!cfg.enabled) {
        return failure('disabled', { code: 'bad_config', reason: 'disabled', message: 'TMDB 未启用，请先在设置中开启 TMDB' });
      }
      if (!cfg.key) {
        return failure('not_configured', { code: 'bad_config', reason: 'missing_key', message: '未配置 TMDB API Key' });
      }

      let results = [];
      try {
        const searchResult = await searchInternal(cfg, { mediaType, query: title, year, allowNetwork });
        results = Array.isArray(searchResult.results) ? searchResult.results : [];
      } catch (err) {
        const safe = sanitizeError(err, redact);
        const reason = safe.reason === 'not_cached' ? 'not_cached' : safe.code === 'bad_config' ? 'bad_config' : safe.code;
        return failure(reason, publicError(safe));
      }
      if (!results.length) return failure('no_results');

      const scored = results.map((item) => ({ ...item, ...scoreCandidate(title, year, item) }));
      scored.sort(compareScoredCandidates);
      const candidates = scored.map((item) => ({
        id: item.id,
        mediaType: item.mediaType,
        title: item.title,
        originalTitle: item.originalTitle,
        year: item.year,
        popularity: item.popularity,
        score: item.score,
      }));
      const top = scored[0];
      const second = scored[1];

      if (top.score < MIN_MATCH_SCORE) {
        return { matched: false, metadata: null, candidates, reason: 'no_match', ambiguous: false };
      }
      if (second && top.score - second.score < AMBIGUITY_GAP) {
        log('info', `TMDB 匹配存在歧义（${mediaType} ${title}）：${top.title} ${top.year === null ? '?' : top.year}(${top.score}) / ${second.title} ${second.year === null ? '?' : second.year}(${second.score})`);
        return { matched: false, metadata: null, candidates, reason: 'ambiguous', ambiguous: true };
      }

      let metadata;
      try {
        metadata = await fetchDetails(
          cfg,
          { mediaType, id: top.id, season: seasonNo, episode: episodeNo, allowNetwork },
          redact,
        );
      } catch (err) {
        const safe = sanitizeError(err, redact);
        const reason = safe.reason === 'not_cached' ? 'not_cached' : safe.code === 'bad_config' ? 'bad_config' : safe.code;
        return { matched: false, metadata: null, candidates, reason, ambiguous: false, error: publicError(safe) };
      }
      return { matched: true, metadata, candidates, reason: 'ok', ambiguous: false };
    } catch (err) {
      const safe = sanitizeError(err, redact);
      return failure(safe.code === 'bad_config' ? 'bad_config' : safe.code, publicError(safe));
    }
  }

  function status() {
    let settings;
    try {
      settings = readSettingsObject();
    } catch {
      settings = normalizeSettings(null);
    }
    let baseDisplay = DEFAULT_TMDB_BASE;
    let baseValid = true;
    try {
      const info = parseBase(settings.base);
      const pathname = info.url.pathname && info.url.pathname !== '/' ? info.url.pathname.replace(/\/+$/, '') : '';
      baseDisplay = `${info.url.protocol}//${info.url.host}${pathname}`;
    } catch {
      baseValid = false;
      baseDisplay = '';
    }
    let proxyDisplay = '';
    let proxyValid = true;
    try {
      const info = parseProxy(settings.proxy);
      proxyDisplay = info ? info.display : '';
    } catch {
      proxyValid = false;
      proxyDisplay = '';
    }
    return {
      enabled: settings.enabled,
      keyConfigured: Boolean(settings.key),
      base: baseDisplay,
      baseValid,
      proxyConfigured: Boolean(settings.proxy),
      proxy: proxyDisplay,
      proxyValid,
      language: settings.language,
      cache: { entries: cache.size, loaded: cacheLoaded, file: cachePath },
      limiter: limiter.snapshot(),
    };
  }

  return {
    configure,
    testConnection,
    search,
    match,
    details,
    clearCache,
    status,
  };
}

module.exports = {
  createTmdb,
  defaultRequest,
  parseRetryAfter,
  TmdbError,
  DEFAULT_TMDB_BASE,
  DEFAULT_LANGUAGE,
  DEFAULT_TMDB_TIMEOUT_MS,
  TMDB_TIMEOUT_MS: DEFAULT_TMDB_TIMEOUT_MS,
  MAX_RESPONSE_BYTES,
  MAX_CACHE_ENTRIES,
  SEARCH_TTL_MS,
  EMPTY_SEARCH_TTL_MS,
  DETAILS_TTL_MS,
};
