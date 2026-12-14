'use strict';

/**
 * TMDB 客户端测试（backend/lib/organize/tmdb.js）
 *
 * 全部离线：使用本地假 TMDB HTTP/HTTPS 服务器、本地假 HTTP 代理（含 CONNECT 隧道）、
 * 注入 request / now / sleep 等方式，不访问真实 TMDB，不访问外网。
 *
 * 运行：node --test backend/tests/organize-tmdb.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { RateLimiter } = require('../lib/ratelimit');
const {
  createTmdb,
  parseRetryAfter,
  DEFAULT_TMDB_BASE,
  SEARCH_TTL_MS,
  EMPTY_SEARCH_TTL_MS,
  DETAILS_TTL_MS,
  MAX_CACHE_ENTRIES,
} = require('../lib/organize/tmdb');

// ---------------------------------------------------------------------------
// 常量 / 测试 TLS 证书（本地测试根 CA 签发；leaf: CN=localhost，SAN 含 IP:127.0.0.1；仅用于本地测试）
// ---------------------------------------------------------------------------

const T0 = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

// 默认使用零间隔的限流参数，避免默认 400ms minInterval 拖慢测试；限流专项测试会单独指定。
const FAST_LIMITS = { concurrency: 4, minIntervalMs: 0, maxPerMinute: 2000, cooldownMs: 10000 };

// 测试 TLS 夹具：本地自签测试根 CA（BasicConstraints=CA:TRUE，仅测试用）+ 由该 CA 签发的 localhost 叶证书
// （CA:FALSE，EKU=serverAuth，SAN=DNS:localhost,IP:127.0.0.1）。客户端通过 tlsOptions.ca 仅信任 TLS_CA，
// 生产代码仍保持 rejectUnauthorized=true 的严格链校验与主机名校验；不传 CA 时必须握手失败。
const TLS_CA = `-----BEGIN CERTIFICATE-----
MIIDMTCCAhmgAwIBAgIUVGtiXMS6D7K6Sn9Vt3XUwedcI2UwDQYJKoZIhvcNAQEL
BQAwIDEeMBwGA1UEAwwVMTE1IFRNREIgVGVzdCBSb290IENBMB4XDTI2MTIxNDE0
NDU0NloXDTM2MTIxMTE0NDU0NlowIDEeMBwGA1UEAwwVMTE1IFRNREIgVGVzdCBS
b290IENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAg8SoVpk5CMnA
up285erqhUeP/8apENDCMxBj5yvl+pA13OkHGu/BhwM0UVDFfT6kLBTE13pWRRB0
t6Bgv7yvJb2aUZnzU9iTGOHp1Vujy3nju6iIL0q21jJSZtO+fGMhY83CghhVJ6r3
ySAjUtiXAGuZI3WiXYOGtkABJeEoNFwDQWU25TOIT2ZmrKW11p6lc8tlKuhYvTYQ
FHzFHi7C5LCT6TTZ8ydnnQ5s+5n4ue++fDsqiYEpG9f8E6k0JuO1KJX9dH5aWx+K
LHmFhzx6QYVWMO3TN4eqRYsdJXCrT/Vi1Il26W8oR0izTcW/oB/qVKNdECNlMqsD
lfBSduYRvQIDAQABo2MwYTAPBgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB/wQEAwIB
BjAdBgNVHQ4EFgQU2NfzABGProxPsgAERTdB8IL0kQMwHwYDVR0jBBgwFoAU2Nfz
ABGProxPsgAERTdB8IL0kQMwDQYJKoZIhvcNAQELBQADggEBAC+UB+crYmXwymvm
UYAeKAXkGKdrkU47g1+QzdO0HGgL8siI2lVPiQe8BmG0DnzNcNoZRZ8wFpNH/8UZ
Z4RmcRwHsjtIMRb2JAOLZQSpSpkVoDOHENBrLiBQadkz4ctP3u6xhcrlLUKlQJWf
TGpIBGGXxNI/pZk6MzWZzCQ2sUoLyDt/Yb89pMin0fd9dXMGsHSvtFqEW9XYVgtA
jkQipQRzwuiVwzy5RUciRb+01pURWTPjyh8hUibab/xsY2SB2ooCZt2BcpTSLiIi
oAWtoEcnCBF4SdYhqWDFAfvf61/i8Ad564iNbEeOFpc+RpHbequptD3eQKwIgKMo
DOMlXUE=
-----END CERTIFICATE-----`;

const TLS_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC99a1ZI1LUTl/l
WsFK4v1ICVG2wX91Kznn0zWfWM5e4EY1Iy7Yss05M/UorrDpt0gHtdPB/k2hjpUI
Vq92fjShzwK92YHU9ovHCS3+A6FpFMSs2WqPDUFYID2VeD/cTxRGJkp84kyoMQyD
gws+sjE/N5AgDKp7jvuhttHn/cjJxXQJRUQaSLuqJWIqDrEWEL8i/Ah6rz0cRt1m
7m0NIDizGyzSoW3MWvRT0jbfGAsO9Dt1FjA67UVpVBavxY2iyWPq2f4yx9cwBx+v
r9vzl4EkIVaS/HfJ9Qb4U05iNFC7u21OuU+fmLDe/Ognsh1eRMHtnzBYLOS23oXg
tkH0Tx/vAgMBAAECggEAEdg85xVC6C/OoWCTrOHC8lvxwa3Ot+aOI4F7VZNFm7MM
1VwPQAsX7Uo8uwwiEWqGyTajBGPLziPzSxu9ku+LKTIlq0j+AdABVHq/x892f8UU
Lrqj4HlZzJoGvv5TXXJOUMKzF6U4l0o4Rzhtu3+I0cv57ZDTCRVm/QuMD3OPQ6jv
e2E8Ux6/tXiBXnQaXv4ells/W4D+9zhGRytHvJiRFzbwUKElIPalp1pdaJqpDc+r
2dHWZhk/+ftIOth1GjM/WhPzihEfkaBo/3+5+dEdi2iwffQuS6GVRerPaVlMkMEd
j8qDmRXXzT0CPF557y5ZWCOOPf0Sb5tgmpqONiq1eQKBgQD/VgqArY1USKgktsyf
gYUDLvalRUCu8KEe7b2RJDxMghYgJbpX9ZeM2tcy4/1cxJkKYbOv5ulfK+MWJAvb
sFnz60BERPw6Z8JDi7uJkDuiSC7haWZZmEk+No0VWEeWm9y8laW671L7Hv/dPbKg
DeSBoW37npXSegFTbWjIWGoA1wKBgQC+dB6lOKsRtm62ud2XyEuMh6Tt1TeQeCYB
ByD6hO9pjLpN9NdgmVXJ+wHDApte6VX8uWoEv7o2e9hobuwISR6O5rN18QLejgNs
5DMh8XY38p7Rx9Hca0RqSE9DfXOkxRa1gj9Ua1o8Q7pzNPuBfIY8Pm7F7X4FbEvR
QMtp/FO+qQKBgQDGZim1AKWfRvF3zZ5DllUvOw+lLaFsDUd0i9BPdfNwk2fzxLz9
WbRPWz/5qBOXQJ+V5ILFfEv7ilNiQdIA+w96K2J9aYj/LN5Ss8Gdyze7ChF7TvWb
Smwm7iZD3puJmEQ1OKZVEV7OB7FSTH1+Ri022KNn7zqFGA3tsEbJ3YFIcwKBgEU/
iWj/usu87nKIEDdA/59ALsq/LO3dkcvr4KTWMwrIvXDc5nbcKeI/3vsd9opDAx3Z
+N9zKuzmiOAn/LBijbbd0UC/+hAbyMkODD16Q0bCc9bI9dhUNFMEqbVbZvHxK3mh
uw8h3XRuF9wN1qjVMyWyeaqD2L92CfcyvQNzWKvJAoGBAOAruhhXomU6/KVhtiJ5
i91tFJjhkNRI7CUE3tkToGyqEAYeLLC6dEWTcAxON8ZsBiA9DM3bO14JZf8QLpPx
O6UKhDCxtx1zokM+cGDLjfWRwt1xknRf1DI8qxOOJNC332mB2kR1cNfbWX8jYsgP
EnMpfyXiY4c8lW1NlMC1OrI7
-----END PRIVATE KEY-----`;

const TLS_CERT = `-----BEGIN CERTIFICATE-----
MIIDVTCCAj2gAwIBAgIUcXx5PhQdVtY8iOsMdxxG4OYFtpkwDQYJKoZIhvcNAQEL
BQAwIDEeMBwGA1UEAwwVMTE1IFRNREIgVGVzdCBSb290IENBMB4XDTI2MTIxNDE0
NDU0NloXDTM2MTIxMTE0NDU0NlowFDESMBAGA1UEAwwJbG9jYWxob3N0MIIBIjAN
BgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvfWtWSNS1E5f5VrBSuL9SAlRtsF/
dSs559M1n1jOXuBGNSMu2LLNOTP1KK6w6bdIB7XTwf5NoY6VCFavdn40oc8CvdmB
1PaLxwkt/gOhaRTErNlqjw1BWCA9lXg/3E8URiZKfOJMqDEMg4MLPrIxPzeQIAyq
e477obbR5/3IycV0CUVEGki7qiViKg6xFhC/IvwIeq89HEbdZu5tDSA4sxss0qFt
zFr0U9I23xgLDvQ7dRYwOu1FaVQWr8WNoslj6tn+MsfXMAcfr6/b85eBJCFWkvx3
yfUG+FNOYjRQu7ttTrlPn5iw3vzoJ7IdXkTB7Z8wWCzktt6F4LZB9E8f7wIDAQAB
o4GSMIGPMAwGA1UdEwEB/wQCMAAwDgYDVR0PAQH/BAQDAgWgMBMGA1UdJQQMMAoG
CCsGAQUFBwMBMBoGA1UdEQQTMBGCCWxvY2FsaG9zdIcEfwAAATAdBgNVHQ4EFgQU
YjMzRPUg1nVOhncTTck3hrskEQkwHwYDVR0jBBgwFoAU2NfzABGProxPsgAERTdB
8IL0kQMwDQYJKoZIhvcNAQELBQADggEBAA2YtQa0xNY6qFdXx/87nj0Hra+a4fKb
Kq1+LEv1x4SJ0MqmZg+ZlnSfYnO320MlWdBE+KIKdnTlCViQvAyR2+LgE4dee6Th
5g22bfaO29yAHtA9fjm7nH/1kYe4EIC61opjWg6wro3fNi9U+j4aTGK3bkYiwtj0
BQ4VuCfkeVMC6kDcpmwqYFZl5xKKplhWVpS17GW3XUYTHCZspT4xnTc+nqfka8Et
zBfj4qXjALm+RMOauGW7n2WisO6cN/nytlIJGlJzxIphGAb261ktTJpmptrXWOV9
RdmHAxyilPsCf85nuLoLHXzDr4EeMvPJFyp6Q/VjMZ0XUBCksz73PDs=
-----END CERTIFICATE-----`;

// ---------------------------------------------------------------------------
// 通用工具
// ---------------------------------------------------------------------------

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '115-tmdb-test-'));
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });
  return dir;
}

function makeLogger() {
  const logs = { info: [], warn: [], error: [], all: [] };
  const push = (level) => (message) => {
    logs[level].push(message);
    logs.all.push(message);
  };
  return { logs, info: push('info'), warn: push('warn'), error: push('error'), log: (m) => logs.all.push(m) };
}

function settingsWith(overrides = {}) {
  return {
    metadata: {
      tmdbEnabled: true,
      tmdbKey: 'test-key',
      tmdbBase: 'http://127.0.0.1:1',
      tmdbProxy: '',
      language: 'zh-CN',
      ...overrides,
    },
  };
}

/**
 * 创建被测实例：默认零间隔限流 + 固定时钟 + 临时数据目录。
 * 注意：注入 dataDir 时不会自动 mkdir，用于验证目录自动创建。
 */
function createTestTmdb(t, options = {}) {
  const dataDir = options.dataDir || tempDir(t);
  const logger = options.logger || makeLogger();
  const settings = options.settings || settingsWith();
  const getSettings = options.getSettings || (() => settings);
  const tmdb = createTmdb({
    getSettings,
    getLimits: options.getLimits || (() => FAST_LIMITS),
    logger,
    dataDir,
    now: options.now || (() => T0),
    request: options.request,
    timeoutMs: options.timeoutMs,
    retryBackoffMs: options.retryBackoffMs,
    maxRetries: options.maxRetries,
    sleep: options.sleep,
    tlsOptions: options.tlsOptions,
  });
  return { tmdb, dataDir, logger, settings, getSettings };
}

function sendJson(res, status, payload, headers = {}) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

/** 启动本地 HTTP / HTTPS 服务器；跟踪 socket 以便关闭时强制断开（超时/挂起场景） */
async function startServer(handler, options = {}) {
  const sockets = new Set();
  const track = (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  };
  const server = options.tls
    ? https.createServer({ key: TLS_KEY, cert: TLS_CERT, ...options.tls }, handler)
    : http.createServer(handler);
  server.on('connection', track);
  if (options.tls) server.on('secureConnection', track);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  return {
    server,
    port,
    url: `${options.tls ? 'https' : 'http'}://127.0.0.1:${port}`,
    async close() {
      for (const socket of sockets) {
        try {
          socket.destroy();
        } catch {
          /* ignore */
        }
      }
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

/**
 * 假 TMDB 服务器。routes 以 pathname 为键；值可以是 JSON 对象（200）或 (req, res, entry) 函数。
 * 默认对未匹配路径返回 404。
 */
async function makeTmdbServer(routes, options = {}) {
  const state = { requests: [], routeCalls: {} };
  const handler = (req, res) => {
    let parsed = null;
    try {
      parsed = new URL(req.url, 'http://placeholder');
    } catch {
      parsed = null;
    }
    const pathName = parsed ? parsed.pathname : String(req.url || '').split('?')[0];
    const entry = {
      method: req.method,
      path: pathName,
      query: parsed ? Object.fromEntries(parsed.searchParams) : {},
      headers: req.headers,
    };
    state.requests.push(entry);
    state.routeCalls[pathName] = (state.routeCalls[pathName] || 0) + 1;
    const route = routes[pathName];
    if (route === undefined) {
      sendJson(res, 404, { status_message: 'Not found' });
      return;
    }
    if (typeof route === 'function') {
      route(req, res, entry, state.routeCalls[pathName]);
      return;
    }
    sendJson(res, 200, route);
  };
  const srv = await startServer(handler, options);
  return { ...srv, state };
}

/**
 * 假 HTTP 代理：
 * - 普通请求（目标 http）：要求绝对 URI；校验 Proxy-Authorization；记录后转发到目标
 * - CONNECT（目标 https）：校验 Proxy-Authorization；返回 200 后建立 TCP 隧道
 */
async function makeProxy(options = {}) {
  const seen = { requests: [], connects: [] };
  const sockets = new Set();
  const track = (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  };
  const expectAuth = options.authHeader || '';
  const rejectAuth = (headers) => expectAuth && headers['proxy-authorization'] !== expectAuth;
  const proxy = http.createServer((req, res) => {
    seen.requests.push({ method: req.method, url: req.url, headers: req.headers });
    if (rejectAuth(req.headers)) {
      res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="tmdb-test"', 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'proxy auth required' }));
      return;
    }
    let target;
    try {
      target = new URL(req.url);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end('{}');
      return;
    }
    const headers = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (key === 'proxy-authorization' || key === 'proxy-connection') continue;
      headers[key] = value;
    }
    const upstream = http.request(
      {
        hostname: target.hostname,
        port: Number(target.port) || 80,
        path: `${target.pathname}${target.search}`,
        method: req.method,
        headers,
        agent: false,
      },
      (upRes) => {
        res.writeHead(upRes.statusCode || 502, upRes.headers);
        upRes.pipe(res);
      },
    );
    upstream.on('error', () => {
      try {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end('{}');
      } catch {
        /* ignore */
      }
    });
    req.pipe(upstream);
    req.on('error', () => upstream.destroy());
  });
  proxy.on('connect', (req, clientSocket, head) => {
    seen.connects.push({ url: req.url, headers: req.headers });
    track(clientSocket);
    if (rejectAuth(req.headers)) {
      clientSocket.write(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="tmdb-test"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n',
      );
      clientSocket.end();
      return;
    }
    const idx = req.url.lastIndexOf(':');
    const host = req.url.slice(0, idx).replace(/^\[|\]$/g, '');
    const port = Number(req.url.slice(idx + 1));
    const upstream = net.connect(port, host, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    track(upstream);
    upstream.on('error', () => {
      try {
        clientSocket.destroy();
      } catch {
        /* ignore */
      }
    });
    clientSocket.on('error', () => {
      try {
        upstream.destroy();
      } catch {
        /* ignore */
      }
    });
    clientSocket.on('close', () => {
      try {
        upstream.destroy();
      } catch {
        /* ignore */
      }
    });
  });
  proxy.on('connection', track);
  await new Promise((resolve, reject) => {
    proxy.once('error', reject);
    proxy.listen(0, '127.0.0.1', resolve);
  });
  const port = proxy.address().port;
  return {
    proxy,
    port,
    url: `http://127.0.0.1:${port}`,
    seen,
    authHeader: expectAuth,
    async close() {
      for (const socket of sockets) {
        try {
          socket.destroy();
        } catch {
          /* ignore */
        }
      }
      await new Promise((resolve) => proxy.close(() => resolve()));
    },
  };
}

async function getClosedPort() {
  const srv = net.createServer();
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  await new Promise((resolve) => srv.close(() => resolve()));
  return port;
}

function basic(user, pass) {
  return `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;
}

function readCacheFile(dataDir) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, 'tmdb-cache.json'), 'utf8'));
}

function expectError(code, checks = {}) {
  return (err) => {
    assert.equal(err && err.code, code, `期望错误码 ${code}，实际 ${err && err.code}：${err && err.message}`);
    if (checks.reason !== undefined) assert.equal(err.reason, checks.reason);
    if (checks.status !== undefined) assert.equal(err.status, checks.status);
    return true;
  };
}

function assertNoSecret(text, secrets, where) {
  for (const secret of secrets) {
    if (!secret) continue;
    assert.ok(!String(text).includes(secret), `${where} 不应包含敏感值 ${secret.slice(0, 6)}…`);
  }
}

// ---------------------------------------------------------------------------
// 固定测试数据
// ---------------------------------------------------------------------------

const MOVIE_DETAIL = {
  id: 1,
  title: '流浪地球',
  original_title: 'The Wandering Earth',
  release_date: '2019-02-05',
  overview: '太阳即将毁灭，人类启动流浪地球计划。',
  genres: [
    { id: 28, name: '动作' },
    { id: 878, name: '科幻' },
  ],
  original_language: 'zh',
  production_countries: [{ iso_3166_1: 'CN', name: 'China' }],
  status: 'Released',
  vote_average: 7.9,
  imdb_id: 'tt7605074',
  runtime: 125,
};

const TV_DETAIL = {
  id: 100,
  name: '三体',
  original_name: '三体',
  first_air_date: '2023-01-15',
  genres: [
    { id: 18, name: '剧情' },
    { id: 878, name: '科幻' },
  ],
  original_language: 'zh',
  origin_country: ['CN'],
  production_countries: [{ iso_3166_1: 'CN' }],
  status: 'Returning Series',
  vote_average: 8.2,
  type: 'Scripted',
  external_ids: { imdb_id: 'tt20242042', tvdb_id: 12345 },
  seasons: [{ season_number: 1, air_date: '2023-01-15' }],
};

const TV_SEASON = {
  air_date: '2023-01-15',
  name: '第 1 季',
  episodes: [
    { episode_number: 1, name: '第1集', air_date: '2023-01-15' },
    { episode_number: 2, name: '第2集 红岸', air_date: '2023-01-15' },
  ],
};

const MOVIE_META_KEYS = [
  'mediaType',
  'title',
  'original_title',
  'year',
  'release_date',
  'first_air_date',
  'genre_ids',
  'original_language',
  'origin_country',
  'production_countries',
  'status',
  'vote_average',
  'type',
  'tmdbid',
  'imdbid',
  'episode_title',
  'season_year',
  'raw',
].sort();

function expectedMovieMetadata() {
  return {
    mediaType: 'movie',
    title: '流浪地球',
    original_title: 'The Wandering Earth',
    year: 2019,
    release_date: '2019-02-05',
    first_air_date: '',
    genre_ids: [28, 878],
    original_language: 'zh',
    origin_country: [],
    production_countries: ['CN'],
    status: 'Released',
    vote_average: 7.9,
    type: '',
    tmdbid: '1',
    imdbid: 'tt7605074',
    episode_title: '',
    season_year: null,
    raw: MOVIE_DETAIL,
  };
}

// ---------------------------------------------------------------------------
// 1. 导出与 testConnection
// ---------------------------------------------------------------------------

test('导出与 testConnection：无 Key/override/clear 优先/不落盘/不写缓存/尾斜杠 base', async (t) => {
  const first = await makeTmdbServer({
    '/configuration': { images: { base_url: 'http://image.tmdb.org/t/p/' } },
  });
  t.after(() => first.close());
  const second = await makeTmdbServer({
    '/configuration': { images: { base_url: 'http://image2.tmdb.org/t/p/' } },
  });
  t.after(() => second.close());
  const closedPort = await getClosedPort();

  const settings = settingsWith({ tmdbKey: '', tmdbBase: first.url });
  const { tmdb, dataDir, logger } = createTestTmdb(t, { settings });

  // 1) 无 Key：直接返回配置错误，不发请求
  const noKey = await tmdb.testConnection();
  assert.equal(noKey.ok, false);
  assert.equal(noKey.error.code, 'bad_config');
  assert.equal(noKey.error.reason, 'missing_key');
  assert.equal(noKey.message, '未配置 TMDB API Key');
  assert.equal(noKey.error.message, noKey.message);
  assert.equal(typeof noKey.latencyMs, 'number');
  assert.equal(first.state.requests.length, 0);

  // 2) override 提供 Key：成功，且请求参数正确
  const ok = await tmdb.testConnection({ tmdbKey: 'override-key' });
  assert.deepEqual(
    { ok: ok.ok, message: ok.message, hasError: ok.error !== undefined },
    { ok: true, message: '连接成功', hasError: false },
  );
  assert.equal(typeof ok.latencyMs, 'number');
  assert.equal(first.state.requests.length, 1);
  let req = first.state.requests[0];
  assert.equal(req.method, 'GET');
  assert.equal(req.path, '/configuration');
  assert.equal(req.query.api_key, 'override-key');
  assert.equal(req.query.language, 'zh-CN');

  // 3) 不落盘：缓存文件不存在，settings 仍无 Key，再次调用仍报 missing_key
  assert.equal(fs.existsSync(path.join(dataDir, 'tmdb-cache.json')), false);
  assert.deepEqual(settings.metadata, {
    tmdbEnabled: true,
    tmdbKey: '',
    tmdbBase: first.url,
    tmdbProxy: '',
    language: 'zh-CN',
  });
  const again = await tmdb.testConnection();
  assert.equal(again.ok, false);
  assert.equal(again.error.reason, 'missing_key');
  assert.equal(first.state.requests.length, 1);

  // 4) override tmdbBase（带尾斜杠）→ 命中第二个服务器
  const overrideBase = await tmdb.testConnection({ tmdbKey: 'k2', tmdbBase: `${second.url}/` });
  assert.equal(overrideBase.ok, true);
  assert.equal(second.state.requests.length, 1);
  assert.equal(second.state.requests[0].path, '/configuration');
  assert.equal(second.state.requests[0].query.api_key, 'k2');
  assert.equal(first.state.requests.length, 1);
  // 空白 Key override 不覆盖；clearTmdbKey 优先于 override 的 Key
  const cleared = await tmdb.testConnection({ tmdbKey: 'should-not-use', clearTmdbKey: true });
  assert.equal(cleared.ok, false);
  assert.equal(cleared.error.reason, 'missing_key');
  assert.equal(second.state.requests.length, 1);

  // 5) clearTmdbProxy / clearTmdbKey：settings 里带 Key 与不可达代理时，clear 后直连成功
  const settings2 = settingsWith({ tmdbKey: 'saved-key', tmdbBase: first.url, tmdbProxy: `http://user:pass@127.0.0.1:${closedPort}` });
  const secondTmdb = createTestTmdb(t, { settings: settings2, logger }).tmdb;
  const viaBadProxy = await secondTmdb.testConnection();
  assert.equal(viaBadProxy.ok, false);
  assert.equal(viaBadProxy.error.code, 'proxy_unreachable');
  const direct = await secondTmdb.testConnection({ clearTmdbProxy: true });
  assert.equal(direct.ok, true);
  assert.equal(first.state.requests.length, 2);
  assert.equal(first.state.requests[1].query.api_key, 'saved-key');
  // clearTmdbKey 优先于 settings 的 Key（clear 时缺 Key 直接失败，不发起请求）
  const clearedKey = await secondTmdb.testConnection({ clearTmdbKey: true, clearTmdbProxy: true });
  assert.equal(clearedKey.ok, false);
  assert.equal(clearedKey.error.reason, 'missing_key');
  assert.equal(first.state.requests.length, 2);
  // logger 不应包含 Key
  assertNoSecret(logger.logs.all.join('\n'), ['override-key', 'saved-key', 'should-not-use', 'k2'], '日志');
});

// ---------------------------------------------------------------------------
// 2. search 归一化 + 缓存
// ---------------------------------------------------------------------------

test('search：movie/tv 归一化、请求参数、缓存命中、缓存 key 组成、base 路径', async (t) => {
  const movieResults = [
    { id: 1, title: '流浪地球', original_title: 'The Wandering Earth', release_date: '2019-02-05', popularity: 12.345, overview: 'x' },
    { id: 2, title: '流浪地球2', original_title: 'The Wandering Earth II', release_date: '2023-01-22', popularity: 20 },
    { id: 3 }, // 无 id → 忽略
    { id: 4, title: '', original_title: '', release_date: '', popularity: 'abc' }, // 无标题 → 忽略
    { id: 5, title: '无年份', popularity: 'abc' }, // popularity 非法 → 0；无日期 → year null
  ];
  const srv = await makeTmdbServer({
    '/search/movie': { page: 1, results: movieResults },
    '/search/tv': { results: [{ id: 100, name: '三体', original_name: 'Three-Body', first_air_date: '2023-01-15', popularity: 55.5 }] },
    '/3/search/movie': { results: [{ id: 9, title: 'Path Movie', release_date: '2020-01-01', popularity: 1 }] },
  });
  t.after(() => srv.close());

  const settings = settingsWith({ tmdbBase: srv.url, tmdbKey: 'SEARCH_KEY_123' });
  const { tmdb, dataDir } = createTestTmdb(t, { settings });

  const res = await tmdb.search({ mediaType: 'movie', query: ' 流浪地球 ', year: 2019 });
  assert.deepEqual(res, {
    results: [
      { id: 1, mediaType: 'movie', title: '流浪地球', originalTitle: 'The Wandering Earth', year: 2019, popularity: 12.345 },
      { id: 2, mediaType: 'movie', title: '流浪地球2', originalTitle: 'The Wandering Earth II', year: 2023, popularity: 20 },
      { id: 5, mediaType: 'movie', title: '无年份', originalTitle: '', year: null, popularity: 0 },
    ],
  });
  // 结果对象字段固定为 7 个
  assert.deepEqual(Object.keys(res.results[0]).sort(), ['id', 'mediaType', 'originalTitle', 'popularity', 'title', 'year']);

  assert.equal(srv.state.requests.length, 1);
  let req = srv.state.requests[0];
  assert.equal(req.path, '/search/movie');
  assert.equal(req.query.api_key, 'SEARCH_KEY_123');
  assert.equal(req.query.language, 'zh-CN');
  assert.equal(req.query.query, '流浪地球'); // 已 trim
  assert.equal(req.query.year, '2019');

  // 缓存命中：同一查询不再请求
  const res2 = await tmdb.search({ mediaType: 'movie', query: '流浪地球', year: 2019 });
  assert.deepEqual(res2, res);
  assert.equal(srv.state.requests.length, 1);

  // 缓存 key 组成：['search', apiBase, language, type, query, year]；不含 Key / 代理
  const entries = readCacheFile(dataDir);
  assert.equal(entries.length, 1);
  const entry = entries[0];
  assert.equal(entry.key, JSON.stringify(['search', srv.url, 'zh-CN', 'movie', '流浪地球', '2019']));
  assert.equal(entry.expiresAt, T0 + SEARCH_TTL_MS);
  assert.deepEqual(entry.value, res.results);
  const rawCache = fs.readFileSync(path.join(dataDir, 'tmdb-cache.json'), 'utf8');
  assert.ok(!rawCache.includes('SEARCH_KEY_123'), '缓存文件不应包含 API Key');
  assert.ok(!rawCache.includes('api_key'), '缓存文件不应包含 api_key 字段');

  // year 不同 → 不同缓存 key（year 进入 key）；tv 用 first_air_date_year
  await tmdb.search({ mediaType: 'movie', query: '流浪地球', year: 2020 });
  assert.equal(srv.state.requests.length, 2);
  assert.equal(srv.state.requests[1].query.year, '2020');

  const tvRes = await tmdb.search({ mediaType: 'tv', query: '三体', year: 2023 });
  assert.deepEqual(tvRes, {
    results: [{ id: 100, mediaType: 'tv', title: '三体', originalTitle: 'Three-Body', year: 2023, popularity: 55.5 }],
  });
  req = srv.state.requests[2];
  assert.equal(req.path, '/search/tv');
  assert.equal(req.query.first_air_date_year, '2023');
  assert.equal(req.query.year, undefined);
  // tv 不带年份：不发送 first_air_date_year
  await tmdb.search({ mediaType: 'tv', query: '三体' });
  req = srv.state.requests[3];
  assert.equal(req.query.first_air_date_year, undefined);
  assert.equal(req.query.query, '三体');

  // base 带路径与尾斜杠：路径拼接保留 /3，缓存 key 用归一化后的 base
  const pathTmdb = createTestTmdb(t, {
    dataDir,
    settings: settingsWith({ tmdbBase: `${srv.url}/3/`, tmdbKey: 'path-key' }),
  }).tmdb;
  const pathRes = await pathTmdb.search({ mediaType: 'movie', query: 'Path Movie' });
  assert.deepEqual(pathRes.results, [
    { id: 9, mediaType: 'movie', title: 'Path Movie', originalTitle: '', year: 2020, popularity: 1 },
  ]);
  assert.equal(srv.state.requests[4].path, '/3/search/movie');
  const pathEntries = readCacheFile(dataDir);
  const pathEntry = pathEntries.find((item) => item.key.includes('Path Movie'));
  assert.deepEqual(JSON.parse(pathEntry.key), ['search', `${srv.url}/3`, 'zh-CN', 'movie', 'Path Movie', '']);

  // 非法输入
  await assert.rejects(() => tmdb.search({ mediaType: 'anime', query: 'x' }), expectError('bad_config', { reason: 'invalid_args', status: 400 }));
  assert.deepEqual(await tmdb.search({ mediaType: 'movie', query: '   ' }), { results: [] });
  assert.equal(srv.state.requests.length, 5, '空白查询不应发起请求');
});

// ---------------------------------------------------------------------------
// 3. match / details 归一化
// ---------------------------------------------------------------------------

test('match/details：评分、详情归一化、集标题、季年份、歧义、无结果、离线缓存', async (t) => {
  const searchMovie = (req, res, entry) => {
    const q = entry.query.query;
    if (q === '流浪地球') {
      sendJson(res, 200, {
        results: [{ id: 1, title: '流浪地球', original_title: 'The Wandering Earth', release_date: '2019-02-05', popularity: 12 }],
      });
    } else if (q === '同名电影') {
      sendJson(res, 200, {
        results: [
          { id: 60, title: '同名电影', original_title: '同名电影', release_date: '2023-05-01', popularity: 10 },
          { id: 61, title: '同名电影', original_title: '同名电影', release_date: '2024-05-01', popularity: 90 },
        ],
      });
    } else if (q === '不存在的电影') {
      sendJson(res, 200, {
        results: [{ id: 50, title: '别的电影', original_title: 'Other', release_date: '2010-01-01', popularity: 1 }],
      });
    } else {
      sendJson(res, 200, { results: [] });
    }
  };
  const searchTv = (req, res, entry) => {
    const q = entry.query.query;
    const year = entry.query.first_air_date_year;
    if (q === '三体') {
      if (year === '2023') {
        // 同标题同年份两条 → 歧义（按 popularity 排序）
        sendJson(res, 200, {
          results: [
            { id: 101, name: '三体', original_name: '三体', first_air_date: '2023-02-01', popularity: 40 },
            { id: 100, name: '三体', original_name: '三体', first_air_date: '2023-01-15', popularity: 50 },
          ],
        });
      } else {
        sendJson(res, 200, {
          results: [{ id: 100, name: '三体', original_name: '三体', first_air_date: '2023-01-15', popularity: 50 }],
        });
      }
    } else if (q === '同分剧') {
      sendJson(res, 200, {
        results: [
          { id: 302, name: '同分剧', original_name: '同分剧', first_air_date: '2022-01-01', popularity: 10 },
          { id: 301, name: '同分剧', original_name: '同分剧', first_air_date: '2022-01-01', popularity: 10 },
        ],
      });
    } else if (q === '失败的剧') {
      sendJson(res, 200, {
        results: [{ id: 200, name: '失败的剧', original_name: '失败的剧', first_air_date: '2024-03-01', popularity: 3 }],
      });
    } else {
      sendJson(res, 200, { results: [] });
    }
  };
  const srv = await makeTmdbServer({
    '/search/movie': searchMovie,
    '/search/tv': searchTv,
    '/movie/1': MOVIE_DETAIL,
    '/movie/60': {
      id: 60,
      title: '同名电影',
      original_title: '同名电影',
      release_date: '2023-05-01',
      genres: [{ id: 18 }],
      original_language: 'zh',
      status: 'Released',
      vote_average: 7.1,
    },
    '/tv/100': TV_DETAIL,
    '/tv/100/season/1': TV_SEASON,
    '/tv/200': {
      id: 200,
      name: '失败的剧',
      original_name: '失败的剧',
      first_air_date: '2024-03-01',
      genres: [{ id: 18 }],
      origin_country: ['CN'],
      status: 'Returning Series',
      vote_average: 6.5,
      type: 'Scripted',
      external_ids: { imdb_id: 'tt00000200' },
    },
    // /tv/200/season/1 故意缺失 → 404（不阻塞匹配）
  });
  t.after(() => srv.close());

  const settings = settingsWith({ tmdbBase: srv.url, tmdbKey: 'MATCH_KEY_1' });
  const { tmdb, dataDir } = createTestTmdb(t, { settings });

  // --- movie 匹配：搜索 → 评分 → 详情归一化 ---
  const movieMatch = await tmdb.match({ mediaType: 'movie', title: '流浪地球', year: 2019 });
  assert.equal(movieMatch.matched, true);
  assert.equal(movieMatch.reason, 'ok');
  assert.equal(movieMatch.ambiguous, false);
  assert.equal(movieMatch.candidates.length, 1);
  assert.deepEqual(movieMatch.candidates[0], {
    id: 1,
    mediaType: 'movie',
    title: '流浪地球',
    originalTitle: 'The Wandering Earth',
    year: 2019,
    popularity: 12,
    score: 130,
  });
  assert.deepEqual(movieMatch.metadata, expectedMovieMetadata());
  assert.deepEqual(Object.keys(movieMatch.metadata).sort(), MOVIE_META_KEYS);
  assert.deepEqual(movieMatch.metadata.raw, MOVIE_DETAIL);

  // --- tv 匹配（单条）+ season/episode → 集标题与季年份 ---
  const tvMatch = await tmdb.match({ mediaType: 'tv', title: '三体', season: 1, episode: 2 });
  assert.equal(tvMatch.matched, true);
  assert.equal(tvMatch.reason, 'ok');
  assert.equal(tvMatch.ambiguous, false);
  const tvMeta = tvMatch.metadata;
  assert.equal(tvMeta.mediaType, 'tv');
  assert.equal(tvMeta.title, '三体');
  assert.equal(tvMeta.original_title, '三体');
  assert.equal(tvMeta.year, 2023);
  assert.equal(tvMeta.release_date, '');
  assert.equal(tvMeta.first_air_date, '2023-01-15');
  assert.deepEqual(tvMeta.genre_ids, [18, 878]);
  assert.equal(tvMeta.original_language, 'zh');
  assert.deepEqual(tvMeta.origin_country, ['CN']);
  assert.deepEqual(tvMeta.production_countries, ['CN']);
  assert.equal(tvMeta.status, 'Returning Series');
  assert.equal(tvMeta.vote_average, 8.2);
  assert.equal(tvMeta.type, 'Scripted');
  assert.equal(tvMeta.tmdbid, '100');
  assert.equal(tvMeta.imdbid, 'tt20242042');
  assert.equal(tvMeta.episode_title, '第2集 红岸');
  assert.equal(tvMeta.season_year, 2023);
  assert.equal(tvMeta.season, 1);
  assert.equal(tvMeta.episode, 2);
  assert.deepEqual(tvMeta.raw, TV_DETAIL);
  assert.deepEqual(
    Object.keys(tvMeta).sort(),
    [...MOVIE_META_KEYS, 'season', 'episode'].sort(),
  );

  // --- details：命中缓存（不再请求）；movie 归一化与 match 一致 ---
  const requestsBeforeDetails = srv.state.requests.length;
  const movieDetails = await tmdb.details({ mediaType: 'movie', id: 1 });
  assert.deepEqual(movieDetails, expectedMovieMetadata());
  const tvDetails = await tmdb.details({ mediaType: 'tv', id: 100, season: 1 });
  assert.equal(tvDetails.episode_title, '');
  assert.equal(tvDetails.season_year, 2023);
  assert.equal(tvDetails.season, 1);
  assert.equal(tvDetails.episode, undefined);
  assert.equal(srv.state.requests.length, requestsBeforeDetails, 'details 应命中 match 留下的缓存');

  // --- 歧义：同标题同年份两条，最高分与第二接近（同分）→ matched:false/ambiguous:true ---
  const ambiguous = await tmdb.match({ mediaType: 'tv', title: '三体', year: 2023 });
  assert.equal(ambiguous.matched, false);
  assert.equal(ambiguous.metadata, null);
  assert.equal(ambiguous.ambiguous, true);
  assert.equal(ambiguous.reason, 'ambiguous');
  assert.equal(ambiguous.error, undefined);
  assert.equal(ambiguous.candidates.length, 2);
  // 分数相同（130），按 popularity 降序
  assert.deepEqual(
    ambiguous.candidates.map((c) => [c.id, c.score, c.popularity]),
    [
      [100, 130, 50],
      [101, 130, 40],
    ],
  );
  // 歧义时不应抓取详情
  assert.equal(srv.state.requests.filter((r) => r.path === '/tv/101').length, 0);

  // --- 歧义：同分且 popularity 也相同 → 按 id 升序，仍 ambiguous ---
  const tie = await tmdb.match({ mediaType: 'tv', title: '同分剧' });
  assert.equal(tie.matched, false);
  assert.equal(tie.ambiguous, true);
  assert.equal(tie.reason, 'ambiguous');
  assert.deepEqual(
    tie.candidates.map((c) => c.id),
    [301, 302],
  );

  // --- 年份消歧：2023 vs 2024，year=2023 → 130 vs 105，差距 25 ≥ 15 → 命中 60 ---
  const yearPick = await tmdb.match({ mediaType: 'movie', title: '同名电影', year: 2023 });
  assert.equal(yearPick.matched, true);
  assert.equal(yearPick.reason, 'ok');
  assert.equal(yearPick.ambiguous, false);
  assert.deepEqual(
    yearPick.candidates.map((c) => [c.id, c.score]),
    [
      [60, 130],
      [61, 105],
    ],
  );
  assert.equal(yearPick.metadata.tmdbid, '60');
  assert.equal(yearPick.metadata.title, '同名电影');
  assert.equal(yearPick.metadata.year, 2023);
  assert.deepEqual(yearPick.metadata.genre_ids, [18]);
  assert.equal(yearPick.metadata.type, '');
  assert.equal(yearPick.metadata.imdbid, '');

  // --- 候选分数不足 → no_match ---
  const noMatch = await tmdb.match({ mediaType: 'movie', title: '不存在的电影', year: 2023 });
  assert.equal(noMatch.matched, false);
  assert.equal(noMatch.metadata, null);
  assert.equal(noMatch.ambiguous, false);
  assert.equal(noMatch.reason, 'no_match');
  assert.equal(noMatch.candidates.length, 1);
  assert.equal(noMatch.candidates[0].id, 50);
  assert.ok(noMatch.candidates[0].score < 60);

  // --- 搜索无结果 → no_results ---
  const noResults = await tmdb.match({ mediaType: 'movie', title: '没有这个片子' });
  assert.equal(noResults.matched, false);
  assert.equal(noResults.reason, 'no_results');
  assert.equal(noResults.ambiguous, false);
  assert.deepEqual(noResults.candidates, []);

  // --- 季信息失败不阻塞：season 404 → matched:true，episode_title 空、season_year null ---
  const seasonFail = await tmdb.match({ mediaType: 'tv', title: '失败的剧', season: 1, episode: 1 });
  assert.equal(seasonFail.matched, true);
  assert.equal(seasonFail.reason, 'ok');
  assert.equal(seasonFail.metadata.title, '失败的剧');
  assert.equal(seasonFail.metadata.episode_title, '');
  assert.equal(seasonFail.metadata.season_year, null);
  assert.equal(seasonFail.metadata.season, 1);
  assert.equal(seasonFail.metadata.episode, 1);
  assert.equal(srv.state.requests.filter((r) => r.path === '/tv/200/season/1').length, 1, '404 不应重试');

  // --- 无标题 → no_title（不请求） ---
  const countBefore = srv.state.requests.length;
  const noTitle = await tmdb.match({ mediaType: 'movie', title: '   ' });
  assert.equal(noTitle.matched, false);
  assert.equal(noTitle.reason, 'no_title');
  assert.equal(srv.state.requests.length, countBefore);

  // --- 离线模式（allowNetwork:false）：新实例从磁盘缓存命中，未缓存 → not_cached ---
  let offlineCalls = 0;
  const offline = createTestTmdb(t, {
    dataDir,
    settings,
    request: async () => {
      offlineCalls += 1;
      throw new Error('离线模式不应发起网络请求');
    },
  }).tmdb;
  const offlineMatch = await offline.match({ mediaType: 'tv', title: '三体', season: 1, episode: 2, allowNetwork: false });
  assert.equal(offlineMatch.matched, true);
  assert.equal(offlineMatch.metadata.episode_title, '第2集 红岸');
  assert.equal(offlineMatch.metadata.season_year, 2023);
  const offlineDetails = await offline.details({ mediaType: 'movie', id: 1 });
  assert.equal(offlineDetails.title, '流浪地球');
  const notCached = await offline.match({ mediaType: 'movie', title: '离线未缓存', allowNetwork: false });
  assert.equal(notCached.matched, false);
  assert.equal(notCached.reason, 'not_cached');
  assert.equal(notCached.error.code, 'api');
  assert.equal(notCached.error.reason, 'not_cached');
  assert.equal(offlineCalls, 0, '离线模式不应调用 request');

  // --- details 错误：非法 id / 404 ---
  await assert.rejects(() => tmdb.details({ mediaType: 'movie', id: 'abc' }), expectError('bad_config', { reason: 'invalid_args', status: 400 }));
  await assert.rejects(() => tmdb.details({ mediaType: 'movie', id: 999 }), expectError('api', { reason: 'http_error', status: 502 }));
  await assert.rejects(() => tmdb.details({ mediaType: 'anime', id: 1 }), expectError('bad_config', { reason: 'invalid_args', status: 400 }));
});

// ---------------------------------------------------------------------------
// 4. 未配置 / 关闭 / 非法配置
// ---------------------------------------------------------------------------

test('未配置、关闭、非法 base/代理：search 抛配置错误，match 返回离线结果', async (t) => {
  // 无 Key
  const keyless = createTestTmdb(t, { settings: settingsWith({ tmdbKey: '', tmdbBase: 'http://127.0.0.1:1' }) }).tmdb;
  await assert.rejects(() => keyless.search({ mediaType: 'movie', query: 'x' }), expectError('bad_config', { reason: 'missing_key', status: 400 }));
  await assert.rejects(() => keyless.details({ mediaType: 'movie', id: 1 }), expectError('bad_config', { reason: 'missing_key', status: 400 }));
  const m1 = await keyless.match({ mediaType: 'movie', title: '不可用' });
  assert.equal(m1.matched, false);
  assert.equal(m1.metadata, null);
  assert.equal(m1.reason, 'not_configured');
  assert.equal(m1.ambiguous, false);
  assert.deepEqual(m1.candidates, []);
  assert.equal(m1.error.code, 'bad_config');
  assert.equal(m1.error.reason, 'missing_key');

  // 关闭
  const disabled = createTestTmdb(t, {
    settings: settingsWith({ tmdbEnabled: false, tmdbKey: 'k', tmdbBase: 'http://127.0.0.1:1' }),
  }).tmdb;
  await assert.rejects(() => disabled.search({ mediaType: 'movie', query: 'x' }), expectError('bad_config', { reason: 'disabled', status: 400 }));
  const m2 = await disabled.match({ mediaType: 'movie', title: 'x' });
  assert.equal(m2.matched, false);
  assert.equal(m2.reason, 'disabled');
  assert.equal(m2.error.code, 'bad_config');
  assert.equal(m2.error.reason, 'disabled');

  // 非法 base（缺协议 / 非 http(s) / 带查询串）
  for (const badBase of ['api.themoviedb.org/3', 'ftp://api.themoviedb.org/3', 'https://api.themoviedb.org/3?x=1']) {
    const bad = createTestTmdb(t, { settings: settingsWith({ tmdbKey: 'k', tmdbBase: badBase }) }).tmdb;
    await assert.rejects(() => bad.search({ mediaType: 'movie', query: 'x' }), expectError('bad_config', { reason: 'invalid_base', status: 400 }));
    const m = await bad.match({ mediaType: 'movie', title: 'x' });
    assert.equal(m.matched, false);
    assert.equal(m.reason, 'bad_config');
    assert.equal(m.error.code, 'bad_config');
    assert.equal(m.error.reason, 'invalid_base');
    const tc = await bad.testConnection();
    assert.equal(tc.ok, false);
    assert.equal(tc.error.code, 'bad_config');
    assert.equal(tc.error.reason, 'invalid_base');
    assert.match(tc.message, /TMDB API 地址/);
  }

  // 非法代理：SOCKS 明确不支持；其余非法格式给 invalid_proxy
  const proxyCases = [
    ['socks5://127.0.0.1:1080', 'socks_unsupported'],
    ['socks4://127.0.0.1:1080', 'socks_unsupported'],
    ['socks5h://127.0.0.1:1080', 'socks_unsupported'],
    ['http://127.0.0.1:8080/path', 'invalid_proxy'],
    ['http://127.0.0.1:8080?x=1', 'invalid_proxy'],
    ['ftp://127.0.0.1:21', 'invalid_proxy'],
    ['not a proxy', 'invalid_proxy'],
  ];
  for (const [proxy, reason] of proxyCases) {
    const p = createTestTmdb(t, { settings: settingsWith({ tmdbKey: 'k', tmdbBase: 'http://127.0.0.1:1', tmdbProxy: proxy }) }).tmdb;
    const tc = await p.testConnection();
    assert.equal(tc.ok, false, `代理 ${proxy} 应校验失败`);
    assert.equal(tc.error.code, 'bad_config');
    assert.equal(tc.error.reason, reason, `代理 ${proxy}`);
    if (reason === 'socks_unsupported') {
      assert.match(tc.message, /SOCKS/);
      assert.match(tc.message, /不支持/);
    } else {
      assert.match(tc.message, /代理/);
    }
    await assert.rejects(
      () => p.search({ mediaType: 'movie', query: 'x' }),
      expectError('bad_config', { reason, status: 400 }),
    );
    const m = await p.match({ mediaType: 'movie', title: 'x' });
    assert.equal(m.matched, false);
    assert.equal(m.reason, 'bad_config');
    assert.equal(m.error.reason, reason);
  }
});

// ---------------------------------------------------------------------------
// 5. configure
// ---------------------------------------------------------------------------

test('configure：兼容完整 settings 与直接 metadata；更新内部设置与 limiter 参数；不回显敏感信息', async (t) => {
  const { tmdb } = createTestTmdb(t, { settings: settingsWith({ tmdbKey: '' }) });
  // 初始：getSettings 无 Key
  await assert.rejects(() => tmdb.search({ mediaType: 'movie', query: 'x' }), expectError('bad_config', { reason: 'missing_key' }));

  // 完整 settings 结构
  const st1 = tmdb.configure({
    metadata: {
      tmdbEnabled: true,
      tmdbKey: 'configured-key',
      tmdbBase: 'http://configured.test/3/',
      tmdbProxy: 'http://puser:ppass@127.0.0.1:8080',
      language: 'en-US',
    },
  });
  assert.equal(st1.enabled, true);
  assert.equal(st1.keyConfigured, true);
  assert.equal(st1.base, 'http://configured.test/3');
  assert.equal(st1.baseValid, true);
  assert.equal(st1.proxyConfigured, true);
  assert.equal(st1.proxy, 'http://127.0.0.1:8080');
  assert.equal(st1.proxyValid, true);
  assert.equal(st1.language, 'en-US');
  assert.deepEqual(st1.limiter.options, FAST_LIMITS);
  const st1Text = JSON.stringify(st1);
  assertNoSecret(st1Text, ['configured-key', 'ppass', 'puser:ppass', basic('puser', 'ppass')], 'status()');

  // 直接传 metadata（也兼容没有 metadata 的平铺对象）
  const st2 = tmdb.configure({
    tmdbEnabled: false,
    tmdbKey: 'k2',
    tmdbBase: 'https://api.themoviedb.org/3',
    tmdbProxy: '',
    language: 'ja-JP',
  });
  assert.equal(st2.enabled, false);
  assert.equal(st2.keyConfigured, true);
  assert.equal(st2.base, DEFAULT_TMDB_BASE);
  assert.equal(st2.proxyConfigured, false);
  assert.equal(st2.proxy, '');
  assert.equal(st2.language, 'ja-JP');
  // 关闭后 match → disabled；search 抛 disabled
  const m = await tmdb.match({ mediaType: 'movie', title: 'x' });
  assert.equal(m.matched, false);
  assert.equal(m.reason, 'disabled');
  await assert.rejects(() => tmdb.search({ mediaType: 'movie', query: 'x' }), expectError('bad_config', { reason: 'disabled' }));

  // configure 后忽略 getSettings 的变化（内部已配置）
  const st3 = tmdb.configure(null);
  assert.equal(st3.enabled, true);
  assert.equal(st3.keyConfigured, false);
  assert.equal(st3.base, DEFAULT_TMDB_BASE);
  assert.equal(st3.language, 'zh-CN');
});

// ---------------------------------------------------------------------------
// 6. 401/403 invalid_key：不重试、不泄露 Key
// ---------------------------------------------------------------------------

test('401/403：invalid_key 不重试；错误文本与日志不含 Key', async (t) => {
  const API_KEY = 'SUPER_SECRET_KEY_123';
  const srv = await makeTmdbServer({
    '/search/movie': (req, res) => {
      sendJson(res, 401, { success: false, status_code: 7, status_message: `Invalid API key: ${API_KEY}` });
    },
    '/configuration': (req, res) => {
      sendJson(res, 403, { status_message: `forbidden for ${API_KEY}` });
    },
  });
  t.after(() => srv.close());
  const { tmdb, logger } = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: srv.url, tmdbKey: API_KEY }),
  });

  await assert.rejects(
    () => tmdb.search({ mediaType: 'movie', query: '关键电影' }),
    (err) => {
      assert.equal(err.code, 'invalid_key');
      assert.equal(err.status, 502);
      assert.match(err.message, /API Key 无效或无权限（HTTP 401）/);
      assertNoSecret(err.message, [API_KEY], 'search 错误文本');
      return true;
    },
  );
  assert.equal(srv.state.requests.length, 1, '401 不应重试');

  const tc = await tmdb.testConnection();
  assert.equal(tc.ok, false);
  assert.equal(tc.error.code, 'invalid_key');
  assert.match(tc.message, /HTTP 403/);
  assertNoSecret(JSON.stringify(tc), [API_KEY], 'testConnection 返回');
  assert.equal(srv.state.requests.length, 2, '403 不应重试');
  assert.equal(srv.state.requests[1].path, '/configuration');

  assertNoSecret(logger.logs.all.join('\n'), [API_KEY], '日志');
  assert.ok(logger.logs.all.length > 0);
});

// ---------------------------------------------------------------------------
// 7. 代理认证 407（HTTP 目标 + CONNECT 目标）
// ---------------------------------------------------------------------------

test('407 proxy_auth：HTTP 目标与 HTTPS CONNECT 均识别为代理认证失败，不泄露代理密码', async (t) => {
  const target = await makeTmdbServer({ '/search/movie': { results: [] } });
  t.after(() => target.close());
  const tlsTarget = await makeTmdbServer({ '/configuration': { images: {} } }, { tls: true });
  t.after(() => tlsTarget.close());
  const proxy = await makeProxy({ authHeader: basic('alice', 'correct-pass') });
  t.after(() => proxy.close());

  // 客户端凭据错误（密码与代理期望不同）
  const proxyPass = 'PROXY_PASS_456';
  const proxyRaw = `http://alice:${proxyPass}@127.0.0.1:${proxy.port}`;
  const settings = settingsWith({ tmdbBase: target.url, tmdbProxy: proxyRaw, tmdbKey: 'proxy-key-1' });
  const { tmdb, logger } = createTestTmdb(t, { settings });

  // HTTP 目标：经代理收到 407
  await assert.rejects(
    () => tmdb.search({ mediaType: 'movie', query: '代理电影' }),
    (err) => {
      assert.equal(err.code, 'proxy_auth');
      assert.equal(err.status, 502);
      assert.match(err.message, /代理认证失败（HTTP 407）/);
      assertNoSecret(err.message, [proxyPass, 'alice:' + proxyPass, basic('alice', proxyPass)], 'search 错误文本');
      return true;
    },
  );
  assert.equal(proxy.seen.requests.length, 1);
  assert.equal(proxy.seen.requests[0].url.startsWith(`${target.url}/search/movie?`), true, 'HTTP 目标应使用绝对 URI');
  assert.equal(proxy.seen.requests[0].headers['proxy-authorization'], basic('alice', proxyPass));
  assert.equal(target.state.requests.length, 0, '407 后不应到达目标');

  // HTTPS 目标：CONNECT 阶段收到 407
  settings.metadata.tmdbBase = tlsTarget.url;
  const tc = await tmdb.testConnection();
  assert.equal(tc.ok, false);
  assert.equal(tc.error.code, 'proxy_auth');
  assert.match(tc.message, /代理认证失败/);
  assertNoSecret(JSON.stringify(tc), [proxyPass, basic('alice', proxyPass)], 'testConnection 返回');
  assert.equal(proxy.seen.connects.length, 1);
  assert.equal(proxy.seen.connects[0].url, `127.0.0.1:${tlsTarget.port}`);
  assert.equal(proxy.seen.connects[0].headers['proxy-authorization'], basic('alice', proxyPass));
  assert.equal(tlsTarget.state.requests.length, 0);
  assert.equal(proxy.seen.requests.length, 1, 'CONNECT 不应走普通代理请求');

  const logsText = logger.logs.all.join('\n');
  assertNoSecret(logsText, [proxyPass, 'alice:' + proxyPass, basic('alice', proxyPass)], '日志');
  assert.equal(tmdb.status().proxy, `http://127.0.0.1:${proxy.port}`);
});

// ---------------------------------------------------------------------------
// 8. 代理 + HTTP 目标：绝对 URI + Proxy-Authorization
// ---------------------------------------------------------------------------

test('代理 + HTTP 目标：向代理发送绝对 URI、Host 与 Proxy-Authorization，并正常解析响应', async (t) => {
  const target = await makeTmdbServer({
    '/search/movie': {
      results: [{ id: 7, title: '代理电影', original_title: 'Proxy Movie', release_date: '2021-06-01', popularity: 9 }],
    },
  });
  t.after(() => target.close());
  const proxy = await makeProxy({ authHeader: basic('alice', 's3cret') });
  t.after(() => proxy.close());

  const { tmdb, logger } = createTestTmdb(t, {
    settings: settingsWith({
      tmdbBase: target.url,
      tmdbProxy: `http://alice:s3cret@127.0.0.1:${proxy.port}`,
      tmdbKey: 'PROXY_HTTP_KEY',
    }),
  });

  const res = await tmdb.search({ mediaType: 'movie', query: '代理电影', year: 2021 });
  assert.deepEqual(res.results, [
    { id: 7, mediaType: 'movie', title: '代理电影', originalTitle: 'Proxy Movie', year: 2021, popularity: 9 },
  ]);

  // 代理侧：绝对 URI + 认证头（不泄露到日志/错误）
  assert.equal(proxy.seen.requests.length, 1);
  const viaProxyReq = proxy.seen.requests[0];
  assert.equal(viaProxyReq.method, 'GET');
  assert.equal(viaProxyReq.url.startsWith(`${target.url}/search/movie?`), true, '代理请求行应为绝对 URI');
  const proxyUrl = new URL(viaProxyReq.url);
  assert.equal(proxyUrl.searchParams.get('api_key'), 'PROXY_HTTP_KEY');
  assert.equal(proxyUrl.searchParams.get('query'), '代理电影');
  assert.equal(proxyUrl.searchParams.get('year'), '2021');
  assert.equal(proxyUrl.searchParams.get('language'), 'zh-CN');
  assert.equal(viaProxyReq.headers['proxy-authorization'], basic('alice', 's3cret'));

  // 目标侧：只看到源站路径与 Host
  assert.equal(target.state.requests.length, 1);
  const atTarget = target.state.requests[0];
  assert.equal(atTarget.path, '/search/movie');
  assert.equal(atTarget.headers.host, `127.0.0.1:${target.port}`);
  assert.equal(atTarget.query.api_key, 'PROXY_HTTP_KEY');
  assert.equal(atTarget.headers['proxy-authorization'], undefined, '目标服务器不应收到代理认证头');

  // testConnection 也走代理
  const tc = await tmdb.testConnection();
  assert.equal(tc.ok, false, '未配置 /configuration 路由 → 404 → api 错误');
  assert.equal(tc.error.code, 'api');
  assert.equal(proxy.seen.requests.length, 2);
  assert.equal(target.state.requests.length, 2);

  assertNoSecret(logger.logs.all.join('\n'), ['s3cret', basic('alice', 's3cret'), 'PROXY_HTTP_KEY'], '日志');
});

// ---------------------------------------------------------------------------
// 9. 代理 + HTTPS 目标：CONNECT 隧道 + TLS；直连 HTTPS
// ---------------------------------------------------------------------------

test('代理 + HTTPS 目标：CONNECT 200 后 TLS 隧道请求；直连 HTTPS 也可用（本地测试 CA 签发证书）', async (t) => {
  const target = await makeTmdbServer(
    {
      '/search/movie': {
        results: [{ id: 11, title: '隧道电影', original_title: 'Tunnel Movie', release_date: '2022-03-04', popularity: 5 }],
      },
      '/configuration': { images: { base_url: 'http://image.tmdb.org/t/p/' } },
    },
    { tls: true },
  );
  t.after(() => target.close());
  const proxy = await makeProxy({ authHeader: basic('alice', 'tunnel-pass') });
  t.after(() => proxy.close());

  const base = `https://127.0.0.1:${target.port}`;
  const proxyRaw = `http://alice:tunnel-pass@127.0.0.1:${proxy.port}`;
  const { tmdb, logger } = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: base, tmdbProxy: proxyRaw, tmdbKey: 'TUNNEL_KEY' }),
    tlsOptions: { ca: TLS_CA },
  });

  // 经 CONNECT 隧道搜索
  const res = await tmdb.search({ mediaType: 'movie', query: '隧道电影' });
  assert.deepEqual(res.results, [
    { id: 11, mediaType: 'movie', title: '隧道电影', originalTitle: 'Tunnel Movie', year: 2022, popularity: 5 },
  ]);
  assert.equal(proxy.seen.connects.length, 1);
  const connect = proxy.seen.connects[0];
  assert.equal(connect.url, `127.0.0.1:${target.port}`);
  assert.equal(connect.headers.host, `127.0.0.1:${target.port}`);
  assert.equal(connect.headers['proxy-authorization'], basic('alice', 'tunnel-pass'));
  assert.equal(proxy.seen.requests.length, 0, 'HTTPS 目标不应发绝对 URI 的普通代理请求');

  // 隧道内请求：源站路径 + Host + API Key
  assert.equal(target.state.requests.length, 1);
  const inner = target.state.requests[0];
  assert.equal(inner.path, '/search/movie');
  assert.equal(inner.headers.host, `127.0.0.1:${target.port}`);
  assert.equal(inner.query.api_key, 'TUNNEL_KEY');
  assert.equal(inner.query.query, '隧道电影');
  assert.equal(inner.headers['proxy-authorization'], undefined);

  // testConnection 也经隧道
  const tc = await tmdb.testConnection();
  assert.equal(tc.ok, true);
  assert.equal(tc.message, '连接成功');
  assert.equal(proxy.seen.connects.length, 2);
  assert.equal(target.state.requests[1].path, '/configuration');

  // 直连 HTTPS（不配置代理，使用同一 CA）
  const direct = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: base, tmdbProxy: '', tmdbKey: 'DIRECT_TLS_KEY' }),
    tlsOptions: { ca: TLS_CA },
  }).tmdb;
  const directTc = await direct.testConnection();
  assert.equal(directTc.ok, true);
  assert.equal(proxy.seen.connects.length, 2, '直连不应使用代理');
  assert.equal(target.state.requests.length, 3);
  assert.equal(target.state.requests[2].query.api_key, 'DIRECT_TLS_KEY');

  assertNoSecret(logger.logs.all.join('\n'), ['tunnel-pass', basic('alice', 'tunnel-pass'), 'TUNNEL_KEY'], '日志');
});

// ---------------------------------------------------------------------------
// 10. 错误分类：proxy_unreachable / timeout / tls / dns / 直连拒绝
// ---------------------------------------------------------------------------

test('错误分类：proxy_unreachable、timeout（重试）、tls、dns、直连拒绝', async (t) => {
  const closedPort = await getClosedPort();

  // --- proxy_unreachable：代理端口拒绝连接 ---
  const badProxy = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: 'http://tmdb.example.test/3', tmdbProxy: `http://u:p@127.0.0.1:${closedPort}`, tmdbKey: 'KEY_PROXY_DOWN' }),
  });
  const tcProxy = await badProxy.tmdb.testConnection();
  assert.equal(tcProxy.ok, false);
  assert.equal(tcProxy.error.code, 'proxy_unreachable');
  assert.match(tcProxy.message, /代理/);
  await assert.rejects(
    () => badProxy.tmdb.search({ mediaType: 'movie', query: 'x' }),
    (err) => {
      assert.equal(err.code, 'proxy_unreachable');
      assert.equal(err.status, 502);
      assertNoSecret(err.message, ['KEY_PROXY_DOWN'], '错误文本');
      return true;
    },
  );
  const mProxy = await badProxy.tmdb.match({ mediaType: 'movie', title: 'x' });
  assert.equal(mProxy.matched, false);
  assert.equal(mProxy.reason, 'proxy_unreachable');
  assert.equal(mProxy.error.code, 'proxy_unreachable');

  // --- 直连拒绝：目标端口拒绝连接 → api（无法连接） ---
  const refused = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: `http://127.0.0.1:${closedPort}`, tmdbKey: 'KEY_REFUSED' }),
  });
  const tcRefused = await refused.tmdb.testConnection();
  assert.equal(tcRefused.ok, false);
  assert.equal(tcRefused.error.code, 'api');
  assert.match(tcRefused.message, /无法连接/);
  await assert.rejects(() => refused.tmdb.search({ mediaType: 'movie', query: 'x' }), expectError('api', { status: 502 }));

  // --- timeout：服务器挂起不响应；timeoutMs 120，重试 2 次（共 3 次尝试） ---
  const hang = await makeTmdbServer({
    '/search/movie': () => {
      /* 永不响应，等待客户端超时 */
    },
  });
  t.after(() => hang.close());
  const retryLogs = [];
  const slow = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: hang.url, tmdbKey: 'KEY_SLOW' }),
    timeoutMs: 120,
    retryBackoffMs: 1,
    maxRetries: 2,
    sleep: async () => {
      /* 退避不真实等待，保证测试快速 */
    },
    logger: { warn: (m) => retryLogs.push(m), error: (m) => retryLogs.push(m), info: (m) => retryLogs.push(m) },
  });
  const startedAt = Date.now();
  await assert.rejects(
    () => slow.tmdb.search({ mediaType: 'movie', query: '超时电影' }),
    (err) => {
      assert.equal(err.code, 'timeout');
      assert.equal(err.status, 502);
      assert.match(err.message, /超时/);
      assertNoSecret(err.message, ['KEY_SLOW'], '错误文本');
      return true;
    },
  );
  const elapsed = Date.now() - startedAt;
  assert.equal(hang.state.requests.length, 3, '超时后应重试 2 次（共 3 次请求）');
  assert.ok(elapsed >= 250, `3 次 120ms 超时应至少耗时约 360ms，实际 ${elapsed}ms`);
  assert.ok(elapsed < 5000, `超时测试不应过慢，实际 ${elapsed}ms`);
  assert.ok(retryLogs.some((m) => /超时，1ms 后重试（1\/2）/.test(m)), '应记录超时重试日志');
  assertNoSecret(retryLogs.join('\n'), ['KEY_SLOW'], '日志');

  // --- tls：测试 CA 签发的 HTTPS 服务器，未信任其 CA → tls（严格校验，不因测试夹具放松） ---
  const tlsTarget = await makeTmdbServer({ '/search/movie': { results: [] } }, { tls: true });
  t.after(() => tlsTarget.close());
  const badTls = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: `https://127.0.0.1:${tlsTarget.port}`, tmdbKey: 'KEY_TLS' }),
  });
  await assert.rejects(
    () => badTls.tmdb.search({ mediaType: 'movie', query: 'x' }),
    (err) => {
      assert.equal(err.code, 'tls');
      assert.equal(err.status, 502);
      assert.match(err.message, /TLS/);
      return true;
    },
  );
  assert.equal(tlsTarget.state.requests.length, 0, 'TLS 握手失败不应到达 HTTP 层');

  // --- dns：注入 request 抛出 ENOTFOUND；不重试；match 返回 reason:'dns' ---
  let dnsCalls = 0;
  const dns = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: 'http://tmdb.invalid/3', tmdbKey: 'KEY_DNS' }),
    request: async () => {
      dnsCalls += 1;
      throw Object.assign(new Error('getaddrinfo ENOTFOUND tmdb.invalid'), { code: 'ENOTFOUND' });
    },
  });
  await assert.rejects(
    () => dns.tmdb.search({ mediaType: 'movie', query: 'dns 电影' }),
    (err) => {
      assert.equal(err.code, 'dns');
      assert.match(err.message, /无法解析/);
      assertNoSecret(err.message, ['KEY_DNS'], '错误文本');
      return true;
    },
  );
  assert.equal(dnsCalls, 1, 'DNS 错误不应重试');
  const dnsMatch = await dns.tmdb.match({ mediaType: 'movie', title: 'dns 电影' });
  assert.equal(dnsMatch.matched, false);
  assert.equal(dnsMatch.reason, 'dns');
  assert.equal(dnsMatch.error.code, 'dns');
  assert.equal(dnsCalls, 2);
});

// ---------------------------------------------------------------------------
// 11. 脱敏：错误文本、日志、status 不含 Key / 代理密码
// ---------------------------------------------------------------------------

test('脱敏：错误文本、日志、status 均不含 Key / 代理密码 / Basic 认证串', async (t) => {
  const logs = [];
  const logger = { info: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push(m), log: (m) => logs.push(m) };
  const apiKey = 'SUPER_SECRET_KEY_123';
  const proxyUser = 'proxyuser';
  const proxyPass = 'PROXY_PASS_456';
  const proxyRaw = `http://${proxyUser}:${proxyPass}@127.0.0.1:9`;
  const proxyAuth = basic(proxyUser, proxyPass);
  const proxyPassB64 = Buffer.from(`${proxyUser}:${proxyPass}`).toString('base64');
  const secrets = [apiKey, proxyPass, proxyRaw, proxyAuth, proxyPassB64, `${proxyUser}:${proxyPass}`];

  // (1) 注入 request 抛出含 URL(api_key)、代理对象、密码、authHeader 的错误
  const injected = createTestTmdb(t, {
    logger,
    settings: settingsWith({ tmdbKey: apiKey, tmdbBase: 'http://tmdb.example.test/3', tmdbProxy: proxyRaw }),
    request: async (opts) => {
      throw new Error(`boom url=${opts.url} proxy=${JSON.stringify(opts.proxy)} pass=${proxyPass}`);
    },
  });

  await assert.rejects(
    () => injected.tmdb.search({ mediaType: 'movie', query: '关键电影', year: 2020 }),
    (err) => {
      assert.equal(err.code, 'api');
      assert.equal(err.status, 502);
      assert.match(err.message, /TMDB 请求失败/);
      assertNoSecret(err.message, secrets, 'search 错误文本');
      return true;
    },
  );
  // 注入的 URL 中 api_key 应被替换为 ***
  const matchErr = await injected.tmdb.match({ mediaType: 'movie', title: '关键电影' });
  assert.equal(matchErr.matched, false);
  assert.equal(matchErr.reason, 'api');
  assertNoSecret(JSON.stringify(matchErr), secrets, 'match 返回');

  const tcInjected = await injected.tmdb.testConnection();
  assert.equal(tcInjected.ok, false);
  assert.equal(tcInjected.error.code, 'api');
  assertNoSecret(JSON.stringify(tcInjected), secrets, 'testConnection 返回');

  // status() 不回显 Key / 代理密码 / 用户名；代理只显示协议+主机+端口
  const status = injected.tmdb.status();
  const statusText = JSON.stringify(status);
  assertNoSecret(statusText, secrets, 'status()');
  assert.equal(status.keyConfigured, true);
  assert.equal(status.base, 'http://tmdb.example.test/3');
  assert.equal(status.proxyConfigured, true);
  assert.equal(status.proxy, 'http://127.0.0.1:9');

  // (2) 业务错误：HTTP 200 + success:false 且 status_message 回显 Key → 需脱敏
  const echoSrv = await makeTmdbServer({
    '/search/movie': { success: false, status_code: 7, status_message: `bad key ${apiKey}` },
  });
  t.after(() => echoSrv.close());
  const echo = createTestTmdb(t, {
    logger,
    settings: settingsWith({ tmdbKey: apiKey, tmdbBase: echoSrv.url, tmdbProxy: '' }),
  });
  await assert.rejects(
    () => echo.tmdb.search({ mediaType: 'movie', query: '回显' }),
    (err) => {
      assert.equal(err.code, 'api');
      assert.equal(err.reason, 'api_error');
      assert.match(err.message, /TMDB 返回业务错误/);
      assertNoSecret(err.message, [apiKey], '业务错误文本');
      assert.ok(!err.message.includes(apiKey), '业务错误回显的 Key 必须被脱敏');
      return true;
    },
  );

  // (3) base 内嵌 userinfo：status().base 不回显凭据，错误文本也不泄露
  const baseCred = 'BASE_PASS_789';
  const credBase = createTestTmdb(t, {
    logger,
    settings: settingsWith({ tmdbKey: 'k', tmdbBase: `http://baseuser:${baseCred}@127.0.0.1:1`, tmdbProxy: '' }),
  });
  const credStatus = credBase.tmdb.status();
  assertNoSecret(JSON.stringify(credStatus), [baseCred, 'baseuser:' + baseCred, basic('baseuser', baseCred)], '带凭据 base 的 status()');
  assert.equal(credStatus.base, 'http://127.0.0.1:1');
  assert.equal(credStatus.baseValid, true);

  // (4) 所有日志均不含敏感值
  const logsText = logs.join('\n');
  assert.ok(logs.length > 0, '应产生日志');
  assertNoSecret(logsText, secrets, '日志');
  assertNoSecret(logsText, [baseCred], '日志');
});

// ---------------------------------------------------------------------------
// 12. 缓存：TTL、clearCache、目录自动创建、原子写、持久化、5000 上限、损坏容忍
// ---------------------------------------------------------------------------

test('缓存：搜索 7 天 / 空结果 2 小时 / 详情 7 天；clearCache 清文件与内存；目录自动创建且无临时文件残留', async (t) => {
  let clock = T0;
  const calls = [];
  const request = async (opts) => {
    calls.push(opts.url);
    const u = new URL(opts.url);
    if (u.pathname === '/3/search/movie') {
      if (u.searchParams.get('query') === '空结果') return { status: 200, headers: {}, body: { results: [] } };
      return {
        status: 200,
        headers: {},
        body: { results: [{ id: 1, title: '缓存电影', release_date: '2020-01-01', popularity: 1 }] },
      };
    }
    if (u.pathname === '/3/movie/1') return { status: 200, headers: {}, body: { id: 1, title: '缓存电影', release_date: '2020-01-01' } };
    return { status: 404, headers: {}, body: {} };
  };
  const baseDir = tempDir(t);
  const dataDir = path.join(baseDir, 'nested', 'organize'); // 尚不存在 → 自动创建
  const settings = settingsWith({ tmdbBase: 'http://cache.test/3', tmdbKey: 'CACHE_KEY_999' });
  const { tmdb } = createTestTmdb(t, { settings, request, dataDir, now: () => clock });
  const cacheFile = path.join(dataDir, 'tmdb-cache.json');
  const entriesFor = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  const findEntry = (entries, query) => entries.find((item) => item.key.includes(`"${query}"`));

  assert.equal(fs.existsSync(dataDir), false);
  assert.equal(fs.existsSync(cacheFile), false);

  // --- 搜索（有结果）：TTL 7 天 ---
  const r1 = await tmdb.search({ mediaType: 'movie', query: '缓存电影' });
  assert.equal(r1.results.length, 1);
  assert.equal(calls.length, 1);
  assert.equal(fs.existsSync(cacheFile), true, '应自动创建 dataDir 并写入缓存');
  let entries = entriesFor(cacheFile);
  assert.equal(entries.length, 1);
  let entry = entries[0];
  assert.equal(entry.key, JSON.stringify(['search', 'http://cache.test/3', 'zh-CN', 'movie', '缓存电影', '']));
  assert.equal(entry.expiresAt, T0 + SEARCH_TTL_MS);
  assert.equal(SEARCH_TTL_MS, 7 * DAY);
  assert.equal(entry.expiresAt, T0 + 7 * DAY);
  assert.equal(typeof entry.value, 'object');
  assert.equal(entry.value[0].title, '缓存电影');
  const cacheText = fs.readFileSync(cacheFile, 'utf8');
  assert.ok(!cacheText.includes('CACHE_KEY_999'), '缓存文件不得包含 Key');

  // 6 天后仍命中
  clock = T0 + 6 * DAY;
  const r2 = await tmdb.search({ mediaType: 'movie', query: '缓存电影' });
  assert.deepEqual(r2, r1);
  assert.equal(calls.length, 1, '6 天内应命中缓存');
  assert.equal(entriesFor(cacheFile)[0].expiresAt, T0 + 7 * DAY, '命中不应续期');

  // 7 天 + 1ms 后过期 → 重新请求，TTL 以新时间为准
  clock = T0 + 7 * DAY + 1;
  const r3 = await tmdb.search({ mediaType: 'movie', query: '缓存电影' });
  assert.deepEqual(r3, r1);
  assert.equal(calls.length, 2, '7 天后应过期重取');
  entry = entriesFor(cacheFile)[0];
  assert.equal(entry.expiresAt, clock + 7 * DAY);

  // --- 空结果：TTL 2 小时 ---
  const tEmpty = clock;
  const e1 = await tmdb.search({ mediaType: 'movie', query: '空结果' });
  assert.deepEqual(e1, { results: [] });
  assert.equal(calls.length, 3);
  entries = entriesFor(cacheFile);
  const emptyEntry = findEntry(entries, '空结果');
  assert.ok(emptyEntry, '空结果也应写入缓存');
  assert.equal(EMPTY_SEARCH_TTL_MS, 2 * HOUR);
  assert.equal(emptyEntry.expiresAt, tEmpty + 2 * HOUR);
  assert.deepEqual(emptyEntry.value, []);

  // 1 小时后仍命中（空结果不重新请求）
  clock = tEmpty + 1 * HOUR;
  const e2 = await tmdb.search({ mediaType: 'movie', query: '空结果' });
  assert.deepEqual(e2, { results: [] });
  assert.equal(calls.length, 3, '空结果 1 小时内应命中缓存');

  // 2 小时 + 1ms 后过期 → 重新请求
  clock = tEmpty + 2 * HOUR + 1;
  const e3 = await tmdb.search({ mediaType: 'movie', query: '空结果' });
  assert.deepEqual(e3, { results: [] });
  assert.equal(calls.length, 4, '空结果 2 小时后应过期重取');
  assert.equal(findEntry(entriesFor(cacheFile), '空结果').expiresAt, clock + 2 * HOUR);

  // --- 详情：TTL 7 天 ---
  const tDetail = clock;
  const d1 = await tmdb.details({ mediaType: 'movie', id: 1 });
  assert.equal(d1.title, '缓存电影');
  assert.equal(calls.length, 5);
  const detailEntry = entriesFor(cacheFile).find((item) => item.key.includes('"details"'));
  assert.ok(detailEntry, '详情应写入缓存');
  assert.equal(detailEntry.key, JSON.stringify(['details', 'http://cache.test/3', 'zh-CN', 'movie', '1']));
  assert.equal(detailEntry.expiresAt, tDetail + DETAILS_TTL_MS);
  assert.equal(DETAILS_TTL_MS, 7 * DAY);

  // 6 天后命中
  clock = tDetail + 6 * DAY;
  const d2 = await tmdb.details({ mediaType: 'movie', id: 1 });
  assert.equal(d2.title, '缓存电影');
  assert.equal(calls.length, 5, '详情 6 天内应命中缓存');

  // 7 天 + 1ms 后过期重取
  clock = tDetail + 7 * DAY + 1;
  const d3 = await tmdb.details({ mediaType: 'movie', id: 1 });
  assert.equal(d3.title, '缓存电影');
  assert.equal(calls.length, 6, '详情 7 天后应过期重取');
  assert.equal(
    entriesFor(cacheFile).find((item) => item.key.includes('"details"')).expiresAt,
    clock + DETAILS_TTL_MS,
  );

  // --- clearCache：清内存与文件；之后重新请求 ---
  await tmdb.clearCache();
  assert.equal(fs.existsSync(cacheFile), false, 'clearCache 应删除缓存文件');
  assert.equal(tmdb.status().cache.entries, 0);
  const r4 = await tmdb.search({ mediaType: 'movie', query: '缓存电影' });
  assert.deepEqual(r4, r1);
  assert.equal(calls.length, 7, 'clearCache 后应重新请求');
  assert.equal(fs.existsSync(cacheFile), true);
  assert.ok(entriesFor(cacheFile).length >= 1);

  // 原子写：目录中不应残留 .tmp-* 临时文件
  const leftovers = fs.readdirSync(dataDir).filter((name) => name.includes('.tmp-'));
  assert.deepEqual(leftovers, []);
});

test('缓存：跨实例磁盘命中；超过 5000 条裁剪；过期/非法条目清理；损坏文件容忍', async (t) => {
  // --- 跨实例持久化：实例 2 不调用 request，全部命中磁盘缓存 ---
  const sharedDir = tempDir(t);
  const base = 'http://persist.test/3';
  const settings = settingsWith({ tmdbBase: base, tmdbKey: 'PERSIST_KEY' });
  const req1 = async (opts) => {
    const u = new URL(opts.url);
    if (u.pathname === '/3/search/movie') {
      return { status: 200, headers: {}, body: { results: [{ id: 1, title: '持久化电影', release_date: '2020-01-01', popularity: 2 }] } };
    }
    if (u.pathname === '/3/movie/1') return { status: 200, headers: {}, body: { id: 1, title: '持久化电影', release_date: '2020-01-01' } };
    return { status: 404, headers: {}, body: {} };
  };
  const first = createTestTmdb(t, { settings, request: req1, dataDir: sharedDir });
  const warm = await first.tmdb.match({ mediaType: 'movie', title: '持久化电影' });
  assert.equal(warm.matched, true);
  assert.equal(warm.metadata.title, '持久化电影');
  assert.equal(fs.existsSync(path.join(sharedDir, 'tmdb-cache.json')), true);

  let secondCalls = 0;
  const second = createTestTmdb(t, {
    settings,
    dataDir: sharedDir,
    request: async () => {
      secondCalls += 1;
      throw new Error('不应发起网络请求');
    },
  });
  // 新实例尚未加载缓存：先 search 命中磁盘
  const hitSearch = await second.tmdb.search({ mediaType: 'movie', query: '持久化电影' });
  assert.deepEqual(
    hitSearch.results,
    warm.candidates.map(({ score, ...rest }) => rest),
  );
  assert.equal(secondCalls, 0, 'search 应命中磁盘缓存');
  // details 命中磁盘
  const hitDetail = await second.tmdb.details({ mediaType: 'movie', id: 1 });
  assert.equal(hitDetail.title, '持久化电影');
  assert.equal(secondCalls, 0, 'details 应命中磁盘缓存');
  // match 全离线（allowNetwork=false）命中磁盘
  const hitMatch = await second.tmdb.match({ mediaType: 'movie', title: '持久化电影', allowNetwork: false });
  assert.equal(hitMatch.matched, true);
  assert.equal(hitMatch.metadata.title, '持久化电影');
  assert.equal(secondCalls, 0, 'match 离线应命中磁盘缓存');

  // --- 超过 5000 条：启动加载时清理过期/非法条目并裁剪到 5000；新写入后仍 ≤ 5000 ---
  const bigDir = tempDir(t);
  const bigEntries = [];
  for (let i = 0; i < 5010; i += 1) {
    bigEntries.push({
      key: JSON.stringify(['search', base, 'zh-CN', 'movie', `q${i}`, '']),
      value: [{ id: i + 1, mediaType: 'movie', title: `q${i}`, originalTitle: '', year: 2020, popularity: 0 }],
      expiresAt: T0 + 7 * DAY,
    });
  }
  // 过期条目 3 条
  for (let i = 0; i < 3; i += 1) {
    bigEntries.push({ key: JSON.stringify(['search', base, 'zh-CN', 'movie', `expired${i}`, '']), value: [], expiresAt: T0 - 1 });
  }
  // 非法条目 5 条
  bigEntries.push({ key: 123, value: [], expiresAt: T0 + 7 * DAY });
  bigEntries.push(null);
  bigEntries.push('string-entry');
  bigEntries.push({ key: JSON.stringify(['search', base, 'zh-CN', 'movie', 'bad-ts', '']), value: [], expiresAt: 'not-a-number' });
  bigEntries.push({ key: JSON.stringify(['search', base, 'zh-CN', 'movie', 'no-ts', '']) });
  fs.writeFileSync(path.join(bigDir, 'tmdb-cache.json'), JSON.stringify(bigEntries), 'utf8');

  let bigCalls = 0;
  const big = createTestTmdb(t, {
    settings,
    dataDir: bigDir,
    request: async (opts) => {
      bigCalls += 1;
      assert.ok(new URL(opts.url).searchParams.get('query'));
      return {
        status: 200,
        headers: {},
        body: { results: [{ id: 777, title: '新片', release_date: '2024-01-01', popularity: 1 }] },
      };
    },
  });
  assert.equal(MAX_CACHE_ENTRIES, 5000);
  const fresh = await big.tmdb.search({ mediaType: 'movie', query: '新片' });
  assert.deepEqual(
    fresh.results.map((r) => r.id),
    [777],
  );
  assert.equal(bigCalls, 1);
  assert.equal(big.tmdb.status().cache.entries, 5000);
  const afterBig = JSON.parse(fs.readFileSync(path.join(bigDir, 'tmdb-cache.json'), 'utf8'));
  assert.equal(afterBig.length, 5000, '磁盘缓存也应裁剪到 5000 条');
  assert.equal(afterBig.some((item) => item.expiresAt <= T0), false, '过期条目应被清理');
  assert.equal(afterBig.some((item) => String(item.key).includes('expired')), false, '过期 key 应被清理');
  assert.equal(afterBig.some((item) => String(item.key).includes('bad-ts') || String(item.key).includes('no-ts')), false);
  assert.equal(
    afterBig.some((item) => item.key === JSON.stringify(['search', base, 'zh-CN', 'movie', '新片', ''])),
    true,
    '新条目应保留',
  );
  // 已被淘汰的旧条目不再命中：q0 被淘汰（最早写入），应重新请求
  const before = bigCalls;
  await big.tmdb.search({ mediaType: 'movie', query: 'q0' });
  assert.equal(bigCalls, before + 1, '被淘汰条目应缓存未命中并重新请求');

  // --- 损坏的缓存文件：忽略并 warn，不影响搜索 ---
  const brokenDir = tempDir(t);
  fs.writeFileSync(path.join(brokenDir, 'tmdb-cache.json'), '{not json at all', 'utf8');
  const brokenLogs = [];
  let brokenCalls = 0;
  const broken = createTestTmdb(t, {
    settings,
    dataDir: brokenDir,
    logger: { warn: (m) => brokenLogs.push(m), info: (m) => brokenLogs.push(m), error: (m) => brokenLogs.push(m) },
    request: async () => {
      brokenCalls += 1;
      return { status: 200, headers: {}, body: { results: [{ id: 5, title: '损坏后重建', release_date: '2020-01-01', popularity: 1 }] } };
    },
  });
  const recovered = await broken.tmdb.search({ mediaType: 'movie', query: '损坏后重建' });
  assert.equal(recovered.results[0].id, 5);
  assert.equal(brokenCalls, 1);
  assert.ok(brokenLogs.some((m) => m.includes('TMDB 缓存文件损坏，已忽略')), '应记录缓存损坏警告');
  const rebuilt = JSON.parse(fs.readFileSync(path.join(brokenDir, 'tmdb-cache.json'), 'utf8'));
  assert.equal(rebuilt.length, 1, '损坏文件应被新缓存覆盖重建');
});

// ---------------------------------------------------------------------------
// 13. 429 / 5xx 重试与冷却
// ---------------------------------------------------------------------------

test('429 Retry-After（秒）：limiter.penalize 冷却 + 重试；不影响独立的 115 limiter', async (t) => {
  const srv = await makeTmdbServer({
    '/search/movie': (req, res, entry, callCount) => {
      if (callCount <= 2) {
        sendJson(res, 429, { status_message: 'rate limited' }, { 'Retry-After': '0.15' });
      } else {
        sendJson(res, 200, {
          results: [{ id: 1, title: '限流电影', original_title: 'Limited', release_date: '2020-01-01', popularity: 3 }],
        });
      }
    },
  });
  t.after(() => srv.close());

  const limits = { concurrency: 2, minIntervalMs: 0, maxPerMinute: 300, cooldownMs: 8000 };
  const globalLimiter = new RateLimiter({ concurrency: 1, minIntervalMs: 0, maxPerMinute: 6, cooldownMs: 1000 });
  const globalBefore = globalLimiter.snapshot();
  const { tmdb, logger } = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: srv.url, tmdbKey: 'RATE_KEY' }),
    getLimits: () => limits,
  });

  const startedAt = Date.now();
  const res = await tmdb.search({ mediaType: 'movie', query: '限流电影' });
  const elapsed = Date.now() - startedAt;
  assert.equal(res.results[0].id, 1);
  assert.equal(srv.state.requests.length, 3, '429 后应重试 2 次（共 3 次请求）');
  assert.ok(elapsed >= 240, `两次 150ms 冷却应至少等待约 300ms，实际 ${elapsed}ms`);
  assert.ok(elapsed < 4000, `冷却不应过久，实际 ${elapsed}ms`);

  // TMDB 内部 limiter：独立参数、记录 429 惩罚
  const st = tmdb.status();
  assert.deepEqual(st.limiter.options, { concurrency: 2, minIntervalMs: 0, maxPerMinute: 300, cooldownMs: 8000 });
  assert.equal(st.limiter.stats.requests, 3, '每次重试都经 limiter.run');
  assert.equal(st.limiter.stats.throttled, 2);
  assert.equal(st.limiter.stats.lastThrottle, 'tmdb 429');
  assert.ok(st.limiter.cooldownMs < 100, `200 成功后冷却应基本结束，实际剩余 ${st.limiter.cooldownMs}ms`);

  // 115 全局 limiter 完全不受影响
  assert.deepEqual(globalLimiter.snapshot(), globalBefore, 'TMDB 429 冷却不应改动其它 limiter');
  let ran = false;
  const gStart = Date.now();
  await globalLimiter.run(async () => {
    ran = true;
  });
  assert.equal(ran, true);
  assert.ok(Date.now() - gStart < 300, '其它 limiter 不应被 TMDB 冷却阻塞');
  const globalAfter = globalLimiter.snapshot();
  assert.equal(globalAfter.stats.requests, 1);
  assert.equal(globalAfter.stats.throttled, 0);
  assert.equal(globalAfter.cooldownMs, 0);
  // TMDB limiter 的统计也不受全局 limiter 影响
  assert.equal(tmdb.status().limiter.stats.requests, 3);
  assert.equal(tmdb.status().limiter.stats.throttled, 2);

  assert.ok(logger.logs.all.some((m) => /返回 429，冷却 150ms 后重试（1\/2）/.test(m)), '应记录 429 冷却日志');
  assertNoSecret(logger.logs.all.join('\n'), ['RATE_KEY'], '日志');
});

test('429 Retry-After（HTTP 日期）：按日期换算冷却时间', async (t) => {
  const srv = await makeTmdbServer({
    '/search/movie': (req, res, entry, callCount) => {
      if (callCount === 1) {
        sendJson(res, 429, { status_message: 'slow down' }, { 'Retry-After': new Date(Date.now() + 1500).toUTCString() });
      } else {
        sendJson(res, 200, { results: [{ id: 1, title: '日期冷却', release_date: '2020-01-01', popularity: 1 }] });
      }
    },
  });
  t.after(() => srv.close());
  const { tmdb } = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: srv.url, tmdbKey: 'DATE_KEY' }),
    getLimits: () => ({ concurrency: 1, minIntervalMs: 0, maxPerMinute: 100, cooldownMs: 10000 }),
  });
  const startedAt = Date.now();
  const res = await tmdb.search({ mediaType: 'movie', query: '日期冷却' });
  const elapsed = Date.now() - startedAt;
  assert.equal(res.results[0].id, 1);
  assert.equal(srv.state.requests.length, 2);
  // HTTP 日期精度到秒：+1500ms 后的秒边界 → 实际等待 ∈ [500, 1500]ms（再留余量）
  assert.ok(elapsed >= 350, `HTTP 日期冷却应等待约 0.5–1.5s，实际 ${elapsed}ms`);
  assert.ok(elapsed < 4000, `HTTP 日期冷却不应过久，实际 ${elapsed}ms`);
  assert.equal(tmdb.status().limiter.stats.throttled, 1);
});

test('429 耗尽重试：3 次请求后抛出 api/rate_limited/status 429', async (t) => {
  const srv = await makeTmdbServer({
    '/search/movie': (req, res) => {
      sendJson(res, 429, { status_message: 'always limited' }, { 'Retry-After': '0.01' });
    },
  });
  t.after(() => srv.close());
  const { tmdb } = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: srv.url, tmdbKey: 'EXHAUST_KEY' }),
    getLimits: () => ({ concurrency: 1, minIntervalMs: 0, maxPerMinute: 100, cooldownMs: 5000 }),
  });
  const startedAt = Date.now();
  await assert.rejects(
    () => tmdb.search({ mediaType: 'movie', query: '一直被限流' }),
    (err) => {
      assert.equal(err.code, 'api');
      assert.equal(err.reason, 'rate_limited');
      assert.equal(err.status, 429);
      assert.match(err.message, /HTTP 429/);
      assert.match(err.message, /已重试 2 次/);
      return true;
    },
  );
  const elapsed = Date.now() - startedAt;
  assert.equal(srv.state.requests.length, 3);
  assert.ok(elapsed >= 15, `两次 10ms 冷却应至少等待约 20ms，实际 ${elapsed}ms`);
  const st = tmdb.status().limiter;
  assert.equal(st.stats.requests, 3);
  assert.equal(st.stats.throttled, 3);
  assert.equal(st.stats.lastThrottle, 'tmdb 429');
});

test('5xx：指数退避重试 2 次；耗尽后抛 upstream_5xx；401 不重试', async (t) => {
  // 前两次 500，第三次成功
  const flaky = await makeTmdbServer({
    '/search/movie': (req, res, entry, callCount) => {
      if (callCount <= 2) sendJson(res, 500, { status_message: 'boom' });
      else sendJson(res, 200, { results: [{ id: 1, title: '重试电影', release_date: '2020-01-01', popularity: 1 }] });
    },
  });
  t.after(() => flaky.close());
  const slept = [];
  const flakyTmdb = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: flaky.url, tmdbKey: 'RETRY_KEY' }),
    retryBackoffMs: 5,
    sleep: async (ms) => {
      slept.push(ms);
    },
  });
  const res = await flakyTmdb.tmdb.search({ mediaType: 'movie', query: '重试电影' });
  assert.equal(res.results[0].id, 1);
  assert.equal(flaky.state.requests.length, 3, '5xx 后应重试 2 次');
  assert.deepEqual(slept, [5, 10], '退避应为 retryBackoffMs * 2^attempt（5、10ms）');
  assert.ok(flakyTmdb.logger.logs.all.some((m) => /返回 HTTP 500，5ms 后重试（1\/2）/.test(m)));
  assert.ok(
    flakyTmdb.logger.logs.all.some((m) => /返回 HTTP 500，10ms 后重试（2\/2）/.test(m)),
    '第二次退避日志应为 10ms',
  );
  assert.equal(flakyTmdb.tmdb.status().limiter.stats.requests, 3);
  assert.equal(flakyTmdb.tmdb.status().limiter.stats.throttled, 0, '5xx 重试不应触发 429 冷却统计');

  // 始终 500 → 耗尽
  const always500b = await makeTmdbServer({
    '/search/movie': (req, res) => sendJson(res, 500, { status_message: 'down' }),
  });
  t.after(() => always500b.close());
  const slept2 = [];
  const downTmdb = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: always500b.url, tmdbKey: 'DOWN_KEY' }),
    retryBackoffMs: 5,
    sleep: async (ms) => {
      slept2.push(ms);
    },
  });
  await assert.rejects(
    () => downTmdb.tmdb.search({ mediaType: 'movie', query: '一直失败' }),
    (err) => {
      assert.equal(err.code, 'api');
      assert.equal(err.reason, 'upstream_5xx');
      assert.equal(err.status, 502);
      assert.match(err.message, /HTTP 500/);
      assert.match(err.message, /已重试 2 次/);
      return true;
    },
  );
  assert.equal(always500b.state.requests.length, 3);
  assert.deepEqual(slept2, [5, 10]);
});

// ---------------------------------------------------------------------------
// 13b. 响应体过大 / 非法 JSON
// ---------------------------------------------------------------------------

test('响应体过大（>5MB）与非法 JSON：api 错误、不重试；match 返回失败结果', async (t) => {
  // 响应体超过 5MB 上限（6.4MB）：客户端应提前中止读取
  const big = await makeTmdbServer({
    '/search/movie': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"results":[{"id":1,"title":"');
      const chunk = 'x'.repeat(64 * 1024);
      for (let i = 0; i < 100; i += 1) res.write(chunk);
      res.end('"}]}');
    },
  });
  t.after(() => big.close());
  const bigTmdb = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: big.url, tmdbKey: 'BIG_KEY' }),
    retryBackoffMs: 1,
    sleep: async () => {},
  });
  await assert.rejects(
    () => bigTmdb.tmdb.search({ mediaType: 'movie', query: '超大响应' }),
    (err) => {
      assert.equal(err.code, 'api');
      assert.equal(err.status, 502);
      assert.match(err.message, /响应体过大（超过 5MB 上限）/);
      assertNoSecret(err.message, ['BIG_KEY'], '错误文本');
      return true;
    },
  );
  assert.equal(big.state.requests.length, 1, '响应过大不应重试');
  const bigStats = bigTmdb.tmdb.status().limiter.stats;
  assert.equal(bigStats.requests, 1);
  assert.equal(bigStats.errors, 1);
  assert.equal(bigStats.throttled, 0);

  // 200 但响应不是 JSON
  const badJson = await makeTmdbServer({
    '/search/movie': (req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('not-json-at-all');
    },
  });
  t.after(() => badJson.close());
  const badJsonTmdb = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: badJson.url, tmdbKey: 'JSON_KEY' }),
  });
  await assert.rejects(
    () => badJsonTmdb.tmdb.search({ mediaType: 'movie', query: '坏 JSON' }),
    (err) => {
      assert.equal(err.code, 'api');
      assert.equal(err.reason, 'bad_json');
      assert.equal(err.status, 502);
      assert.match(err.message, /TMDB 响应不是有效的 JSON/);
      return true;
    },
  );
  assert.equal(badJson.state.requests.length, 1, '非法 JSON 不应重试');
  const m = await badJsonTmdb.tmdb.match({ mediaType: 'movie', title: '坏 JSON' });
  assert.equal(m.matched, false);
  assert.equal(m.metadata, null);
  assert.equal(m.reason, 'api');
  assert.equal(m.error.code, 'api');
  assert.equal(m.error.reason, 'bad_json');
  assert.equal(badJson.state.requests.length, 2);
});

// ---------------------------------------------------------------------------
// 14. 独立 limiter 配置与并发/间隔
// ---------------------------------------------------------------------------

test('独立 limiter：参数每次请求前从 getLimits 读取（仅 4 字段），动态生效，不影响其它 limiter', async (t) => {
  let limits = { concurrency: 2, minIntervalMs: 20, maxPerMinute: 120, cooldownMs: 5000, retry: 99, timeout: 123, other: 'x' };
  let throwLimits = false;
  const calls = [];
  const request = async (opts) => {
    calls.push(opts.url);
    const u = new URL(opts.url);
    if (u.pathname.endsWith('/configuration')) return { status: 200, headers: {}, body: { images: {} } };
    if (u.pathname.endsWith('/search/movie')) {
      return { status: 200, headers: {}, body: { results: [{ id: 1, title: 'x', release_date: '2020-01-01', popularity: 1 }] } };
    }
    return { status: 404, headers: {}, body: {} };
  };
  const globalLimiter = new RateLimiter({ concurrency: 1, minIntervalMs: 0, maxPerMinute: 6, cooldownMs: 1000 });
  const globalBefore = globalLimiter.snapshot();
  const { tmdb } = createTestTmdb(t, {
    settings: settingsWith({ tmdbBase: 'http://limits.test/3', tmdbKey: 'LIMIT_KEY' }),
    getLimits: () => {
      if (throwLimits) throw new Error('getLimits boom');
      return limits;
    },
    request,
  });

  // 第一次请求：仅取 4 个字段，额外字段不进入 limiter options
  await tmdb.search({ mediaType: 'movie', query: 'lim1' });
  let st = tmdb.status();
  assert.deepEqual(st.limiter.options, { concurrency: 2, minIntervalMs: 20, maxPerMinute: 120, cooldownMs: 5000 });
  assert.equal('retry' in st.limiter.options, false);
  assert.equal('other' in st.limiter.options, false);
  assert.equal(st.limiter.stats.requests, 1);
  assert.equal(calls.length, 1);

  // 修改 limits → 下一次请求前生效
  limits = { concurrency: 3, minIntervalMs: 0, maxPerMinute: 90, cooldownMs: 4000, retry: 1 };
  await tmdb.search({ mediaType: 'movie', query: 'lim2' });
  st = tmdb.status();
  assert.deepEqual(st.limiter.options, { concurrency: 3, minIntervalMs: 0, maxPerMinute: 90, cooldownMs: 4000 });
  assert.equal(st.limiter.stats.requests, 2);

  // minIntervalMs 生效：两个并发请求的启动间隔 ≥ 40ms（允许少量计时误差）
  limits = { concurrency: 2, minIntervalMs: 40, maxPerMinute: 100, cooldownMs: 3000 };
  const startedAt = Date.now();
  const [a, b] = await Promise.all([tmdb.testConnection(), tmdb.testConnection()]);
  const elapsed = Date.now() - startedAt;
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.ok(elapsed >= 30, `minIntervalMs=40 时两个并发请求应间隔约 40ms，实际 ${elapsed}ms`);
  assert.ok(elapsed < 2000, `不应过慢，实际 ${elapsed}ms`);
  st = tmdb.status();
  assert.equal(st.limiter.stats.requests, 4, 'testConnection 也经内部 limiter');
  assert.deepEqual(st.limiter.options, { concurrency: 2, minIntervalMs: 40, maxPerMinute: 100, cooldownMs: 3000 });

  // getLimits 抛错：请求仍可进行，保留之前的 limiter 参数（不重置为默认）
  throwLimits = true;
  await tmdb.search({ mediaType: 'movie', query: 'lim3' });
  st = tmdb.status();
  assert.deepEqual(st.limiter.options, { concurrency: 2, minIntervalMs: 40, maxPerMinute: 100, cooldownMs: 3000 });
  assert.equal(st.limiter.stats.requests, 5);
  throwLimits = false;

  // 独立 115 limiter：前后快照不变；它的运行只增加自己的统计
  assert.deepEqual(globalLimiter.snapshot(), globalBefore, 'TMDB 请求不应触碰其它 limiter');
  await globalLimiter.run(async () => {});
  const globalAfter = globalLimiter.snapshot();
  assert.equal(globalAfter.stats.requests, 1);
  assert.equal(globalAfter.stats.throttled, 0);
  assert.equal(tmdb.status().limiter.stats.requests, 5);
  assert.equal(tmdb.status().limiter.stats.throttled, 0);
  assert.equal(calls.length, 5, '3 次搜索 + 2 次 testConnection = 5 次请求');
});

// ---------------------------------------------------------------------------
// 15. parseRetryAfter 单测
// ---------------------------------------------------------------------------

test('parseRetryAfter：秒数（含小数）/ HTTP 日期 / 非法值', () => {
  assert.equal(parseRetryAfter('2'), 2000);
  assert.equal(parseRetryAfter('0.5'), 500);
  assert.equal(parseRetryAfter(' 1.25 '), 1250);
  assert.equal(parseRetryAfter('0'), 0);
  assert.equal(parseRetryAfter(30), 30000);
  assert.equal(parseRetryAfter('3', 1000), 3000);
  // HTTP 日期
  const nowMs = Date.UTC(2015, 9, 21, 7, 27, 0);
  assert.equal(parseRetryAfter('Wed, 21 Oct 2015 07:28:00 GMT', nowMs), 60000);
  assert.equal(parseRetryAfter('Wed, 21 Oct 2015 07:26:00 GMT', nowMs), 0, '过去时间夹到 0');
  // 已废弃的 asctime 格式也可被 Date.parse 识别
  assert.equal(parseRetryAfter('Wed Oct 21 07:28:00 2015 GMT', nowMs), 60000);
  // 非法
  for (const bad of [undefined, null, '', '   ', 'soon', '-1', '1e3', 'NaN']) {
    assert.equal(parseRetryAfter(bad), null, `非法 Retry-After ${JSON.stringify(bad)} 应返回 null`);
  }
  // 数组头（Node 原始头可能为数组）
  assert.equal(parseRetryAfter(['2']), 2000);
});
