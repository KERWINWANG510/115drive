'use strict';

/**
 * 影视整理 - 命名模板引擎（Jinja2 兼容的安全子集）。
 *
 * 对外接口（见 docs/design/media-organize-dev-plan.md 5.2）：
 *   compileTemplate(text)                 -> { ast, errors: [{line, message}], variables }
 *   validateTemplate(text, mediaType, sampleData)
 *                                         -> { ok, errors, warnings, preview: {segments, fileName} }
 *   renderTemplate(textOrAst, context)    -> { segments, fileName, dirSegments, warnings }
 *   buildTemplateContext(item)            -> 模板上下文（所有文档化变量，缺省为空串）
 *
 * 约定：
 *   - `segments` 是相对路径的全部段（最后一段即 `fileName`，含扩展名）；`dirSegments` 是
 *     去掉文件名后的目录段，方便 planner 拼 `[类型目录, 分类, ...目录段]`。
 *   - `variables` 是去重后的变量名数组（附带非枚举的 `has(name)` / `size`，方便集合式读取）。
 *   - 模板只会被解析成 AST 再解释执行：不支持函数/方法调用、属性原型、import/include/宏。
 *   - 安全：变量值在渲染前统一做路径段清理（`/ \ : * ? " < > |` 与控制字符 -> 空格）；
 *     `{{ }}` 的输出同样清理，因此只有模板字面量文本里的 `/` 才会切分目录；最终每段再做
 *     非法字符/空白/尾部点处理，`.`/`..` 段丢弃并告警，段长超过 120 字符截断（文件保留扩展名）。
 *   - 未知变量渲染为空串并产生 `unknown-variable` warning（每个变量一次）。
 *   - `validateTemplate` 用示例数据（默认电影/剧集样例，可由 sampleData 覆盖）做保存前校验：
 *     至少两段（目录 + 文件）、最后一段必须包含/以 `{{fileExt}}` 结尾、标题非空等。
 */

const MAX_SEGMENT_LENGTH = 120;

const DEFAULT_MOVIE_TEMPLATE =
  '{{title}}{% if year %} ({{year}}){% endif %}/{{title}}{% if year %} ({{year}}){% endif %}{% if part %}-{{part}}{% endif %}{% if videoFormat %} - {{videoFormat}}{% endif %}{{fileExt}}';
const DEFAULT_TV_TEMPLATE =
  '{{title}}{% if year %} ({{year}}){% endif %}/Season {{season}}/{{title}} - {{season_episode}}{% if part %}-{{part}}{% endif %}{% if episode %} - 第 {{episode}} 集{% endif %}{{fileExt}}';

const DEFAULT_TEMPLATES = Object.freeze({
  movie: DEFAULT_MOVIE_TEMPLATE,
  tv: DEFAULT_TV_TEMPLATE,
});

// 默认示例数据：覆盖标题、年份、季集、文件扩展名与常见版本字段，用于 validateTemplate 的预览/校验。
// 字段名与 planner 的 item 保持一致，因此 buildTemplateContext 可直接消费。
const DEFAULT_SAMPLE_DATA = Object.freeze({
  movie: Object.freeze({
    title: '流浪地球',
    originalTitle: 'The Wandering Earth',
    year: 2019,
    fileExt: '.mkv',
    videoFormat: '2160p',
    resourceType: 'WEB-DL',
    videoCodec: 'H265',
    audioCodec: 'DDP5.1',
    releaseGroup: 'GROUP',
    category: '华语电影',
    type: '电影',
    mediaType: 'movie',
  }),
  tv: Object.freeze({
    title: '三体',
    originalTitle: 'Three-Body',
    year: 2023,
    season: 1,
    episode: 1,
    episodeEnd: null,
    episodeTitle: '',
    fileExt: '.mkv',
    videoFormat: '1080p',
    resourceType: 'WEB-DL',
    videoCodec: 'H264',
    audioCodec: 'AAC',
    releaseGroup: 'GROUP',
    category: '国产剧',
    type: '电视剧',
    mediaType: 'tv',
  }),
});

// Windows/115 文件名非法字符 + C0/C1 控制字符；`/` 与 `\` 也在其中（变量值不允许产生目录分隔）。
const ILLEGAL_PATH_RE = /[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]/g;
const WHITESPACE_RE = /\s+/g;
// 禁止访问的保留名：原型相关键、Object.prototype 方法（防止属性访问触达原型链）。
const BANNED_NAMES = new Set([
  '__proto__',
  'prototype',
  'constructor',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
  'toString',
  'valueOf',
]);

/** 保留名：原型/内建方法名，以及任何下划线开头的内部字段名（变量、循环变量、属性、索引键统一限制）。 */
function isReservedName(name) {
  return typeof name !== 'string' || !name || name.startsWith('_') || BANNED_NAMES.has(name);
}

// ---------------------------------------------------------------------------
// 基础工具
// ---------------------------------------------------------------------------

function hasOwn(obj, key) {
  return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function pad2(n) {
  const num = Math.trunc(Number(n));
  return String(Number.isFinite(num) && num >= 0 ? num : 0).padStart(2, '0');
}

function countNewlines(text) {
  let n = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) n += 1;
  }
  return n;
}

function codePointLength(text) {
  return Array.from(text).length;
}

/** 纯标量转字符串（不清理路径字符；用于比较/拼接/过滤器）。null/undefined/对象 -> ''。 */
function scalarToString(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'bigint') return String(value);
  return '';
}

function isTruthy(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0 && !Number.isNaN(value);
  if (typeof value === 'string') return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return Boolean(value);
}

/** 数字或数字字符串 -> number；其余 -> null。 */
function numericValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s) return null;
    if (/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) {
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    }
  }
  return null;
}

/** 宽松相等：数字与数字字符串按数值比较（便于 `season == 1` / `episode == 1`），布尔可比较，其余严格。 */
function looseEquals(a, b) {
  const aMissing = a === undefined || a === null;
  const bMissing = b === undefined || b === null;
  if (aMissing || bMissing) return aMissing && bMissing;
  if (typeof a === 'boolean' || typeof b === 'boolean') {
    if (typeof a === 'boolean' && typeof b === 'boolean') return a === b;
    const bool = typeof a === 'boolean' ? a : b;
    const other = typeof a === 'boolean' ? b : a;
    if (typeof other === 'number') return (bool ? 1 : 0) === other;
    if (typeof other === 'string') return (bool ? 'true' : 'false') === other;
    return false;
  }
  if (typeof a === 'string' && typeof b === 'string') return a === b;
  const na = numericValue(a);
  const nb = numericValue(b);
  if (na !== null && nb !== null) return na === nb;
  return a === b;
}

function compareOrder(op, left, right) {
  if (left === undefined || left === null || right === undefined || right === null) return false;
  const nl = numericValue(left);
  const nr = numericValue(right);
  let cmp;
  if (nl !== null && nr !== null) {
    cmp = nl < nr ? -1 : nl > nr ? 1 : 0;
  } else {
    const sl = scalarToString(left);
    const sr = scalarToString(right);
    cmp = sl < sr ? -1 : sl > sr ? 1 : 0;
  }
  if (op === '<') return cmp < 0;
  if (op === '<=') return cmp <= 0;
  if (op === '>') return cmp > 0;
  return cmp >= 0;
}

function containsValue(container, item) {
  if (container === undefined || container === null) return false;
  if (typeof container === 'string') return container.includes(scalarToString(item));
  if (Array.isArray(container)) return container.some((el) => looseEquals(el, item));
  if (typeof container === 'object') return hasOwn(container, scalarToString(item));
  return false;
}

function applyCompare(op, left, right) {
  switch (op) {
    case '==': return looseEquals(left, right);
    case '!=': return !looseEquals(left, right);
    case 'in': return containsValue(right, left);
    case 'not in': return !containsValue(right, left);
    case '<':
    case '<=':
    case '>':
    case '>=': return compareOrder(op, left, right);
    default: return false;
  }
}

/** 整数转换（int 过滤器 / 索引 / 计数）；无法转换返回 null。 */
function toIntValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s) return null;
    const m = s.match(/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)/);
    if (!m) return null;
    const n = Number(m[0]);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 表达式词法 / 语法（递归下降）
// ---------------------------------------------------------------------------

class TemplateExprError extends Error {
  constructor(line, message) {
    super(message);
    this.name = 'TemplateExprError';
    this.line = line;
    this.isTemplateExprError = true;
  }
}

function exprError(line, message) {
  return new TemplateExprError(line, message);
}

const EXPR_SINGLE_OPS = new Set(['+', '-', '(', ')', '[', ']', ',', '.', '|']);

function tokenizeExpression(source, startLine) {
  const tokens = [];
  let i = 0;
  let line = startLine;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const startLineNo = line;
      let j = i + 1;
      let out = '';
      let closed = false;
      while (j < len) {
        const c = source[j];
        if (c === '\\') {
          const next = source[j + 1];
          if (next === undefined) break;
          if (next === 'n') out += '\n';
          else if (next === 't') out += '\t';
          else if (next === 'r') out += '\r';
          else out += next;
          if (next === '\n') line += 1;
          j += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          j += 1;
          break;
        }
        if (c === '\n') line += 1;
        out += c;
        j += 1;
      }
      if (!closed) throw exprError(startLineNo, '字符串字面量未闭合（缺少引号）');
      tokens.push({ type: 'string', value: out, line: startLineNo });
      i = j;
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      const m = source.slice(i).match(/^\d+(?:\.\d+)?/);
      tokens.push({ type: 'number', value: Number(m[0]), raw: m[0], line });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = source.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      tokens.push({ type: 'name', value: m[0], line });
      i += m[0].length;
      continue;
    }
    // 双字符运算符
    const two = source.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ type: 'op', value: two, line });
      i += 2;
      continue;
    }
    if (two === '//' || two === '**') {
      throw exprError(line, `不支持的运算符 "${two}"（表达式仅支持 + 拼接/加法）`);
    }
    if (EXPR_SINGLE_OPS.has(ch)) {
      tokens.push({ type: 'op', value: ch, line });
      i += 1;
      continue;
    }
    if (ch === '<' || ch === '>') {
      tokens.push({ type: 'op', value: ch, line });
      i += 1;
      continue;
    }
    if (ch === '=') {
      throw exprError(line, '不支持赋值（请使用 {% set 变量 = 表达式 %}）；比较请用 ==');
    }
    if (ch === '!' || ch === '*' || ch === '/' || ch === '%' || ch === '~' || ch === '^' || ch === '&') {
      throw exprError(line, `不支持的运算符 "${ch}"（表达式仅支持 + 拼接/加法）`);
    }
    if (ch === ':') {
      throw exprError(line, '不支持的表达式字符 ":"（过滤器参数请用括号与逗号）');
    }
    throw exprError(line, `不支持的表达式字符 "${ch}"`);
  }
  tokens.push({ type: 'eof', line });
  return tokens;
}

/**
 * 解析表达式源码为 AST。
 * 节点：literal / list / var / attr / index / neg / not / logical / binary(+) / compare / filter
 */
function parseExpressionSource(source, startLine) {
  const tokens = tokenizeExpression(source, startLine);
  let pos = 0;

  function peek(offset = 0) {
    const idx = Math.min(pos + offset, tokens.length - 1);
    return tokens[idx];
  }
  function next() {
    const t = tokens[Math.min(pos, tokens.length - 1)];
    pos += 1;
    return t;
  }
  function isOp(tok, value) {
    return tok.type === 'op' && tok.value === value;
  }
  function isName(tok, value) {
    return tok.type === 'name' && tok.value === value;
  }
  function describe(tok) {
    if (tok.type === 'eof') return '表达式结尾';
    if (tok.type === 'string') return `"${tok.value}"`;
    if (tok.type === 'number') return String(tok.raw || tok.value);
    return `"${tok.value}"`;
  }

  function parseProgram() {
    const expr = parseOr();
    const t = peek();
    if (t.type !== 'eof') {
      if (isOp(t, '-')) throw exprError(t.line, '不支持的运算符 "-"（仅支持 + 拼接/加法；负数可用一元负号）');
      if (isOp(t, '=')) throw exprError(t.line, '不支持赋值（请使用 {% set 变量 = 表达式 %}）；比较请用 ==');
      if (isOp(t, '(')) throw exprError(t.line, '不支持函数调用（模板表达式仅支持变量、属性和过滤器）');
      throw exprError(t.line, `表达式语法错误：意外的 ${describe(t)}（缺少运算符？）`);
    }
    return expr;
  }

  function parseOr() {
    let left = parseAnd();
    while (isName(peek(), 'or')) {
      next();
      const right = parseAnd();
      left = { type: 'logical', op: 'or', left, right, line: left.line };
    }
    return left;
  }

  function parseAnd() {
    let left = parseNot();
    while (isName(peek(), 'and')) {
      next();
      const right = parseNot();
      left = { type: 'logical', op: 'and', left, right, line: left.line };
    }
    return left;
  }

  function parseNot() {
    if (isName(peek(), 'not')) {
      const tok = next();
      const expr = parseNot();
      return { type: 'not', expr, line: tok.line };
    }
    return parseComparison();
  }

  function parseComparison() {
    const first = parseAdditive();
    const ops = [];
    for (;;) {
      const t = peek();
      let op = null;
      if (t.type === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(t.value)) {
        op = t.value;
        next();
      } else if (isName(t, 'in')) {
        op = 'in';
        next();
      } else if (isName(t, 'not') && isName(peek(1), 'in')) {
        op = 'not in';
        next();
        next();
      } else {
        break;
      }
      const right = parseAdditive();
      ops.push({ op, right, line: t.line });
    }
    if (!ops.length) return first;
    return { type: 'compare', left: first, ops, line: first.line };
  }

  function parseAdditive() {
    let left = parseUnary();
    while (isOp(peek(), '+')) {
      next();
      const right = parseUnary();
      left = { type: 'binary', op: '+', left, right, line: left.line };
    }
    return left;
  }

  function parseUnary() {
    if (isOp(peek(), '-')) {
      const tok = next();
      const expr = parseUnary();
      return { type: 'neg', expr, line: tok.line };
    }
    if (isOp(peek(), '+')) {
      next();
      return parseUnary();
    }
    return parseFiltered();
  }

  function parseFiltered() {
    let expr = parsePostfix();
    while (isOp(peek(), '|')) {
      const pipe = next();
      const nameTok = peek();
      if (nameTok.type !== 'name') {
        throw exprError(pipe.line, '过滤器语法错误：| 后应为过滤器名');
      }
      next();
      const filterName = nameTok.value;
      if (!hasOwn(FILTERS, filterName)) {
        throw exprError(nameTok.line, `未知过滤器: ${filterName}（可用：${Object.keys(FILTERS).join(' / ')}）`);
      }
      const args = [];
      if (isOp(peek(), '(')) {
        next();
        if (isOp(peek(), ')')) {
          next();
        } else {
          for (;;) {
            args.push(parseOr());
            if (isOp(peek(), ',')) {
              next();
              if (isOp(peek(), ')')) {
                next();
                break;
              }
              continue;
            }
            if (isOp(peek(), ')')) {
              next();
              break;
            }
            throw exprError(peek().line, `过滤器 ${filterName} 的参数列表未闭合（缺少 ")"）`);
          }
        }
      }
      const sig = FILTERS[filterName];
      if (args.length < sig.min || args.length > sig.max) {
        const range = sig.min === sig.max ? `${sig.min}` : `${sig.min}–${sig.max}`;
        throw exprError(nameTok.line, `过滤器 ${filterName} 需要 ${range} 个参数，实际 ${args.length} 个`);
      }
      expr = { type: 'filter', name: filterName, expr, args, line: pipe.line };
    }
    return expr;
  }

  function parsePostfix() {
    let expr = parsePrimary();
    for (;;) {
      if (isOp(peek(), '.')) {
        const dot = next();
        const nameTok = peek();
        if (nameTok.type !== 'name') {
          throw exprError(dot.line, '属性访问语法错误："." 后应为属性名');
        }
        next();
        if (isReservedName(nameTok.value)) {
          throw exprError(nameTok.line, `禁止访问属性 "${nameTok.value}"`);
        }
        expr = { type: 'attr', object: expr, name: nameTok.value, line: nameTok.line };
        if (isOp(peek(), '(')) {
          throw exprError(peek().line, '不支持方法调用（模板表达式仅支持变量、属性和过滤器）');
        }
      } else if (isOp(peek(), '[')) {
        const open = next();
        const index = parseOr();
        if (!isOp(peek(), ']')) {
          throw exprError(peek().line, '索引访问缺少 "]"');
        }
        next();
        if (index.type === 'literal' && typeof index.value === 'string' && isReservedName(index.value)) {
          throw exprError(open.line, `禁止访问属性 "${index.value}"`);
        }
        expr = { type: 'index', object: expr, index, line: open.line };
        if (isOp(peek(), '(')) {
          throw exprError(peek().line, '不支持方法调用（模板表达式仅支持变量、属性和过滤器）');
        }
      } else if (isOp(peek(), '(')) {
        throw exprError(peek().line, '不支持函数调用（模板表达式仅支持变量、属性和过滤器）');
      } else {
        break;
      }
    }
    return expr;
  }

  function parsePrimary() {
    const t = peek();
    if (t.type === 'number') {
      next();
      return { type: 'literal', value: t.value, line: t.line };
    }
    if (t.type === 'string') {
      next();
      return { type: 'literal', value: t.value, line: t.line };
    }
    if (t.type === 'name') {
      const word = t.value;
      if (word === 'true') {
        next();
        return { type: 'literal', value: true, line: t.line };
      }
      if (word === 'false') {
        next();
        return { type: 'literal', value: false, line: t.line };
      }
      if (word === 'none') {
        next();
        return { type: 'literal', value: null, line: t.line };
      }
      if (word === 'and' || word === 'or' || word === 'not' || word === 'in') {
        throw exprError(t.line, `表达式语法错误：意外的 "${word}"`);
      }
      next();
      if (isReservedName(word)) {
        throw exprError(t.line, `禁止使用保留名 "${word}"`);
      }
      return { type: 'var', name: word, line: t.line };
    }
    if (isOp(t, '(')) {
      next();
      const expr = parseOr();
      if (!isOp(peek(), ')')) {
        throw exprError(peek().line, '缺少右括号 ")"');
      }
      next();
      return expr;
    }
    if (isOp(t, '[')) {
      const open = next();
      const items = [];
      if (isOp(peek(), ']')) {
        next();
        return { type: 'list', items, line: open.line };
      }
      for (;;) {
        items.push(parseOr());
        if (isOp(peek(), ',')) {
          next();
          if (isOp(peek(), ']')) {
            next();
            break;
          }
          continue;
        }
        if (isOp(peek(), ']')) {
          next();
          break;
        }
        throw exprError(peek().line, '列表字面量缺少 "]"');
      }
      return { type: 'list', items, line: open.line };
    }
    throw exprError(t.line, `表达式语法错误：意外的 ${describe(t)}`);
  }

  return parseProgram();
}

// ---------------------------------------------------------------------------
// 过滤器（白名单）
// ---------------------------------------------------------------------------

function defaultFilter(value, args) {
  const fallback = args.length > 0 ? args[0] : '';
  const useBoolean = args.length > 1 ? isTruthy(args[1]) : false;
  if (value === undefined || value === null) return fallback;
  if (useBoolean && !isTruthy(value)) return fallback;
  return value;
}

function replaceFilter(value, args) {
  const input = scalarToString(value);
  const from = scalarToString(args[0]);
  const to = scalarToString(args[1]);
  if (from === '') return input;
  let count = -1;
  if (args.length >= 3) {
    const c = toIntValue(args[2]);
    count = c === null ? -1 : c;
  }
  if (count < 0) return input.split(from).join(to);
  let out = input;
  let cursor = 0;
  let replaced = 0;
  while (replaced < count) {
    const at = out.indexOf(from, cursor);
    if (at === -1) break;
    out = out.slice(0, at) + to + out.slice(at + from.length);
    cursor = at + to.length;
    replaced += 1;
  }
  return out;
}

const FILTERS = {
  default: { min: 0, max: 2, apply: defaultFilter },
  lower: { min: 0, max: 0, apply: (value) => scalarToString(value).toLowerCase() },
  upper: { min: 0, max: 0, apply: (value) => scalarToString(value).toUpperCase() },
  trim: { min: 0, max: 0, apply: (value) => scalarToString(value).trim() },
  replace: { min: 2, max: 3, apply: replaceFilter },
  int: {
    min: 0,
    max: 1,
    apply: (value, args) => {
      const fallback = args.length ? args[0] : 0;
      const n = toIntValue(value);
      return n === null ? fallback : n;
    },
  },
  string: { min: 0, max: 0, apply: (value) => scalarToString(value) },
};

function applyFilter(name, value, args) {
  const def = FILTERS[name];
  if (!def) return undefined;
  return def.apply(value, args);
}

// ---------------------------------------------------------------------------
// 模板词法（文本 / {{ }} / {% %} / {# #} + 空白裁剪）
// ---------------------------------------------------------------------------

function lexTemplate(text) {
  const tokens = [];
  const errors = [];
  let i = 0;
  let line = 1;
  let pendingTrimNext = false;
  const len = text.length;

  function pushText(value, startLine) {
    let chunk = value;
    if (pendingTrimNext) {
      chunk = chunk.replace(/^\s+/, '');
      pendingTrimNext = false;
    }
    if (!chunk) return;
    const last = tokens.length ? tokens[tokens.length - 1] : null;
    if (last && last.type === 'text') {
      last.value += chunk;
      return;
    }
    tokens.push({ type: 'text', value: chunk, line: startLine });
  }

  function trimPrevText() {
    const last = tokens.length ? tokens[tokens.length - 1] : null;
    if (last && last.type === 'text') {
      last.value = last.value.replace(/\s+$/, '');
      if (!last.value) tokens.pop();
    }
  }

  while (i < len) {
    const ch = text[i];
    if (ch === '{' && i + 1 < len && (text[i + 1] === '{' || text[i + 1] === '%' || text[i + 1] === '#')) {
      const kind = text[i + 1];
      const openLine = line;
      let contentStart = i + 2;
      let leftTrim = false;
      if (text[contentStart] === '-') {
        leftTrim = true;
        contentStart += 1;
      }
      let closeAt = -1;
      let contentEnd = -1;
      let rightTrim = false;

      if (kind === '#') {
        const idx = text.indexOf('#}', contentStart);
        if (idx !== -1) {
          closeAt = idx + 2;
          contentEnd = idx;
          if (idx - 1 >= contentStart && text[idx - 1] === '-') {
            rightTrim = true;
            contentEnd = idx - 1;
          }
        }
      } else {
        let j = contentStart;
        let quote = '';
        while (j < len) {
          const c = text[j];
          if (quote) {
            if (c === '\\') {
              j += 2;
              continue;
            }
            if (c === quote) quote = '';
            j += 1;
            continue;
          }
          if (c === "'" || c === '"') {
            quote = c;
            j += 1;
            continue;
          }
          if (kind === '{') {
            if (c === '-' && text[j + 1] === '}' && text[j + 2] === '}') {
              rightTrim = true;
              closeAt = j + 3;
              contentEnd = j;
              break;
            }
            if (c === '}' && text[j + 1] === '}') {
              closeAt = j + 2;
              contentEnd = j;
              break;
            }
          } else {
            if (c === '-' && text[j + 1] === '%' && text[j + 2] === '}') {
              rightTrim = true;
              closeAt = j + 3;
              contentEnd = j;
              break;
            }
            if (c === '%' && text[j + 1] === '}') {
              closeAt = j + 2;
              contentEnd = j;
              break;
            }
          }
          j += 1;
        }
      }

      if (closeAt === -1) {
        if (kind === '#') errors.push({ line: openLine, message: '注释未闭合：缺少 #}' });
        else if (kind === '{') errors.push({ line: openLine, message: '输出标签未闭合：缺少 }}' });
        else errors.push({ line: openLine, message: '语句标签未闭合：缺少 %}' });
        break;
      }

      if (leftTrim) trimPrevText();
      if (pendingTrimNext && kind !== '#') pendingTrimNext = false;

      const contentLine = openLine + countNewlines(text.slice(i, contentStart));
      const content = text.slice(contentStart, contentEnd);
      if (kind === '{') {
        tokens.push({ type: 'output', content, line: contentLine });
      } else if (kind === '%') {
        tokens.push({ type: 'tag', content, line: contentLine });
      }
      if (rightTrim) pendingTrimNext = true;
      line += countNewlines(text.slice(i, closeAt));
      i = closeAt;
      continue;
    }

    let j = i + 1;
    while (
      j < len &&
      !(text[j] === '{' && j + 1 < len && (text[j + 1] === '{' || text[j + 1] === '%' || text[j + 1] === '#'))
    ) {
      j += 1;
    }
    const chunk = text.slice(i, j);
    pushText(chunk, line);
    line += countNewlines(chunk);
    i = j;
  }

  return { tokens, errors };
}

// ---------------------------------------------------------------------------
// 模板语法（AST）
// ---------------------------------------------------------------------------

function collectExprVars(expr, out) {
  if (!expr || typeof expr !== 'object') return;
  switch (expr.type) {
    case 'var': out.add(expr.name); break;
    case 'list': (expr.items || []).forEach((it) => collectExprVars(it, out)); break;
    case 'attr': collectExprVars(expr.object, out); break;
    case 'index':
      collectExprVars(expr.object, out);
      collectExprVars(expr.index, out);
      break;
    case 'neg':
    case 'not': collectExprVars(expr.expr, out); break;
    case 'logical':
    case 'binary':
      collectExprVars(expr.left, out);
      collectExprVars(expr.right, out);
      break;
    case 'compare':
      collectExprVars(expr.left, out);
      (expr.ops || []).forEach((s) => collectExprVars(s.right, out));
      break;
    case 'filter':
      collectExprVars(expr.expr, out);
      (expr.args || []).forEach((a) => collectExprVars(a, out));
      break;
    default: break;
  }
}

function tagInfo(token) {
  const raw = token.content;
  const trimmed = raw.trim();
  const m = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)([\s\S]*)$/);
  if (!m) return { error: `无法解析的标签: ${trimmed || '(空)'}`, keyword: '', rest: '', restLine: token.line };
  const keyword = m[1];
  const rest = m[2].trim();
  let restLine = token.line;
  if (rest) {
    const kwIdx = raw.indexOf(keyword);
    const restIdx = raw.indexOf(rest, kwIdx + keyword.length);
    if (restIdx >= 0) restLine = token.line + countNewlines(raw.slice(0, restIdx));
    else restLine = token.line + countNewlines(raw.slice(0, kwIdx + keyword.length));
  }
  return { keyword, rest, restLine };
}

function parseTemplateTokens(tokens) {
  const errors = [];
  const variables = new Set();
  const root = { type: 'root', body: [], line: 1 };
  const stack = [{ kind: 'root' }];

  function currentBody() {
    const top = stack[stack.length - 1];
    if (top.kind === 'root') return root.body;
    if (top.kind === 'for') return top.node.body;
    return top.state === 'else' ? top.node.elseBody : top.node.branches[top.node.branches.length - 1].body;
  }

  function parseExprOrError(source, startLine) {
    try {
      const expr = parseExpressionSource(source, startLine);
      collectExprVars(expr, variables);
      return expr;
    } catch (err) {
      const line = err && err.isTemplateExprError ? err.line : startLine;
      errors.push({ line: Number.isFinite(line) ? line : startLine, message: err && err.message ? err.message : '表达式解析失败' });
      return { type: 'literal', value: '', line: startLine };
    }
  }

  function requireExpr(source, line, missingMessage, fallbackValue) {
    if (!source) {
      errors.push({ line, message: missingMessage });
      return { type: 'literal', value: fallbackValue, line };
    }
    return parseExprOrError(source, line);
  }

  for (const token of tokens) {
    if (token.type === 'text') {
      currentBody().push({ type: 'text', value: token.value, line: token.line });
      continue;
    }
    if (token.type === 'output') {
      const expr = parseExprOrError(token.content, token.line);
      currentBody().push({ type: 'output', expr, line: token.line });
      continue;
    }
    // tag
    const info = tagInfo(token);
    if (!info.keyword) {
      errors.push({ line: token.line, message: info.error });
      continue;
    }
    const { keyword, rest, restLine } = info;
    switch (keyword) {
      case 'if': {
        const cond = requireExpr(rest, restLine, 'if 缺少条件表达式', false);
        const node = { type: 'if', line: token.line, branches: [{ cond, body: [] }], elseBody: null };
        currentBody().push(node);
        stack.push({ kind: 'if', node, state: 'branch' });
        break;
      }
      case 'elif': {
        const top = stack[stack.length - 1];
        if (!top || top.kind !== 'if') {
          errors.push({ line: token.line, message: 'elif 没有对应的 if' });
          break;
        }
        if (top.state === 'else') {
          errors.push({ line: token.line, message: 'elif 不能出现在 else 之后' });
          break;
        }
        const cond = requireExpr(rest, restLine, 'elif 缺少条件表达式', false);
        top.node.branches.push({ cond, body: [] });
        top.state = 'branch';
        break;
      }
      case 'else': {
        if (rest) errors.push({ line: restLine, message: 'else 标签不接受参数' });
        const top = stack[stack.length - 1];
        if (!top || top.kind !== 'if') {
          errors.push({ line: token.line, message: 'else 没有对应的 if' });
          break;
        }
        if (top.state === 'else') {
          errors.push({ line: token.line, message: '重复的 else 标签' });
          break;
        }
        top.node.elseBody = [];
        top.state = 'else';
        break;
      }
      case 'endif': {
        if (rest) errors.push({ line: restLine, message: 'endif 标签不接受参数' });
        const top = stack[stack.length - 1];
        if (!top || top.kind !== 'if') {
          errors.push({
            line: token.line,
            message: top && top.kind === 'for' ? 'endif 与 for 不匹配（缺少 endfor）' : 'endif 没有对应的 if',
          });
          break;
        }
        stack.pop();
        break;
      }
      case 'for': {
        const node = { type: 'for', line: token.line, varName: null, iterable: null, body: [] };
        let header = null;
        if (rest) header = rest.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+in\s+([\s\S]+)$/);
        if (!header) {
          errors.push({ line: token.line, message: 'for 语法应为：for 变量 in 表达式（仅支持单个循环变量）' });
          currentBody().push(node);
          stack.push({ kind: 'for', node });
          break;
        }
        const varName = header[1];
        if (isReservedName(varName)) {
          errors.push({ line: token.line, message: `for 循环变量不能使用保留名 "${varName}"` });
        }
        const exprSrc = header[2];
        const exprStart = rest.length - exprSrc.length;
        const exprLine = restLine + countNewlines(rest.slice(0, exprStart));
        node.varName = isReservedName(varName) ? null : varName;
        node.iterable = requireExpr(exprSrc, exprLine, 'for 缺少可迭代表达式', []);
        currentBody().push(node);
        stack.push({ kind: 'for', node });
        break;
      }
      case 'endfor': {
        if (rest) errors.push({ line: restLine, message: 'endfor 标签不接受参数' });
        const top = stack[stack.length - 1];
        if (!top || top.kind !== 'for') {
          errors.push({
            line: token.line,
            message: top && top.kind === 'if' ? 'endfor 与 if 不匹配（缺少 endif）' : 'endfor 没有对应的 for',
          });
          break;
        }
        stack.pop();
        break;
      }
      case 'set': {
        const m = rest ? rest.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]+)$/) : null;
        if (!m) {
          errors.push({ line: token.line, message: 'set 语法应为：set 变量 = 表达式' });
          break;
        }
        const name = m[1];
        if (isReservedName(name)) {
          errors.push({ line: token.line, message: `set 不能使用保留名 "${name}"` });
          break;
        }
        const exprSrc = m[2];
        const exprStart = rest.length - exprSrc.length;
        const exprLine = restLine + countNewlines(rest.slice(0, exprStart));
        const expr = requireExpr(exprSrc, exprLine, 'set 缺少赋值表达式', '');
        currentBody().push({ type: 'set', line: token.line, name, expr });
        break;
      }
      default:
        errors.push({ line: token.line, message: `未知标签: ${keyword}` });
        break;
    }
  }

  for (let idx = stack.length - 1; idx >= 1; idx -= 1) {
    const frame = stack[idx];
    if (frame.kind === 'if') errors.push({ line: frame.node.line || 1, message: 'if 缺少 endif' });
    else if (frame.kind === 'for') errors.push({ line: frame.node.line || 1, message: 'for 缺少 endfor' });
  }

  return { root, errors, variables };
}

function makeVariableList(names) {
  const arr = Array.from(names);
  Object.defineProperty(arr, 'has', { value: (name) => arr.includes(name), enumerable: false, configurable: true });
  Object.defineProperty(arr, 'size', { get: () => arr.length, enumerable: false, configurable: true });
  return arr;
}

/**
 * 编译模板为 AST。永不抛异常；语法错误以 `{line, message}` 返回。
 * @param {string} text
 * @returns {{ast: object, errors: Array<{line:number,message:string}>, variables: string[] & {has:Function,size:number}}}
 */
function compileTemplate(text) {
  if (typeof text !== 'string') {
    return {
      ast: { type: 'root', body: [], line: 1 },
      errors: [{ line: 1, message: '模板必须是字符串' }],
      variables: makeVariableList([]),
    };
  }
  const { tokens, errors: lexErrors } = lexTemplate(text);
  const parsed = parseTemplateTokens(tokens);
  const errors = [...lexErrors, ...parsed.errors].sort((a, b) => a.line - b.line);
  return { ast: parsed.root, errors, variables: makeVariableList(parsed.variables) };
}

// ---------------------------------------------------------------------------
// 渲染：作用域与求值
// ---------------------------------------------------------------------------

function sanitizeContextValue(value, depth = 0) {
  if (typeof value === 'string') return value.replace(ILLEGAL_PATH_RE, ' ');
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (depth > 4) return undefined;
  if (Array.isArray(value)) return value.map((it) => sanitizeContextValue(it, depth + 1));
  if (value instanceof Date) return value;
  const out = Object.create(null);
  for (const key of Object.keys(value)) {
    if (isReservedName(key)) continue;
    out[key] = sanitizeContextValue(value[key], depth + 1);
  }
  return out;
}

/** 复制上下文并对字符串值做路径字符清理；丢弃原型链相关键与函数值。 */
function sanitizeContext(context) {
  const out = Object.create(null);
  if (!context || typeof context !== 'object') return out;
  for (const key of Object.keys(context)) {
    if (isReservedName(key)) continue;
    out[key] = sanitizeContextValue(context[key]);
  }
  return out;
}

function createEvalState(rawContext) {
  return {
    context: sanitizeContext(rawContext),
    frames: [Object.create(null)],
    unknownWarned: new Set(),
    warnings: [],
  };
}

function warnUnknownVariable(state, name, nodeLine) {
  if (!name || state.unknownWarned.has(name)) return;
  state.unknownWarned.add(name);
  state.warnings.push({
    line: Number.isFinite(nodeLine) ? nodeLine : 1,
    code: 'unknown-variable',
    variable: name,
    message: `模板引用了未知变量 "${name}"，已按空字符串处理`,
  });
}

/** 表达式路径标签（用于未知属性告警）：item、item.title、items[] 等。 */
function exprPathLabel(node) {
  if (!node || typeof node !== 'object') return '';
  switch (node.type) {
    case 'var': return node.name;
    case 'attr': {
      const base = exprPathLabel(node.object);
      return base ? `${base}.${node.name}` : node.name;
    }
    case 'index': {
      const base = exprPathLabel(node.object);
      return base ? `${base}[]` : '';
    }
    default: return '';
  }
}

function lookupVar(name, nodeLine, state) {
  for (let i = state.frames.length - 1; i >= 0; i -= 1) {
    const frame = state.frames[i];
    if (hasOwn(frame, name)) return frame[name];
  }
  if (hasOwn(state.context, name)) return state.context[name];
  warnUnknownVariable(state, name, nodeLine);
  return undefined;
}

/** 判断属性访问是否命中已存在的成员（显式 undefined 也算命中，不告警）。 */
function hasMember(obj, name) {
  if (obj === undefined || obj === null || typeof obj === 'function') return false;
  if (typeof obj === 'string') return name === 'length';
  if (Array.isArray(obj)) return name === 'length' || hasOwn(obj, name);
  if (typeof obj === 'object') return hasOwn(obj, name);
  return false;
}

function getMember(obj, name) {
  if (obj === undefined || obj === null) return undefined;
  if (typeof obj === 'function') return undefined;
  if (isReservedName(name)) return undefined;
  if (typeof obj === 'string') return name === 'length' ? obj.length : undefined;
  if (Array.isArray(obj)) {
    if (name === 'length') return obj.length;
    return hasOwn(obj, name) ? obj[name] : undefined;
  }
  if (typeof obj === 'object') {
    return hasOwn(obj, name) ? obj[name] : undefined;
  }
  return undefined;
}

function normalizeIndexValue(index, length) {
  const n = toIntValue(index);
  if (n === null) return null;
  const idx = n < 0 ? length + n : n;
  if (idx < 0 || idx >= length) return null;
  return idx;
}

function getIndex(obj, index) {
  if (obj === undefined || obj === null) return undefined;
  const key = scalarToString(index);
  if (isReservedName(key)) return undefined;
  if (typeof obj === 'string') {
    const chars = Array.from(obj);
    const idx = normalizeIndexValue(index, chars.length);
    return idx === null ? undefined : chars[idx];
  }
  if (Array.isArray(obj)) {
    if (typeof index === 'string' && !/^[+-]?\d+$/.test(index.trim())) return undefined;
    const idx = normalizeIndexValue(index, obj.length);
    return idx === null ? undefined : obj[idx];
  }
  if (typeof obj === 'object') {
    return hasOwn(obj, key) ? obj[key] : undefined;
  }
  return undefined;
}

function evaluate(node, state) {
  if (!node || typeof node !== 'object') return undefined;
  switch (node.type) {
    case 'literal': return node.value;
    case 'list': return (node.items || []).map((it) => evaluate(it, state));
    case 'var': return lookupVar(node.name, node.line, state);
    case 'attr': {
      const obj = evaluate(node.object, state);
      const member = getMember(obj, node.name);
      // 对象存在但属性不存在：按未知变量处理（空串 + 告警），避免模板里的字段拼写错误静默通过。
      if (
        member === undefined &&
        obj !== undefined &&
        obj !== null &&
        typeof obj !== 'function' &&
        !isReservedName(node.name) &&
        !hasMember(obj, node.name)
      ) {
        warnUnknownVariable(state, exprPathLabel(node) || node.name, node.line);
      }
      return member;
    }
    case 'index': {
      const obj = evaluate(node.object, state);
      const index = evaluate(node.index, state);
      return getIndex(obj, index);
    }
    case 'neg': {
      const n = numericValue(evaluate(node.expr, state));
      return n === null ? 0 : -n;
    }
    case 'not': return !isTruthy(evaluate(node.expr, state));
    case 'logical': {
      const left = evaluate(node.left, state);
      if (node.op === 'and') return isTruthy(left) ? evaluate(node.right, state) : left;
      return isTruthy(left) ? left : evaluate(node.right, state);
    }
    case 'binary': {
      // 仅 '+': 数字相加；数组拼接；其余按字符串拼接（操作数已清理）
      const left = evaluate(node.left, state);
      const right = evaluate(node.right, state);
      if (typeof left === 'number' && typeof right === 'number') return left + right;
      if (Array.isArray(left) && Array.isArray(right)) return left.concat(right);
      return scalarToString(left) + scalarToString(right);
    }
    case 'compare': {
      let left = evaluate(node.left, state);
      for (const step of node.ops || []) {
        const right = evaluate(step.right, state);
        if (!applyCompare(step.op, left, right)) return false;
        left = right;
      }
      return true;
    }
    case 'filter': {
      const value = evaluate(node.expr, state);
      const args = (node.args || []).map((a) => evaluate(a, state));
      return applyFilter(node.name, value, args);
    }
    default: return undefined;
  }
}

function toOutputString(value, line, state) {
  if (value !== null && value !== undefined && typeof value === 'object') {
    state.warnings.push({
      line: Number.isFinite(line) ? line : 1,
      code: 'non-scalar-output',
      message: '模板输出了对象或列表，已按空字符串处理',
    });
    return '';
  }
  if (typeof value === 'function' || typeof value === 'symbol') return '';
  return scalarToString(value).replace(ILLEGAL_PATH_RE, ' ');
}

function toIterable(value, line, state) {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return Array.from(value);
  if (typeof value === 'object') return Object.keys(value);
  state.warnings.push({
    line: Number.isFinite(line) ? line : 1,
    code: 'for-non-iterable',
    message: 'for 循环的表达式不是可迭代对象（列表/字符串/对象），已跳过',
  });
  return [];
}

function renderNodes(nodes, state, out) {
  for (const node of nodes || []) {
    if (!node || typeof node !== 'object') continue;
    switch (node.type) {
      case 'text':
        out.push(node.value || '');
        break;
      case 'output': {
        const value = evaluate(node.expr, state);
        out.push(toOutputString(value, node.line, state));
        break;
      }
      case 'if': {
        let matched = false;
        for (const branch of node.branches || []) {
          if (isTruthy(evaluate(branch.cond, state))) {
            renderNodes(branch.body, state, out);
            matched = true;
            break;
          }
        }
        if (!matched && node.elseBody) renderNodes(node.elseBody, state, out);
        break;
      }
      case 'for': {
        if (!node.varName || !node.iterable) break;
        const items = toIterable(evaluate(node.iterable, state), node.line, state);
        for (const item of items) {
          const frame = Object.create(null);
          frame[node.varName] = item;
          state.frames.push(frame);
          try {
            renderNodes(node.body, state, out);
          } finally {
            state.frames.pop();
          }
        }
        break;
      }
      case 'set': {
        const value = evaluate(node.expr, state);
        state.frames[state.frames.length - 1][node.name] = value;
        break;
      }
      default:
        break;
    }
  }
}

function renderAstToRaw(ast, context) {
  const state = createEvalState(context);
  const out = [];
  renderNodes(ast && Array.isArray(ast.body) ? ast.body : [], state, out);
  return { raw: out.join(''), warnings: state.warnings, context: state.context };
}

// ---------------------------------------------------------------------------
// 路径段清理 / 截断
// ---------------------------------------------------------------------------

/** 清理单个路径段：非法字符 -> 空格、合并空白、trim、去尾部点；标记空段与不安全段（./..）。 */
function cleanSegment(raw) {
  let s = String(raw == null ? '' : raw).replace(ILLEGAL_PATH_RE, ' ');
  s = s.replace(WHITESPACE_RE, ' ').trim();
  if (s === '.' || s === '..') return { value: '', kind: 'unsafe', original: s };
  s = s.replace(/[. ]+$/g, '').trim();
  if (s === '.' || s === '..') return { value: '', kind: 'unsafe', original: s };
  if (!s) return { value: '', kind: 'empty', original: '' };
  return { value: s, kind: 'ok', original: s };
}

function truncateDirSegment(segment, maxLen) {
  if (codePointLength(segment) <= maxLen) return { value: segment, truncated: false };
  let out = Array.from(segment).slice(0, maxLen).join('').trim();
  out = out.replace(/[. ]+$/g, '').trim();
  if (!out || out === '.' || out === '..') out = '_';
  return { value: out, truncated: true };
}

function truncateFileSegment(segment, maxLen, ext) {
  if (codePointLength(segment) <= maxLen) return { value: segment, truncated: false };
  let extPart = '';
  let base = segment;
  if (ext && segment.toLowerCase().endsWith(ext.toLowerCase())) {
    extPart = segment.slice(segment.length - ext.length);
    base = segment.slice(0, segment.length - ext.length);
  } else {
    const dot = segment.lastIndexOf('.');
    if (dot > 0) {
      const candidate = segment.slice(dot);
      if (/^\.[^./\\\s]{1,15}$/.test(candidate)) {
        extPart = candidate;
        base = segment.slice(0, dot);
      }
    }
  }
  const extLen = codePointLength(extPart);
  const maxBase = Math.max(1, maxLen - extLen);
  let outBase = Array.from(base).slice(0, maxBase).join('').trim();
  outBase = outBase.replace(/[. ]+$/g, '').trim();
  if (!outBase || outBase === '.' || outBase === '..') outBase = '_';
  return { value: outBase + extPart, truncated: true };
}

/** 规范化上下文里的 fileExt（带点、去空白）；空则返回 ''。 */
function normalizeExt(raw) {
  let ext = scalarToString(raw).trim();
  if (!ext) return '';
  ext = ext.replace(/\s+/g, '');
  ext = '.' + ext.replace(/^\.+/, '');
  return ext === '.' ? '' : ext;
}

/**
 * 渲染内部实现：渲染原始串 -> 按 `/` 分段 -> 清理/截断 -> 收集 warning。
 * 未知变量、输出安全、分段与扩展名检查都在这里完成。
 */
function renderInternal(ast, context) {
  const { raw, warnings, context: cleanContext } = renderAstToRaw(ast, context);
  const rawParts = raw.split('/');
  const cleaned = rawParts.map((part) => cleanSegment(part));

  for (const c of cleaned) {
    if (c.kind === 'unsafe') {
      warnings.push({
        line: 1,
        code: 'unsafe-segment',
        message: `已忽略不安全的路径段 "${c.original}"（不允许生成 "." 或 ".." 段）`,
      });
    }
  }

  const kept = cleaned.filter((c) => c.kind === 'ok');
  if (!kept.length) {
    warnings.push({ line: 1, code: 'empty-output', message: '模板渲染结果为空' });
    return { segments: [], fileName: '', dirSegments: [], warnings };
  }

  const ext = normalizeExt(cleanContext.fileExt);
  const segments = [];
  let truncated = false;
  kept.forEach((seg, idx) => {
    const isLast = idx === kept.length - 1;
    const res = isLast
      ? truncateFileSegment(seg.value, MAX_SEGMENT_LENGTH, ext)
      : truncateDirSegment(seg.value, MAX_SEGMENT_LENGTH);
    if (res.truncated) truncated = true;
    segments.push(res.value);
  });
  if (truncated) {
    warnings.push({
      line: 1,
      code: 'segment-truncated',
      message: `路径段超过 ${MAX_SEGMENT_LENGTH} 字符，已截断（文件保留扩展名）`,
    });
  }

  const fileName = segments[segments.length - 1];
  if (segments.length < 2) {
    warnings.push({
      line: 1,
      code: 'too-few-segments',
      message: `模板渲染结果不足两段（需要「目录 + 文件」），当前仅 ${segments.length} 段`,
    });
  }
  const lastLower = fileName.toLowerCase();
  if (ext) {
    if (!lastLower.endsWith(ext.toLowerCase())) {
      warnings.push({
        line: 1,
        code: 'missing-extension',
        message: `最后一段未包含文件扩展名 ${ext}，可能无法被媒体服务器识别`,
      });
    }
  } else if (!/\.[A-Za-z0-9]{1,10}$/.test(fileName)) {
    warnings.push({
      line: 1,
      code: 'missing-extension',
      message: '最后一段未包含文件扩展名，可能无法被媒体服务器识别',
    });
  }

  return { segments, fileName, dirSegments: segments.slice(0, -1), warnings };
}

// ---------------------------------------------------------------------------
// buildTemplateContext
// ---------------------------------------------------------------------------

function toText(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return '';
}

function firstDefinedValue(...values) {
  for (const v of values) {
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}

function normalizeYear(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    const n = Math.trunc(value);
    return n > 0 ? n : '';
  }
  const s = toText(value);
  if (!s) return '';
  if (/^\d{4}$/.test(s)) return Number(s);
  return s;
}

function parseSeasonNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
  const s = toText(value);
  if (!s) return null;
  let m = s.match(/^(?:season\s*|s)?0*(\d+)$/i);
  if (m) return Number(m[1]);
  m = s.match(/^第\s*0*(\d+)\s*季$/);
  if (m) return Number(m[1]);
  return null;
}

function parseNonNegativeInt(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
  if (typeof value === 'boolean') return null;
  const s = toText(value);
  if (/^\d+$/.test(s)) return Number(s);
  return null;
}

const EMPTY_EPISODE = Object.freeze({ start: null, end: null });

/** 解析 episode 字段：数字、两位串、范围串（01-02）、S01E01、S01E01-E02、E01、EP01、第01集。 */
function parseEpisodeValue(value) {
  if (value === undefined || value === null || value === '') return EMPTY_EPISODE;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return EMPTY_EPISODE;
    return { start: Math.trunc(value), end: null };
  }
  if (typeof value !== 'string') return EMPTY_EPISODE;
  const s = value.trim();
  if (!s) return EMPTY_EPISODE;
  let m = s.match(/^S\s*0*(\d+)\s*E\s*0*(\d+)(?:\s*[-~]\s*(?:S\s*0*\d+\s*)?E?\s*0*(\d+))?$/i);
  if (m) return { start: Number(m[2]), end: m[3] !== undefined ? Number(m[3]) : null };
  m = s.match(/^(?:EP?|Ep?)\s*0*(\d+)(?:\s*[-~]\s*(?:EP?)?\s*0*(\d+))?$/i);
  if (m) return { start: Number(m[1]), end: m[2] !== undefined ? Number(m[2]) : null };
  m = s.match(/^第\s*0*(\d+)\s*[集话話回](?:\s*[-~至到]\s*(?:第\s*)?0*(\d+)\s*[集话話回]?)?$/);
  if (m) return { start: Number(m[1]), end: m[2] !== undefined ? Number(m[2]) : null };
  m = s.match(/^0*(\d+)\s*[-~]\s*0*(\d+)$/);
  if (m) return { start: Number(m[1]), end: Number(m[2]) };
  m = s.match(/^0*(\d+)$/);
  if (m) return { start: Number(m[1]), end: null };
  return EMPTY_EPISODE;
}

function normalizePart(value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? `Part${Math.trunc(value)}` : '';
  const s = toText(value);
  if (!s) return '';
  if (/^\d+$/.test(s)) return `Part${s}`;
  return s;
}

function normalizeFileExt(src) {
  let ext = toText(firstDefinedValue(src.fileExt, src.ext));
  if (!ext) {
    const sourceName = toText(firstDefinedValue(src.sourceName, src.name, src.fileName, src.originalName));
    const m = sourceName.match(/(\.[A-Za-z0-9]{1,10})$/);
    if (m) ext = m[1];
  }
  if (!ext) return '';
  ext = ext.replace(/\s+/g, '');
  if (!ext) return '';
  return '.' + ext.replace(/^\.+/, '');
}

/**
 * 把 planner 的 item（或识别结果）转成模板上下文。
 * 生成的展示字段：season 两位补零、episode 两位补零/范围（数字集数 -> 01）、season_episode、
 * season_fmt、title_year、fileExt；同时保留 episode_title / episodeTitle 两种别名。
 * `episode` 字段若是非季集格式的文本（集标题）不会覆盖集数，而是落到 episode_title。
 * TV 或带集数/季信息的条目缺省 season 为 01。
 */
function buildTemplateContext(item) {
  const src = item && typeof item === 'object' ? item : {};
  const mediaTypeRaw = toText(src.mediaType).toLowerCase();
  const typeRaw = toText(src.type);
  const providedSeason = firstDefinedValue(src.season, src.seasonNumber, src.season_number);
  const providedEpisode = firstDefinedValue(src.episode, src.episodeNumber, src.episode_number);

  const parsedSeason = parseSeasonNumber(providedSeason);
  const parsedEpisode = parseEpisodeValue(providedEpisode);

  let episodeStart = parsedEpisode.start;
  let episodeEnd = parsedEpisode.end;
  if (episodeStart === null) {
    const explicitStart = parseNonNegativeInt(firstDefinedValue(src.episodeStart, src.episode_start));
    if (explicitStart !== null) episodeStart = explicitStart;
  }
  if (episodeEnd === null) {
    const explicitEnd = parseNonNegativeInt(firstDefinedValue(src.episodeEnd, src.episode_end, src.episodeEnd));
    if (explicitEnd !== null) episodeEnd = explicitEnd;
  }
  if (episodeStart === null) episodeEnd = null;
  else if (episodeEnd !== null && episodeEnd <= episodeStart) episodeEnd = null;

  const isTvHint =
    mediaTypeRaw === 'tv' ||
    mediaTypeRaw === 'series' ||
    typeRaw === '电视剧' ||
    typeRaw === '剧集' ||
    typeRaw === 'tv' ||
    parsedSeason !== null ||
    episodeStart !== null;

  let seasonNum = parsedSeason;
  if (seasonNum === null && isTvHint) seasonNum = 1;
  const seasonPadded = seasonNum !== null ? pad2(seasonNum) : '';
  const seasonFmt = seasonPadded ? `S${seasonPadded}` : '';

  // episode 字段若是集标题（非季集格式），不覆盖集数，只补到 episode_title。
  let episodeTitle = toText(firstDefinedValue(src.episodeTitle, src.episode_title));
  if (!episodeTitle && typeof providedEpisode === 'string') {
    const rawEp = providedEpisode.trim();
    if (rawEp && parsedEpisode.start === null && !/^(?:s\d|ep?|第)/i.test(rawEp)) {
      episodeTitle = rawEp;
    }
  }

  const episodeLabel =
    episodeStart !== null ? pad2(episodeStart) + (episodeEnd !== null ? `-${pad2(episodeEnd)}` : '') : '';
  let seasonEpisode = '';
  if (episodeStart !== null) {
    const head = seasonPadded ? `S${seasonPadded}E${pad2(episodeStart)}` : `E${pad2(episodeStart)}`;
    seasonEpisode = head + (episodeEnd !== null ? `-E${pad2(episodeEnd)}` : '');
  }
  if (!seasonEpisode) {
    // 兼容直接传入已构建上下文（只有 season_episode 没有 episode 的样例）
    seasonEpisode = toText(firstDefinedValue(src.season_episode, src.seasonEpisode));
  }

  const title = toText(firstDefinedValue(src.title, src.name));
  const originalTitle = toText(firstDefinedValue(src.originalTitle, src.original_title));
  const year = normalizeYear(firstDefinedValue(src.year, src.releaseYear, src.release_year));
  const titleYear = title && year !== '' ? `${title} (${year})` : title;
  const type = typeRaw || (isTvHint ? '电视剧' : mediaTypeRaw === 'movie' ? '电影' : '');

  return {
    title,
    original_title: originalTitle,
    year,
    title_year: titleYear,
    type,
    category: toText(src.category),
    tmdbid: toText(firstDefinedValue(src.tmdbId, src.tmdbid, src.tmdb_id)),
    imdbid: toText(firstDefinedValue(src.imdbId, src.imdbid, src.imdb_id)),
    part: normalizePart(src.part),
    edition: toText(src.edition),
    variant: toText(src.variant),
    videoFormat: toText(firstDefinedValue(src.videoFormat, src.resolution)),
    resourceType: toText(firstDefinedValue(src.resourceType, src.resource_type)),
    effect: toText(src.effect),
    videoCodec: toText(firstDefinedValue(src.videoCodec, src.video_codec)),
    audioCodec: toText(firstDefinedValue(src.audioCodec, src.audio_codec)),
    releaseGroup: toText(firstDefinedValue(src.releaseGroup, src.release_group)),
    fileExt: normalizeFileExt(src),
    season: seasonPadded,
    season_fmt: seasonFmt,
    season_year: toText(firstDefinedValue(src.seasonYear, src.season_year)),
    episode: episodeLabel,
    episode_title: episodeTitle,
    episodeTitle,
    season_episode: seasonEpisode,
  };
}

// ---------------------------------------------------------------------------
// 渲染对外接口
// ---------------------------------------------------------------------------

/**
 * 渲染模板（文本或 compileTemplate 的 AST）。
 * @param {string|object} textOrAst
 * @param {object} context 通常来自 buildTemplateContext
 * @returns {{segments: string[], fileName: string, dirSegments: string[], warnings: Array<{line:number,code:string,message:string}>}}
 */
function renderTemplate(textOrAst, context) {
  let ast = textOrAst;
  const looksLikeAst = ast && typeof ast === 'object' && ast.type === 'root' && Array.isArray(ast.body);
  if (!looksLikeAst) {
    const compiled = compileTemplate(textOrAst);
    if (compiled.errors.length) {
      return {
        segments: [],
        fileName: '',
        dirSegments: [],
        warnings: compiled.errors.map((e) => ({ line: e.line, code: 'compile-error', message: e.message })),
      };
    }
    ast = compiled.ast;
  }
  const res = renderInternal(ast, context || {});
  return { segments: res.segments, fileName: res.fileName, dirSegments: res.dirSegments, warnings: res.warnings };
}

// ---------------------------------------------------------------------------
// 校验
// ---------------------------------------------------------------------------

function normalizeMediaType(mediaType, sampleData) {
  const raw = mediaType === undefined || mediaType === null ? '' : String(mediaType).trim();
  const lower = raw.toLowerCase();
  if (lower === 'tv' || lower === 'series' || lower === '电视剧' || lower === '剧集') {
    return { type: 'tv', provided: Boolean(raw), known: true };
  }
  if (lower === 'movie' || lower === 'film' || lower === '电影') {
    return { type: 'movie', provided: Boolean(raw), known: true };
  }
  let inferred = 'movie';
  if (isPlainObject(sampleData)) {
    if (isPlainObject(sampleData.tv) && !isPlainObject(sampleData.movie)) inferred = 'tv';
    else {
      let item = null;
      if (isPlainObject(sampleData.movie)) item = sampleData.movie;
      else if (isPlainObject(sampleData.tv)) item = sampleData.tv;
      else item = sampleData;
      if (item && (item.mediaType === 'tv' || item.type === '电视剧' || item.type === '剧集')) inferred = 'tv';
    }
  }
  return { type: inferred, provided: Boolean(raw), known: false };
}

/** 取示例 item：支持 {movie, tv} 集合、平铺 item、或已构建的 context；缺省字段用默认样例补齐。 */
function pickSampleItem(type, sampleData) {
  const base = DEFAULT_SAMPLE_DATA[type] || DEFAULT_SAMPLE_DATA.movie;
  let provided = null;
  if (isPlainObject(sampleData)) {
    const hasCollection = isPlainObject(sampleData.movie) || isPlainObject(sampleData.tv);
    if (hasCollection) {
      const candidate = type === 'tv' ? sampleData.tv : sampleData.movie;
      if (isPlainObject(candidate)) provided = candidate;
    } else {
      provided = sampleData;
    }
  }
  const item = { ...base, ...(provided || {}) };
  if (item.mediaType === undefined || item.mediaType === null || item.mediaType === '') item.mediaType = type;
  if (item.type === undefined || item.type === null || item.type === '') item.type = type === 'tv' ? '电视剧' : '电影';
  // 集标题不覆盖集数：平铺 sampleData 把集标题写在 episode 字段时，保留样例里的默认集数，
  // 把标题文本转入 episodeTitle（与 buildTemplateContext 对 item.episode 文本的处理一致）。
  if (type === 'tv' && provided && typeof provided.episode === 'string') {
    const rawEp = provided.episode.trim();
    const looksLikeEpisode = parseEpisodeValue(rawEp).start !== null || /^(?:s\d|ep?|第)/i.test(rawEp);
    if (rawEp && !looksLikeEpisode && provided.episodeStart === undefined && provided.episodeEnd === undefined) {
      if (provided.episodeTitle === undefined && provided.episode_title === undefined) item.episodeTitle = rawEp;
      item.episode = base.episode;
    }
  }
  return item;
}

function findVarLineInExpr(expr, name) {
  if (!expr || typeof expr !== 'object') return 0;
  switch (expr.type) {
    case 'var': return expr.name === name ? expr.line || 0 : 0;
    case 'list': {
      for (const it of expr.items || []) {
        const l = findVarLineInExpr(it, name);
        if (l) return l;
      }
      return 0;
    }
    case 'attr': return findVarLineInExpr(expr.object, name);
    case 'index': return findVarLineInExpr(expr.object, name) || findVarLineInExpr(expr.index, name);
    case 'neg':
    case 'not': return findVarLineInExpr(expr.expr, name);
    case 'logical':
    case 'binary': return findVarLineInExpr(expr.left, name) || findVarLineInExpr(expr.right, name);
    case 'compare': {
      const l = findVarLineInExpr(expr.left, name);
      if (l) return l;
      for (const step of expr.ops || []) {
        const r = findVarLineInExpr(step.right, name);
        if (r) return r;
      }
      return 0;
    }
    case 'filter': {
      const l = findVarLineInExpr(expr.expr, name);
      if (l) return l;
      for (const a of expr.args || []) {
        const r = findVarLineInExpr(a, name);
        if (r) return r;
      }
      return 0;
    }
    default: return 0;
  }
}

function walkAstNodes(nodes, visit) {
  for (const node of nodes || []) {
    if (!node || typeof node !== 'object') continue;
    const stop = visit(node);
    if (stop) return stop;
    if (node.type === 'if') {
      for (const branch of node.branches || []) {
        const r = walkAstNodes(branch.body, visit);
        if (r) return r;
      }
      const r = walkAstNodes(node.elseBody || [], visit);
      if (r) return r;
    } else if (node.type === 'for') {
      const r = walkAstNodes(node.body || [], visit);
      if (r) return r;
    }
  }
  return 0;
}

function findVarLine(ast, name) {
  const visit = (node) => {
    if (node.type === 'output') return findVarLineInExpr(node.expr, name);
    if (node.type === 'if') {
      for (const branch of node.branches || []) {
        const l = findVarLineInExpr(branch.cond, name);
        if (l) return l;
      }
      return 0;
    }
    if (node.type === 'for') return findVarLineInExpr(node.iterable, name);
    if (node.type === 'set') return findVarLineInExpr(node.expr, name);
    return 0;
  };
  return walkAstNodes(ast && ast.body, visit) || 0;
}

function findFirstOutputLine(ast) {
  let found = 0;
  walkAstNodes(ast && ast.body, (node) => {
    if (node.type === 'output') {
      found = node.line || 1;
      return found;
    }
    return 0;
  });
  return found;
}

/**
 * 用示例数据校验模板（保存设置时调用）。
 *
 * 规则：
 *   - 语法错误（带行号）→ errors，直接返回；
 *   - 输出必须至少两段（目录 + 文件）；最后一段必须引用并以 `{{fileExt}}` 结尾；
 *   - 示例标题为空 → errors；空输出、`..`/`.` 段 → errors；
 *   - 未知变量、段截断、非标量输出等 → warnings；
 *   - 默认电影/剧集模板 + 默认示例数据 → ok:true 且无 warning。
 *
 * @param {string} text
 * @param {'movie'|'tv'} [mediaType]
 * @param {{movie?:object, tv?:object}|object} [sampleData]
 * @returns {{ok:boolean, errors:Array<{line:number,message:string}>, warnings:Array<{line:number,code?:string,message:string}>, preview:{segments:string[],fileName:string}}}
 */
function validateTemplate(text, mediaType, sampleData) {
  const errors = [];
  const warnings = [];
  const mt = normalizeMediaType(mediaType, sampleData);
  if (mt.provided && !mt.known) {
    warnings.push({
      line: 1,
      code: 'unknown-media-type',
      message: `未知媒体类型 "${String(mediaType)}"，已按 ${mt.type} 校验`,
    });
  }

  const compiled = compileTemplate(text);
  if (compiled.errors.length) {
    for (const e of compiled.errors) errors.push({ line: e.line, message: e.message });
    return { ok: false, errors, warnings, preview: { segments: [], fileName: '' } };
  }

  const sample = buildTemplateContext(pickSampleItem(mt.type, sampleData));
  if (!String(sample.title == null ? '' : sample.title).trim()) {
    errors.push({ line: 1, message: '示例数据缺少标题（title），无法校验模板输出' });
  }

  const res = renderInternal(compiled.ast, sample);
  const preview = { segments: res.segments, fileName: res.fileName };
  const hasFileExtVar = compiled.variables.has('fileExt');
  const fileExtLine = findVarLine(compiled.ast, 'fileExt') || findFirstOutputLine(compiled.ast) || 1;

  for (const w of res.warnings) {
    if (w.code === 'unknown-variable' || w.code === 'segment-truncated' || w.code === 'non-scalar-output' || w.code === 'for-non-iterable') {
      warnings.push(w);
      continue;
    }
    if (w.code === 'empty-output') {
      errors.push({ line: 1, message: '模板渲染结果为空：必须至少生成「目录 + 文件」两段路径' });
      continue;
    }
    if (w.code === 'too-few-segments') {
      errors.push({
        line: 1,
        message: `模板必须生成至少两段路径（目录 + 文件），当前只有 ${res.segments.length} 段`,
      });
      continue;
    }
    if (w.code === 'unsafe-segment') {
      errors.push({ line: 1, message: '模板包含不安全的路径段（不允许生成 "." 或 ".." 段）' });
      continue;
    }
    if (w.code === 'missing-extension') {
      // 若模板没有引用 fileExt，由下面统一报“必须包含 {{fileExt}}”；否则报最后一段未以扩展名结尾。
      if (hasFileExtVar) errors.push({ line: fileExtLine, message: w.message });
      continue;
    }
    warnings.push(w);
  }

  if (!hasFileExtVar) {
    errors.push({
      line: fileExtLine,
      message: '模板最后一段必须包含 {{fileExt}} 变量，否则整理出的文件可能无法被媒体服务器识别',
    });
  } else if (res.segments.length > 0 && res.fileName) {
    const ext = normalizeExt(sample.fileExt);
    if (ext && !res.fileName.toLowerCase().endsWith(ext.toLowerCase())) {
      if (!errors.some((e) => /扩展名|fileExt/.test(e.message))) {
        errors.push({
          line: fileExtLine,
          message: `模板最后一段未以 {{fileExt}} 结尾（示例扩展名 ${ext}），可能无法被媒体服务器识别`,
        });
      }
    }
  }

  const seenWarn = new Set();
  const uniqueWarnings = [];
  for (const w of warnings) {
    const key = `${w.code || ''}|${w.line || 0}|${w.message}`;
    if (seenWarn.has(key)) continue;
    seenWarn.add(key);
    uniqueWarnings.push(w);
  }

  return { ok: errors.length === 0, errors, warnings: uniqueWarnings, preview };
}

module.exports = {
  MAX_SEGMENT_LENGTH,
  DEFAULT_MOVIE_TEMPLATE,
  DEFAULT_TV_TEMPLATE,
  DEFAULT_TEMPLATES,
  DEFAULT_SAMPLE_DATA,
  compileTemplate,
  validateTemplate,
  renderTemplate,
  buildTemplateContext,
};
