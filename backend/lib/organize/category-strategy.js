'use strict';

/**
 * 影视整理 · 二级分类策略（MoviePilot 语义）
 *
 * 设计依据：docs/design/media-organize.md 4.4 节、docs/design/media-organize-dev-plan.md 5.1 节。
 * 纯 Node、零第三方依赖、自实现 YAML 子集解析；所有入口不向调用方抛异常。
 *
 * 导出：
 *   DEFAULT_YAML                     默认策略文本（与 docs/design/category-strategy-default.yaml 逐字节一致）
 *   DEFAULT_STRATEGY_YAML            同上别名
 *   DEFAULT_STRATEGY                 同上别名（兼容 manager.builtinYaml 候选）
 *   hashStrategy(yaml)               sha256 hex（与 manager.hashYaml 公式一致）
 *   parseStrategyYaml(text)          -> { categories: { movie: Category[], tv: Category[] }, errors, warnings }
 *   validateStrategy(text)           -> { ok, errors, warnings, categories: { movie, tv }, parsed }
 *   matchCategory(categories, mediaType, metadata) -> { category, matched, index }
 *   resolveCategory({ strategy, mediaType, metadata, categoryEnabled, forceCategory? }) -> { category, reason }
 *   normalizeMetadata(mediaType, metadata) / buildMetadata(mediaType, metadata) 元数据归一化辅助
 *
 * Category: { name, line, conditions: [{ field, line, values: [{ negate, range, items, min?, max? }] }], unconditional }
 *   values[] 是条件的取值组：
 *   - 普通值：逗号分隔的同类项合并进同一组 items（如 original_language: 'zh,cn,bo,za' =>
 *     [{ negate:false, range:false, items:['zh','cn','bo','za'] }]），组内 OR；
 *   - 排除项 `!`：单独成组（negate:true），连续同类排除项合并进同一组 items，组内 OR；
 *   - 范围：单独成组（range:true）；数值范围额外带 min/max（闭区间，含端点），items 保留端点原文本；
 *     非数字范围（语言/国家）按首尾两个值匹配（items 为两个端点）。
 *   条件内多组之间：至少命中一个正向组，且不命中任何排除组；只有排除组时=字段存在且不命中任一排除组。
 *
 * 匹配语义（主方案 4.4.2 / 开发计划 5.1）：
 *   - movie / tv 各自从上到下匹配，命中第一条即停止；无条件分类直接命中；
 *   - 同分类多条件 AND；单条件多值 OR；`!` 排除：
 *       正反混合 => 至少命中一个正向值，且不命中任何排除值；
 *       只有排除值 => 字段存在（非空）且不等于任何排除值；
 *   - 字段缺失/为空 => 该条件不命中（即使只有 `!` 排除）；
 *   - 空值条件（genre_ids: 后面没写 / 空字符串 / ~ / null）视为该条件不存在，不报错；
 *     分类没有任何有效条件时为无条件兜底；
 *   - 无 TMDB 元数据（null/undefined/{} 等）：不套用条件；存在 `未分类` => `未分类`，否则 ''；
 *   - 有元数据但无分类命中：存在 `未分类` => `未分类`，否则 ''；
 *   - matched = category !== ''（`未分类` 兜底也算匹配到分类）；index 为命中分类下标，空为 -1。
 *
 * resolveCategory 的 reason 取值：
 *   'disabled' | 'invalid-media-type' | 'forced' | 'invalid-strategy' | 'matched' | 'no-metadata' |
 *   'fallback' | 'no-match' | 'error'。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_YAML_FILE = 'category-strategy-default.yaml';

const MEDIA_TYPES = ['movie', 'tv'];
const CATEGORY_NAME_MAX = 80;
const CATEGORY_NAME_FORBIDDEN_RE = /[\/\\:*?"<>|\u0000-\u001f\u007f]/;
const FIELD_NAME_RE = /^[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?$/;
const YEAR_MIN = 1800;
const YEAR_MAX = 2100;
const GENRE_ID_MIN = 1;
const GENRE_ID_MAX = 99999;
const RATING_MIN = 0;
const RATING_MAX = 10;
const NUMERIC_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const TOKEN_RE = /^[A-Za-z0-9_]+$/;

// 这些元数据键只是“辅助信息”，不代表 TMDB 分类元数据存在
const IGNORE_META_KEYS = new Set([
  'raw', 'mediaType', 'tmdbid', 'imdbid', 'id', 'season', 'episode',
  'episode_title', 'episodeTitle', 'season_year', 'seasonYear',
]);

function emptyCategories() {
  return { movie: [], tv: [] };
}

// ---------------------------------------------------------------------------
// 默认 YAML（懒加载并缓存；文件缺失时返回 ''，由 manager 兜底）
// ---------------------------------------------------------------------------

let defaultYamlCache = null;
function getDefaultYaml() {
  if (defaultYamlCache === null) {
    try {
      defaultYamlCache = fs.readFileSync(path.join(__dirname, DEFAULT_YAML_FILE), 'utf8');
    } catch {
      defaultYamlCache = '';
    }
  }
  return defaultYamlCache;
}

function hashStrategy(yaml) {
  // 与 manager.js 的 hashYaml 完全一致（计划 strategyHash 需可比对）
  return crypto.createHash('sha256').update(String(yaml || '')).digest('hex');
}

// ---------------------------------------------------------------------------
// YAML 子集解析
//   支持：缩进映射（任意一致缩进）、`key: value` / `key:`、`#` 整行/行内注释（引号外且前有空白）、
//         空行、单/双引号字符串、数字、空值（空 / ~ / null）。
//   不支持并报错（带行号）：列表 `- item`、锚点/别名 `&`/`*`、块标量 `|`/`>`、
//         行内映射 `{}` / 行内列表 `[]`、Tab 缩进、重复键、非法缩进、多文档 `---`（非首行）/`...`。
// ---------------------------------------------------------------------------

function decodeDoubleQuoted(inner) {
  return inner.replace(/\\(["\\/bfnrt])/g, (m, ch) => ({
    '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t',
  }[ch] || ch));
}

// 去掉行内注释：# 在引号外且前面是空白（或行首）才算注释
function stripInlineComment(text) {
  let out = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      out += ch;
      if (quote === '"' && ch === '\\') {
        if (i + 1 < text.length) { out += text[i + 1]; i += 1; }
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; out += ch; continue; }
    if (ch === '#' && (i === 0 || text[i - 1] === ' ' || text[i - 1] === '\t')) break;
    out += ch;
  }
  return out;
}

function parseKey(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return null;
  if (s[0] === '"' || s[0] === "'") {
    const q = s[0];
    if (s.length < 2 || s[s.length - 1] !== q) return null;
    const inner = s.slice(1, -1);
    return q === '"' ? decodeDoubleQuoted(inner) : inner.replace(/''/g, "'");
  }
  return s;
}

function findMappingColon(body) {
  const first = body[0];
  if (first === '"' || first === "'") {
    let i = 1;
    for (; i < body.length; i++) {
      if (first === '"' && body[i] === '\\') { i += 1; continue; }
      if (body[i] === first) break;
    }
    if (i >= body.length) return -1;
    let j = i + 1;
    while (j < body.length && (body[j] === ' ' || body[j] === '\t')) j += 1;
    if (body[j] === ':') return j;
    return -1;
  }
  for (let i = 0; i < body.length; i++) {
    if (body[i] === ':') {
      const next = body[i + 1];
      if (next === undefined || next === ' ' || next === '\t') return i;
    }
  }
  return -1;
}

function parseScalar(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { value: null, quoted: false };
  const q = s[0];
  if (q === '"' || q === "'") {
    let end = -1;
    for (let i = 1; i < s.length; i++) {
      if (q === '"' && s[i] === '\\') { i += 1; continue; }
      if (s[i] === q) { end = i; break; }
    }
    if (end < 0) return { value: s, quoted: false, unterminated: true };
    const inner = s.slice(1, end);
    return {
      value: q === '"' ? decodeDoubleQuoted(inner) : inner.replace(/''/g, "'"),
      quoted: true,
    };
  }
  if (/^(?:~|null|Null|NULL)$/.test(s)) return { value: null, quoted: false };
  if (/^[+-]?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(s)) return { value: Number(s), quoted: false };
  return { value: s, quoted: false };
}

function isListLike(text) {
  return text === '-' || text.startsWith('- ') || text.startsWith('-\t');
}

function parseYamlDoc(input) {
  const errors = [];
  const root = { type: 'map', entries: [], line: 1, indent: 0 };
  let text = input == null ? '' : String(input);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const lines = text.split(/\r\n|\n|\r/);
  // 栈帧：{ node, indent, parentIndent }；indent 为 null 表示“刚遇到 key:，子映射缩进待定”
  const stack = [{ node: root, indent: 0, parentIndent: -1 }];

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const rawLine = lines[i];
    if (rawLine.trim() === '') continue;
    const ws = (/^[ \t]*/.exec(rawLine) || [''])[0];
    const content = rawLine.slice(ws.length).trimEnd();
    if (content === '' || content.startsWith('#')) continue; // 整行注释/空行（含 tab 缩进的纯注释行）
    if (ws.includes('\t')) {
      errors.push({ line: lineNo, message: `缩进不能使用制表符（Tab），请使用空格（第 ${lineNo} 行）` });
      continue;
    }
    const body = stripInlineComment(content).trim();
    if (body === '') continue;
    const I = ws.length;

    if (/^---(?:\s|$)/.test(body)) {
      if (root.entries.length > 0) {
        errors.push({ line: lineNo, message: `不支持 YAML 多文档分隔符 "---"（第 ${lineNo} 行）` });
      }
      continue;
    }
    if (/^\.\.\.(?:\s|$)/.test(body)) {
      errors.push({ line: lineNo, message: `不支持 YAML 文档结束符 "..."（第 ${lineNo} 行）` });
      continue;
    }

    // 1) 处理待定子映射：下一行缩进更深则归入该子映射，否则它是空映射（无条件分类/空类型）
    while (stack.length > 1 && stack[stack.length - 1].indent === null) {
      const top = stack[stack.length - 1];
      if (I > top.parentIndent) { top.indent = I; break; }
      stack.pop();
    }
    // 2) 对齐到当前缩进层级
    if (I === 0) {
      while (stack.length > 1) stack.pop();
    } else {
      while (stack.length > 1 && stack[stack.length - 1].indent > I) stack.pop();
      if (stack.length === 1 && I > root.indent) {
        errors.push({ line: lineNo, message: `缩进错误：第 ${lineNo} 行缩进 ${I} 个空格，但顶层键必须为 0 缩进` });
        continue;
      }
      if (stack[stack.length - 1].indent !== I) {
        errors.push({ line: lineNo, message: `缩进错误：第 ${lineNo} 行缩进 ${I} 个空格，与当前层级缩进 ${stack[stack.length - 1].indent} 不一致` });
        continue;
      }
    }

    // 3) 不支持的 YAML 结构（行级）
    if (body[0] === '[' || body[0] === '{') {
      errors.push({ line: lineNo, message: `不支持 YAML 行内集合（"${body[0]}"）：第 ${lineNo} 行` });
      continue;
    }
    if (body[0] === '&' || body[0] === '*') {
      errors.push({ line: lineNo, message: `不支持 YAML 锚点/别名（"${body[0]}"）：第 ${lineNo} 行` });
      continue;
    }
    if (body[0] === '|' || body[0] === '>') {
      errors.push({ line: lineNo, message: `不支持 YAML 块标量（"${body[0]}"）：第 ${lineNo} 行` });
      continue;
    }
    if (isListLike(body)) {
      errors.push({ line: lineNo, message: `不支持 YAML 列表项（"- "）：第 ${lineNo} 行` });
      continue;
    }

    // 4) 映射行
    const colon = findMappingColon(body);
    if (colon < 0) {
      errors.push({ line: lineNo, message: `无法解析的行（第 ${lineNo} 行）：应为 "key: value" 或 "key:" 形式` });
      continue;
    }
    const keyRaw = body.slice(0, colon).trim();
    const key = parseKey(keyRaw);
    if (key === null) {
      errors.push({ line: lineNo, message: `非法键名 "${keyRaw}"（第 ${lineNo} 行）：键不能为空或引号未闭合` });
      continue;
    }
    const rest = body.slice(colon + 1).trim();
    const topFrame = stack[stack.length - 1];
    if (rest === '') {
      const child = { type: 'map', entries: [], line: lineNo, indent: null };
      topFrame.node.entries.push({ key, line: lineNo, indent: I, value: child });
      stack.push({ node: child, indent: null, parentIndent: I });
      continue;
    }
    if (rest[0] === '[' || rest[0] === '{') {
      errors.push({ line: lineNo, message: `不支持 YAML 行内集合（"${rest[0]}"）：第 ${lineNo} 行` });
      continue;
    }
    if (rest[0] === '&' || rest[0] === '*') {
      errors.push({ line: lineNo, message: `不支持 YAML 锚点/别名（"${rest[0]}"）：第 ${lineNo} 行` });
      continue;
    }
    if (rest[0] === '|' || rest[0] === '>') {
      errors.push({ line: lineNo, message: `不支持 YAML 块标量（"${rest[0]}"）：第 ${lineNo} 行` });
      continue;
    }
    if (isListLike(rest)) {
      errors.push({ line: lineNo, message: `不支持 YAML 列表项（"- "）：第 ${lineNo} 行` });
      continue;
    }
    const sc = parseScalar(rest);
    if (sc.unterminated) {
      errors.push({ line: lineNo, message: `引号未闭合（第 ${lineNo} 行）：值缺少结束引号` });
      continue;
    }
    topFrame.node.entries.push({
      key,
      line: lineNo,
      indent: I,
      value: { type: 'scalar', value: sc.value, quoted: sc.quoted, line: lineNo },
    });
  }
  return { root, errors };
}

// ---------------------------------------------------------------------------
// 字段 / 取值校验
// ---------------------------------------------------------------------------

function fieldKind(field) {
  switch (field) {
    case 'release_year': return 'year';
    case 'genre_ids': return 'genre';
    case 'vote_average': return 'rating';
    case 'original_language': return 'language';
    case 'origin_country':
    case 'production_countries': return 'country';
    default: return 'generic';
  }
}

// 拆分范围：`a-b`（设计文档写法）或 `a~b`（兼容写法）；只允许单个分隔符且两端非空
function splitRangeText(s) {
  for (const sep of ['~', '-']) {
    if (s.includes(sep)) {
      const parts = s.split(sep);
      if (parts.length !== 2) return { error: true };
      return { lo: parts[0].trim(), hi: parts[1].trim() };
    }
  }
  return { single: s };
}

function parseNumericValue(field, raw, fLine, err) {
  const s = String(raw == null ? '' : raw).trim();
  if (field === 'release_year') {
    if (!/^\d{4}$/.test(s)) {
      err(fLine, `字段 "release_year" 的值 "${s}" 非法（第 ${fLine} 行）：应为 4 位年份（如 2020）`);
      return null;
    }
    const n = Number(s);
    if (n < YEAR_MIN || n > YEAR_MAX) {
      err(fLine, `字段 "release_year" 的值 "${s}" 超出范围（第 ${fLine} 行）：应在 1800-2100 之间`);
      return null;
    }
    return s;
  }
  if (field === 'genre_ids') {
    if (!/^[+-]?\d+$/.test(s)) {
      err(fLine, `字段 "genre_ids" 的值 "${s}" 非法（第 ${fLine} 行）：应为数字类型 ID（如 16）`);
      return null;
    }
    const n = Number(s);
    if (n < GENRE_ID_MIN || n > GENRE_ID_MAX) {
      err(fLine, `字段 "genre_ids" 的值 "${s}" 超出范围（第 ${fLine} 行）：应在 1-99999 之间`);
      return null;
    }
    return String(n);
  }
  // vote_average
  if (!NUMERIC_RE.test(s)) {
    err(fLine, `字段 "vote_average" 的值 "${s}" 非法（第 ${fLine} 行）：应为数字（0-10）`);
    return null;
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n < RATING_MIN || n > RATING_MAX) {
    err(fLine, `字段 "vote_average" 的值 "${s}" 超出范围（第 ${fLine} 行）：应在 0-10 之间`);
    return null;
  }
  return String(n);
}

function parseTokenValue(field, raw, fLine, err) {
  const s = String(raw == null ? '' : raw).trim();
  if (!TOKEN_RE.test(s)) {
    const what = field === 'original_language'
      ? '语言代码（如 zh、en、ja）'
      : '国家/地区代码（如 CN、US、JP）';
    err(fLine, `字段 "${field}" 的值 "${s}" 非法（第 ${fLine} 行）：应为字母/数字/下划线组成的${what}`);
    return null;
  }
  return field === 'original_language' ? s.toLowerCase() : s.toUpperCase();
}

/**
 * 解析单个取值项（已去掉 `!` 前缀），返回 value group：
 *   { negate:boolean, range:boolean, items:[string], min?:number, max?:number }
 */
function buildValueGroup(field, raw, negate, fLine, err) {
  const s = String(raw == null ? '' : raw).trim();
  const kind = fieldKind(field);

  if (kind === 'year' || kind === 'genre' || kind === 'rating') {
    const sp = splitRangeText(s);
    if (sp.error) {
      err(fLine, `字段 "${field}" 的范围 "${s}" 非法（第 ${fLine} 行）：范围应形如 "2020-2022"`);
      return null;
    }
    if (sp.single !== undefined) {
      const v = parseNumericValue(field, s, fLine, err);
      if (v === null) return null;
      return { negate, range: false, items: [v] };
    }
    if (sp.lo === '' || sp.hi === '') {
      err(fLine, `字段 "${field}" 的范围 "${s}" 非法（第 ${fLine} 行）：缺少起始值或结束值`);
      return null;
    }
    const lo = parseNumericValue(field, sp.lo, fLine, err);
    const hi = parseNumericValue(field, sp.hi, fLine, err);
    if (lo === null || hi === null) return null;
    if (Number(lo) > Number(hi)) {
      err(fLine, `字段 "${field}" 的范围 "${s}" 非法（第 ${fLine} 行）：起始值 ${lo} 不能大于结束值 ${hi}`);
      return null;
    }
    return { negate, range: true, items: [lo, hi], min: Number(lo), max: Number(hi) };
  }

  if (kind === 'language' || kind === 'country') {
    const sp = splitRangeText(s);
    if (sp.error) {
      err(fLine, `字段 "${field}" 的范围 "${s}" 非法（第 ${fLine} 行）：非数字范围应形如 "zh-ja" 或 "CN-TW"`);
      return null;
    }
    if (sp.single !== undefined) {
      const v = parseTokenValue(field, s, fLine, err);
      if (v === null) return null;
      return { negate, range: false, items: [v] };
    }
    if (sp.lo === '' || sp.hi === '') {
      err(fLine, `字段 "${field}" 的范围 "${s}" 非法（第 ${fLine} 行）：缺少起始值或结束值`);
      return null;
    }
    const lo = parseTokenValue(field, sp.lo, fLine, err);
    const hi = parseTokenValue(field, sp.hi, fLine, err);
    if (lo === null || hi === null) return null;
    // 非数字范围按首尾两个值匹配（MoviePilot 行为）；不展开中间值
    return { negate, range: true, items: [lo, hi] };
  }

  // 其他 TMDB 字段（含点路径）：数字范围按数值闭区间，否则按字面量（不区分大小写）
  const m = /^(-?\d+(?:\.\d+)?)\s*[-~]\s*(-?\d+(?:\.\d+)?)$/.exec(s);
  if (m) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
    if (lo > hi) {
      err(fLine, `字段 "${field}" 的范围 "${s}" 非法（第 ${fLine} 行）：起始值 ${m[1]} 不能大于结束值 ${m[2]}`);
      return null;
    }
    return { negate, range: true, items: [String(lo), String(hi)], min: lo, max: hi };
  }
  return { negate, range: false, items: [s] };
}

// ---------------------------------------------------------------------------
// 语义校验：从 YAML 语法树构建 categories / errors / warnings
// ---------------------------------------------------------------------------

function buildFromRoot(root, parseErrors) {
  const errors = [];
  for (const e of (parseErrors || [])) errors.push({ line: e.line, message: e.message });
  const warnings = [];
  const categories = emptyCategories();
  const addError = (line, message) => errors.push({ line: Number.isFinite(line) ? line : 0, message });
  const addWarning = (line, message) => warnings.push({ line: Number.isFinite(line) ? line : 0, message });

  const rootEntries = root && Array.isArray(root.entries) ? root.entries : [];
  const seenTop = new Map();
  const typeEntries = [];
  for (const entry of rootEntries) {
    const key = entry.key;
    if (key !== 'movie' && key !== 'tv') {
      addError(entry.line, `不支持的顶层键 "${key}"（第 ${entry.line} 行）：仅支持 "movie" 与 "tv"`);
      continue;
    }
    if (seenTop.has(key)) {
      addError(entry.line, `重复的顶层键 "${key}"（第 ${entry.line} 行，首次出现在第 ${seenTop.get(key)} 行）`);
      continue;
    }
    seenTop.set(key, entry.line);
    typeEntries.push(entry);
  }

  const finish = () => {
    errors.sort((a, b) => a.line - b.line);
    warnings.sort((a, b) => a.line - b.line);
    return { categories, errors, warnings };
  };

  if (typeEntries.length === 0) {
    if (errors.length === 0) addError(1, '策略为空：未定义 movie 或 tv 分类');
    return finish();
  }

  const typeMap = new Map(typeEntries.map((e) => [e.key, e]));
  for (const mediaType of MEDIA_TYPES) {
    const typeEntry = typeMap.get(mediaType);
    if (!typeEntry) {
      addWarning(1, `策略未定义 "${mediaType}" 分类（缺少 "${mediaType}" 顶层键）：该类型不建分类目录`);
      continue;
    }
    if (!typeEntry.value || typeEntry.value.type !== 'map') {
      addError(typeEntry.line, `顶层键 "${mediaType}" 必须为缩进映射（第 ${typeEntry.line} 行）：形如 "${mediaType}:" 后换行缩进定义分类`);
      continue;
    }
    const catEntries = typeEntry.value.entries || [];
    if (catEntries.length === 0) {
      addWarning(typeEntry.line, `"${mediaType}" 下未定义任何分类：该类型不建分类目录`);
      continue;
    }

    const list = categories[mediaType];
    const nameLines = new Map();
    for (const catEntry of catEntries) {
      const name = String(catEntry.key == null ? '' : catEntry.key);
      const line = catEntry.line;
      if (name.trim() === '') { addError(line, `分类名不能为空（第 ${line} 行）`); continue; }
      if (name === '.' || name === '..') { addError(line, `非法分类名 "${name}"（第 ${line} 行）：不能为 "." 或 ".."`); continue; }
      if (CATEGORY_NAME_FORBIDDEN_RE.test(name)) {
        addError(line, `非法分类名 "${name}"（第 ${line} 行）：不能包含 / \\ : * ? " < > | 或控制字符`);
        continue;
      }
      if ([...name].length > CATEGORY_NAME_MAX) {
        addError(line, `非法分类名 "${name}"（第 ${line} 行）：长度不能超过 ${CATEGORY_NAME_MAX} 个字符`);
        continue;
      }
      if (nameLines.has(name)) {
        addError(line, `分类名重复："${mediaType}" 下已存在分类 "${name}"（第 ${line} 行，首次定义在第 ${nameLines.get(name)} 行）`);
        continue;
      }
      if (!catEntry.value || catEntry.value.type !== 'map') {
        addError(line, `分类 "${name}" 缺少条件映射（第 ${line} 行）：分类名后应为 ":" 并缩进定义条件；无条件分类请直接写 "${name}:"`);
        continue;
      }
      nameLines.set(name, line);

      const cat = { name, line, conditions: [], unconditional: false };
      const errBefore = errors.length;
      const fieldEntries = catEntry.value.entries || [];
      const seenFields = new Map();
      for (const fe of fieldEntries) {
        const field = String(fe.key == null ? '' : fe.key);
        const fLine = fe.line;
        if (!FIELD_NAME_RE.test(field)) {
          addError(fLine, `非法字段名 "${field}"（第 ${fLine} 行）：仅支持小写字母/数字/下划线，可带一层点路径（如 belongs_to_collection.name）`);
          continue;
        }
        if (seenFields.has(field)) {
          addError(fLine, `重复字段 "${field}"（第 ${fLine} 行，首次出现在第 ${seenFields.get(field)} 行）：同一分类内每个字段只能出现一次`);
          continue;
        }
        seenFields.set(field, fLine);

        let rawValue;
        if (fe.value && fe.value.type === 'scalar') rawValue = fe.value.value;
        else if (fe.value && fe.value.type === 'map' && (fe.value.entries || []).length === 0) rawValue = null;
        else rawValue = undefined;
        if (rawValue === undefined) {
          addError(fLine, `字段 "${field}" 不支持嵌套映射（第 ${fLine} 行）：值应为字符串或数字`);
          continue;
        }
        if (rawValue === null || (typeof rawValue === 'string' && rawValue.trim() === '')) {
          // 空值条件视为该条件不存在（设计 4.4.2 / 开发计划 5.1），不报错
          continue;
        }

        const parts = String(rawValue).split(',');
        const rawGroups = [];
        for (const partRaw of parts) {
          let part = partRaw.trim();
          if (part === '') continue; // 逗号分隔的空项忽略
          let negate = false;
          if (part.startsWith('!')) {
            negate = true;
            part = part.slice(1).trim();
            if (part === '') {
              addError(fLine, `字段 "${field}" 的 "!" 后缺少值（第 ${fLine} 行）`);
              continue;
            }
          }
          const group = buildValueGroup(field, part, negate, fLine, addError);
          if (group) rawGroups.push(group);
        }
        // 合并：非范围的同类（同为正向 / 同为排除）普通值合并进同一组的 items；范围各自成组。
        // 这样 values 形状稳定：华语四语言 = 1 组 items:['zh','cn','bo','za']；'en,!ja' = 正向组 + 排除组。
        const groups = [];
        const singleByNegate = new Map();
        for (const g of rawGroups) {
          if (g.range) { groups.push(g); continue; }
          const key = g.negate ? 'neg' : 'pos';
          let existing = singleByNegate.get(key);
          if (!existing) {
            existing = { negate: g.negate, range: false, items: [] };
            singleByNegate.set(key, existing);
            groups.push(existing);
          }
          for (const it of g.items) {
            if (!existing.items.includes(it)) existing.items.push(it);
          }
        }
        if (groups.length === 0) continue;
        cat.conditions.push({ field, line: fLine, values: groups });
      }

      // 只有“完全没有字段项且无错误”的分类才是无条件兜底；
      // 字段全非法（如 ! 空值/非法范围）时不当作兜底，避免坏策略直接命中所有条目。
      cat.unconditional = cat.conditions.length === 0 && errors.length === errBefore;
      list.push(cat);
    }

    // 兜底顺序警告
    const uncond = list.filter((c) => c.unconditional);
    const lastEntry = list[list.length - 1];
    for (const c of uncond) {
      if (c !== lastEntry) addWarning(c.line, `无条件分类 "${c.name}" 不在最后：其后的分类将永远不会被命中`);
    }
    if (uncond.length > 1) {
      const lastUncond = uncond[uncond.length - 1];
      addWarning(lastUncond.line, `无条件分类多于一个（${uncond.map((c) => `"${c.name}"`).join('、')}）：仅最后一个生效`);
    }
  }
  return finish();
}

// ---------------------------------------------------------------------------
// 元数据归一化
// ---------------------------------------------------------------------------

function isPresent(v) {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'number') return Number.isFinite(v);
  return true;
}

function firstValue(...values) {
  for (const v of values) {
    if (isPresent(v)) return v;
  }
  return undefined;
}

function canonNumber(v) {
  const s = String(v == null ? '' : v).trim();
  if (/^[+-]?\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return String(n);
  }
  return s;
}

function toIdList(value) {
  const out = [];
  const push = (item) => {
    if (item === null || item === undefined) return;
    if (typeof item === 'object') {
      const id = item.id !== undefined ? item.id : item.genre_id;
      if (id !== null && id !== undefined && String(id).trim() !== '') out.push(canonNumber(id));
      return;
    }
    const s = String(item).trim();
    if (s !== '') out.push(canonNumber(s));
  };
  if (Array.isArray(value)) {
    for (const it of value) push(it);
  } else if (typeof value === 'string' && /[,\s]/.test(value.trim())) {
    for (const p of value.split(/[,\s]+/)) push(p);
  } else {
    push(value);
  }
  return out;
}

function toCodeList(value, upper) {
  const out = [];
  const push = (item) => {
    if (item === null || item === undefined) return;
    if (typeof item === 'object') {
      const code = item.iso_3166_1 !== undefined ? item.iso_3166_1
        : (item.code !== undefined ? item.code : (item.name !== undefined ? item.name : ''));
      const s = String(code == null ? '' : code).trim();
      if (s !== '') out.push(upper ? s.toUpperCase() : s);
      return;
    }
    const s = String(item).trim();
    if (s !== '') out.push(upper ? s.toUpperCase() : s);
  };
  if (Array.isArray(value)) {
    for (const it of value) push(it);
  } else if (typeof value === 'string') {
    const t = value.trim();
    if (t !== '') {
      for (const p of t.split(',')) push(p.trim());
    }
  } else {
    push(value);
  }
  return out;
}

function getPath(obj, pathParts) {
  let cur = obj;
  for (const seg of pathParts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[seg];
  }
  return cur;
}

/**
 * 归一化 TMDB 元数据（幂等；不修改入参）。
 * 兼容 tmdb.js 的归一化结果、TMDB 原始详情、以及手工构造的简化 metadata（含 raw）。
 * 参数支持 (mediaType, metadata) 或 (metadata) 单参形式。
 */
function normalizeMetadata(mediaType, metadata) {
  let mt = mediaType;
  let md = metadata;
  if (md === undefined && mt && typeof mt === 'object' && !Array.isArray(mt)) {
    md = mt;
    mt = '';
  }
  let resolvedType = (mt === 'movie' || mt === 'tv') ? mt : '';
  if (!md || typeof md !== 'object' || Array.isArray(md)) return { mediaType: resolvedType, raw: {} };
  if (!resolvedType) {
    if (md.mediaType === 'movie' || md.mediaType === 'tv') resolvedType = md.mediaType;
    else if (md.type === 'movie' || md.type === 'tv') resolvedType = md.type;
  }
  const raw = (md.raw && typeof md.raw === 'object' && !Array.isArray(md.raw)) ? md.raw : {};
  const out = { ...md };
  out.raw = raw;
  if (resolvedType) out.mediaType = resolvedType;

  const title = firstValue(md.title, md.name, raw.title, raw.name);
  if (title !== undefined) out.title = String(title);
  const origTitle = firstValue(md.original_title, md.originalTitle, raw.original_title, raw.original_name);
  if (origTitle !== undefined) out.original_title = String(origTitle);

  const releaseDate = firstValue(md.release_date, raw.release_date);
  const firstAirDate = firstValue(md.first_air_date, raw.first_air_date);
  if (releaseDate !== undefined) out.release_date = String(releaseDate);
  if (firstAirDate !== undefined) out.first_air_date = String(firstAirDate);

  const dateCandidates = resolvedType === 'tv'
    ? [firstAirDate, releaseDate, md.year, md.release_year, md.releaseYear]
    : [releaseDate, firstAirDate, md.year, md.release_year, md.releaseYear];
  let year4 = '';
  for (const cand of dateCandidates) {
    if (cand === null || cand === undefined) continue;
    const m = /(\d{4})/.exec(String(cand));
    if (m) { year4 = m[1]; break; }
  }
  if (year4) {
    out.release_year = year4;
    if (!isPresent(md.year)) out.year = Number(year4);
  } else {
    out.release_year = '';
  }

  out.genre_ids = toIdList(firstValue(md.genre_ids, md.genres, raw.genre_ids, raw.genres));

  const lang = firstValue(md.original_language, raw.original_language);
  out.original_language = lang === undefined ? '' : String(lang).trim().toLowerCase();

  out.origin_country = toCodeList(firstValue(md.origin_country, raw.origin_country), true);
  out.production_countries = toCodeList(firstValue(md.production_countries, raw.production_countries), true);

  const status = firstValue(md.status, raw.status);
  if (status !== undefined) out.status = String(status);
  const typeVal = firstValue(md.type, raw.type);
  if (typeVal !== undefined) out.type = (typeof typeVal === 'number') ? typeVal : String(typeVal);
  const vote = firstValue(md.vote_average, md.voteAverage, raw.vote_average);
  if (vote !== undefined) {
    if (typeof vote === 'number') out.vote_average = vote;
    else {
      const s = String(vote).trim();
      out.vote_average = NUMERIC_RE.test(s) ? Number(s) : s;
    }
  }
  return out;
}

function buildMetadata(mediaType, metadata) {
  return normalizeMetadata(mediaType, metadata);
}

// 是否存在可用的 TMDB 元数据（null / undefined / {} / 仅 mediaType 等视为无元数据）
function metadataHasData(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false;
  const raw = metadata.raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length > 0) return true;
  for (const key of Object.keys(metadata)) {
    if (IGNORE_META_KEYS.has(key)) continue;
    if (isPresent(metadata[key])) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 匹配
// ---------------------------------------------------------------------------

function fieldValues(field, meta) {
  switch (field) {
    case 'release_year': return meta.release_year ? [String(meta.release_year)] : [];
    case 'genre_ids': return Array.isArray(meta.genre_ids) ? meta.genre_ids.map((v) => String(v)) : [];
    case 'original_language': return meta.original_language ? [String(meta.original_language)] : [];
    case 'origin_country': return Array.isArray(meta.origin_country) ? meta.origin_country.map((v) => String(v)) : [];
    case 'production_countries': return Array.isArray(meta.production_countries) ? meta.production_countries.map((v) => String(v)) : [];
    case 'vote_average': return isPresent(meta.vote_average) ? [String(meta.vote_average)] : [];
    default: break;
  }
  // 其他字段（含点路径）：优先 metadata.raw，其次 metadata 顶层
  const pathParts = String(field).split('.');
  const raw = (meta.raw && typeof meta.raw === 'object' && !Array.isArray(meta.raw)) ? meta.raw : null;
  let value;
  if (raw) {
    const rv = getPath(raw, pathParts);
    const emptyObject = rv && typeof rv === 'object' && !Array.isArray(rv) && Object.keys(rv).length === 0;
    if (isPresent(rv) && !emptyObject) value = rv;
  }
  if (value === undefined) {
    const mv = getPath(meta, pathParts);
    if (isPresent(mv)) value = mv;
  }
  return coerceGenericValues(value);
}

function coerceGenericValues(value) {
  if (value === null || value === undefined) return [];
  const arr = Array.isArray(value) ? value : [value];
  const out = [];
  for (const item of arr) {
    if (item === null || item === undefined) continue;
    // 对象（非数组）不猜测结构，按缺失处理
    if (typeof item === 'object') continue;
    const s = String(item).trim();
    if (s !== '') out.push(s);
  }
  return out;
}

function valuesEqual(field, a, b) {
  const as = String(a == null ? '' : a).trim();
  const bs = String(b == null ? '' : b).trim();
  const kind = fieldKind(field);
  const numericField = kind === 'year' || kind === 'genre' || kind === 'rating';
  if (numericField || (NUMERIC_RE.test(as) && NUMERIC_RE.test(bs))) {
    if (NUMERIC_RE.test(as) && NUMERIC_RE.test(bs)) return Number(as) === Number(bs);
  }
  return as.toLowerCase() === bs.toLowerCase();
}

function valueGroupMatches(group, field, metaValues) {
  // 数值范围：闭区间数值比较（2020-2022 含 2020/2021/2022；16-18 含 16/17/18）
  if (group.range && typeof group.min === 'number' && typeof group.max === 'number') {
    return metaValues.some((v) => {
      const s = String(v).trim();
      if (!NUMERIC_RE.test(s)) return false;
      const n = Number(s);
      return n >= group.min && n <= group.max;
    });
  }
  // 普通取值 / 非数字范围：按 items 逐项比较（非数字范围 items 即首尾两个端点）
  const items = Array.isArray(group.items) ? group.items : [];
  if (items.length === 0) return false;
  return metaValues.some((v) => items.some((it) => valuesEqual(field, v, it)));
}

function conditionMatches(condition, meta) {
  const field = condition.field;
  const metaValues = fieldValues(field, meta);
  // 字段缺失/为空：该条件不命中（即使只有 ! 排除）
  if (metaValues.length === 0) return false;
  const groups = Array.isArray(condition.values) ? condition.values : [];
  if (groups.length === 0) return true;
  const positives = groups.filter((g) => !g.negate);
  const negatives = groups.filter((g) => g.negate);
  const anyPositive = positives.length > 0
    && positives.some((g) => valueGroupMatches(g, field, metaValues));
  const anyNegative = negatives.length > 0
    && negatives.some((g) => valueGroupMatches(g, field, metaValues));
  if (positives.length > 0 && negatives.length > 0) return anyPositive && !anyNegative;
  if (positives.length > 0) return anyPositive;
  if (negatives.length > 0) return !anyNegative; // 字段存在（已检查）且不等于任何排除值
  return true;
}

function categoryMatches(category, meta) {
  if (!category || typeof category !== 'object') return false;
  if (category.unconditional === true) return true;
  const conditions = Array.isArray(category.conditions) ? category.conditions : [];
  if (conditions.length === 0) return category.unconditional !== false;
  return conditions.every((c) => conditionMatches(c, meta));
}

// categories 兼容：{movie,tv} / parse 结果 / validate 结果 / {categories} / {strategy} / 扁平数组 / 原始 YAML
function categoryListFor(input, mediaType) {
  if (input === null || input === undefined) return [];
  if (typeof input === 'string') {
    const parsed = parseStrategyYaml(input);
    return categoryListFor(parsed.categories, mediaType);
  }
  if (Array.isArray(input)) {
    return input.filter((c) => c && typeof c === 'object' && (!c.mediaType || c.mediaType === mediaType));
  }
  if (typeof input === 'object') {
    if (Array.isArray(input[mediaType])) return input[mediaType];
    if (Array.isArray(input.movie) || Array.isArray(input.tv)) return [];
    if (input.categories !== undefined && input.categories !== input) return categoryListFor(input.categories, mediaType);
    if (input.strategy !== undefined && input.strategy !== input) return categoryListFor(input.strategy, mediaType);
  }
  return [];
}

function matchInternal(categories, mediaType, metadata) {
  if (mediaType !== 'movie' && mediaType !== 'tv') {
    return { category: '', matched: false, index: -1, reason: 'invalid-media-type' };
  }
  const list = categoryListFor(categories, mediaType);
  const fallbackIndex = list.findIndex((c) => c && c.name === '未分类');
  const fallbackName = fallbackIndex >= 0 ? String(list[fallbackIndex].name) : '';

  // 无 TMDB 元数据 / metadata 为空：不套用条件规则，只走 未分类 或 不建分类目录
  if (!metadataHasData(metadata)) {
    if (fallbackIndex >= 0) return { category: fallbackName, matched: true, index: fallbackIndex, reason: 'no-metadata' };
    return { category: '', matched: false, index: -1, reason: 'no-metadata' };
  }

  const meta = normalizeMetadata(mediaType, metadata);
  for (let i = 0; i < list.length; i++) {
    const cat = list[i];
    if (!cat || typeof cat !== 'object') continue;
    if (categoryMatches(cat, meta)) {
      const name = typeof cat.name === 'string' ? cat.name : '';
      return { category: name, matched: name !== '', index: name !== '' ? i : -1, reason: 'matched' };
    }
  }
  if (fallbackIndex >= 0) return { category: fallbackName, matched: true, index: fallbackIndex, reason: 'fallback' };
  return { category: '', matched: false, index: -1, reason: 'no-match' };
}

/**
 * 按策略匹配二级分类。
 * @param {object|string} categories {movie:Category[],tv:Category[]} 或 parse/validate 结果/原始 YAML
 * @param {'movie'|'tv'} mediaType
 * @param {object|null} metadata TMDB 归一化元数据（可为 null/{}）
 * @returns {{category:string, matched:boolean, index:number}}
 */
function matchCategory(categories, mediaType, metadata) {
  try {
    const res = matchInternal(categories, mediaType, metadata);
    return { category: res.category, matched: res.matched, index: res.index };
  } catch {
    return { category: '', matched: false, index: -1 };
  }
}

function isCategoryDisabled(value) {
  return value === false || value === 0 || value === 'false' || value === '0' || value === 'off' || value === 'no';
}

function forcedCategoryOf(opts) {
  if (Object.prototype.hasOwnProperty.call(opts, 'forceCategory') && opts.forceCategory !== undefined && opts.forceCategory !== null) {
    return opts.forceCategory;
  }
  if (Object.prototype.hasOwnProperty.call(opts, 'forcedCategory') && opts.forcedCategory !== undefined && opts.forcedCategory !== null) {
    return opts.forcedCategory;
  }
  return undefined;
}

/**
 * 解析最终分类（planner 调用入口）。
 * @param {object} input
 * @param {*} input.strategy 原始 YAML 字符串 / parse 结果 / validate 结果 / {categories} / {movie,tv}
 * @param {'movie'|'tv'} input.mediaType
 * @param {object|null} input.metadata
 * @param {boolean} input.categoryEnabled 明确为 false/0/'false' 时关闭分类
 * @param {string} [input.forceCategory] 手动分类覆盖（'' 或 '不分类' 表示不建分类目录）
 * @returns {{category:string, reason:string}}
 */
function resolveCategory(input) {
  try {
    const opts = (input && typeof input === 'object') ? input : {};
    const mediaType = (opts.mediaType === 'movie' || opts.mediaType === 'tv') ? opts.mediaType : '';

    if (isCategoryDisabled(opts.categoryEnabled)) return { category: '', reason: 'disabled' };
    if (mediaType === '') return { category: '', reason: 'invalid-media-type' };

    const forced = forcedCategoryOf(opts);
    if (forced !== undefined) {
      const f = String(forced).trim();
      if (f === '' || f === '不分类') return { category: '', reason: 'forced' };
      return { category: f, reason: 'forced' };
    }

    const strategy = opts.strategy;
    let categories;
    if (typeof strategy === 'string') {
      const parsed = parseStrategyYaml(strategy);
      if (parsed.errors && parsed.errors.length > 0) return { category: '', reason: 'invalid-strategy' };
      categories = parsed.categories;
    } else if (strategy && typeof strategy === 'object') {
      const errors = Array.isArray(strategy.errors) ? strategy.errors : [];
      if (errors.length > 0 || strategy.ok === false) return { category: '', reason: 'invalid-strategy' };
      const nested = strategy.parsed && typeof strategy.parsed === 'object' ? strategy.parsed : null;
      if (nested) {
        const nestedErrors = Array.isArray(nested.errors) ? nested.errors : [];
        if (nestedErrors.length > 0 || nested.ok === false) return { category: '', reason: 'invalid-strategy' };
      }
      categories = strategy;
    } else {
      categories = emptyCategories();
    }

    const res = matchInternal(categories, mediaType, opts.metadata);
    return { category: res.category, reason: res.reason };
  } catch {
    return { category: '', reason: 'error' };
  }
}

// ---------------------------------------------------------------------------
// 解析 / 校验入口
// ---------------------------------------------------------------------------

/**
 * 解析策略 YAML 文本（含语义校验）。不抛异常。
 * @param {string} text
 * @returns {{categories:{movie:Array,tv:Array}, errors:Array<{line:number,message:string}>, warnings:Array<{line:number,message:string}>}}
 */
function parseStrategyYaml(text) {
  try {
    if (text === null || text === undefined) {
      return { categories: emptyCategories(), errors: [{ line: 1, message: '策略内容为空：未定义 movie 或 tv 分类' }], warnings: [] };
    }
    if (typeof text !== 'string') {
      return { categories: emptyCategories(), errors: [{ line: 1, message: '策略内容必须为文本（字符串）' }], warnings: [] };
    }
    const doc = parseYamlDoc(text);
    return buildFromRoot(doc.root, doc.errors);
  } catch (err) {
    return {
      categories: emptyCategories(),
      errors: [{ line: 1, message: `解析失败：${err && err.message ? err.message : String(err)}` }],
      warnings: [],
    };
  }
}

/**
 * 校验策略文本。ok 仅由 errors 是否为空决定，warnings 不阻止保存。
 * @param {string} text
 * @returns {{ok:boolean, errors:Array, warnings:Array, categories:{movie:Array,tv:Array}, parsed:{categories:object,errors:Array,warnings:Array}}}
 */
function validateStrategy(text) {
  let parsed;
  try {
    parsed = parseStrategyYaml(text);
  } catch (err) {
    parsed = {
      categories: emptyCategories(),
      errors: [{ line: 1, message: `校验失败：${err && err.message ? err.message : String(err)}` }],
      warnings: [],
    };
  }
  const errors = Array.isArray(parsed.errors) ? parsed.errors : [];
  const warnings = Array.isArray(parsed.warnings) ? parsed.warnings : [];
  const categories = (parsed.categories && typeof parsed.categories === 'object') ? parsed.categories : emptyCategories();
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    categories,
    parsed: { categories, errors, warnings },
  };
}

// ---------------------------------------------------------------------------
// 导出
// ---------------------------------------------------------------------------

module.exports = {
  parseStrategyYaml,
  validateStrategy,
  matchCategory,
  resolveCategory,
  hashStrategy,
  normalizeMetadata,
  buildMetadata,
};

Object.defineProperty(module.exports, 'DEFAULT_YAML', {
  enumerable: true,
  configurable: true,
  get: getDefaultYaml,
});
Object.defineProperty(module.exports, 'DEFAULT_STRATEGY_YAML', {
  enumerable: true,
  configurable: true,
  get: getDefaultYaml,
});
Object.defineProperty(module.exports, 'DEFAULT_STRATEGY', {
  enumerable: true,
  configurable: true,
  get: getDefaultYaml,
});
