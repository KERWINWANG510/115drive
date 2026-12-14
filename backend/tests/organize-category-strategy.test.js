'use strict';

/**
 * 影视整理 · 二级分类策略测试（node:test + node:assert，零第三方依赖）
 * 运行：node --test backend/tests/organize-category-strategy.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const strategy = require(path.join(__dirname, '..', 'lib', 'organize', 'category-strategy'));
const {
  DEFAULT_YAML,
  DEFAULT_STRATEGY_YAML,
  hashStrategy,
  normalizeMetadata,
  buildMetadata,
  parseStrategyYaml,
  validateStrategy,
  matchCategory,
  resolveCategory,
} = strategy;

const defaultResult = validateStrategy(DEFAULT_YAML);
const cats = defaultResult.categories;

function movie(meta) { return matchCategory(cats, 'movie', meta); }
function tv(meta) { return matchCategory(cats, 'tv', meta); }
function parse(text) { return parseStrategyYaml(text); }
function matchOf(text, mediaType, meta) { return matchCategory(parse(text).categories, mediaType, meta); }
function errorLines(result) { return result.errors.map((e) => e.line); }

// ===========================================================================
// 1. 默认策略与默认 YAML
// ===========================================================================

test('默认 YAML 与 docs/design 及同目录副本逐字节一致，且非空', () => {
  const libFile = path.join(__dirname, '..', 'lib', 'organize', 'category-strategy-default.yaml');
  const docsFile = path.join(__dirname, '..', '..', 'docs', 'design', 'category-strategy-default.yaml');
  const libText = fs.readFileSync(libFile, 'utf8');
  const docsText = fs.readFileSync(docsFile, 'utf8');
  assert.ok(DEFAULT_YAML.length > 0);
  assert.equal(DEFAULT_YAML, libText);
  assert.equal(libText, docsText);
  assert.equal(DEFAULT_STRATEGY_YAML, DEFAULT_YAML);
  // manager.builtinYaml 的候选列表会读取该别名（见 manager.js builtinYaml）
  assert.equal(strategy.DEFAULT_STRATEGY, DEFAULT_YAML);
});

test('默认策略通过 validate：ok=true、无 error/warning、分类顺序/行号/无条件标记正确', () => {
  assert.equal(defaultResult.ok, true);
  assert.deepEqual(defaultResult.errors, []);
  assert.deepEqual(defaultResult.warnings, []);
  assert.deepEqual(cats.movie.map((c) => c.name), ['动画电影', '华语电影', '外语电影']);
  assert.deepEqual(cats.tv.map((c) => c.name), ['国漫', '日番', '纪录片', '儿童', '综艺', '国产剧', '欧美剧', '日韩剧', '未分类']);
  assert.deepEqual(cats.movie.map((c) => c.line), [16, 19, 23]);
  assert.deepEqual(cats.tv.map((c) => c.line), [28, 33, 38, 41, 44, 47, 50, 53, 57]);
  assert.equal(cats.movie[2].unconditional, true);
  assert.equal(cats.tv[8].unconditional, true);
  for (const c of cats.movie.slice(0, 2)) assert.equal(c.unconditional, false);
  for (const c of cats.tv.slice(0, 8)) assert.equal(c.unconditional, false);
  // validate 结果附带 parsed，且空数组等结构完整
  assert.equal(defaultResult.parsed.categories, cats);
  assert.ok(Array.isArray(defaultResult.errors));
  assert.ok(Array.isArray(defaultResult.warnings));
});

test('默认策略的条件结构：field/line/values，华语四语言与 tv 国家列表', () => {
  const anime = cats.movie[0];
  assert.equal(anime.conditions.length, 1);
  assert.equal(anime.conditions[0].field, 'genre_ids');
  assert.equal(anime.conditions[0].line, 18);
  assert.deepEqual(anime.conditions[0].values, [{ negate: false, range: false, items: ['16'] }]);

  const chinese = cats.movie[1];
  assert.equal(chinese.conditions[0].field, 'original_language');
  assert.equal(chinese.conditions[0].line, 21);
  // 逗号分隔的多值合并为同一取值组（组内 OR）
  assert.deepEqual(chinese.conditions[0].values, [
    { negate: false, range: false, items: ['zh', 'cn', 'bo', 'za'] },
  ]);

  const cnTv = cats.tv[5]; // 国产剧
  assert.equal(cnTv.name, '国产剧');
  assert.equal(cnTv.conditions[0].field, 'origin_country');
  assert.deepEqual(cnTv.conditions[0].values[0].items, ['CN', 'TW', 'HK']);

  const guoman = cats.tv[0];
  assert.equal(guoman.conditions.length, 2);
  assert.deepEqual(guoman.conditions.map((c) => c.field), ['genre_ids', 'origin_country']);
  assert.deepEqual(guoman.conditions[1].values[0].items, ['CN', 'TW', 'HK']);
});

test('parseStrategyYaml(DEFAULT_YAML) 与 validate 的分类一致且不抛异常', () => {
  const parsed = parseStrategyYaml(DEFAULT_YAML);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(parsed.categories, cats);
});

// ===========================================================================
// 2. 默认策略的电影匹配（真实分支）
// ===========================================================================

test('电影：动画电影（含与华语冲突时按顺序先中动画）', () => {
  assert.equal(movie({ genre_ids: [16] }).category, '动画电影');
  assert.equal(movie({ genre_ids: [16], original_language: 'ja' }).category, '动画电影');
  assert.equal(movie({ genre_ids: [16], original_language: 'zh' }).category, '动画电影');
  assert.equal(movie({ genre_ids: [16], original_language: 'en' }).category, '动画电影');
  const r = movie({ genre_ids: [16] });
  assert.deepEqual(r, { category: '动画电影', matched: true, index: 0 });
});

test('电影：华语电影（zh/cn/bo/za，大小写不敏感）', () => {
  for (const lang of ['zh', 'cn', 'bo', 'za', 'ZH', 'Cn']) {
    const r = movie({ original_language: lang, genre_ids: [18] });
    assert.equal(r.category, '华语电影', `language=${lang}`);
    assert.equal(r.index, 1);
    assert.equal(r.matched, true);
  }
  // 无 genre_ids 也能命中（单条件）
  assert.equal(movie({ original_language: 'zh' }).category, '华语电影');
  // 元数据里是大写，策略是小写
  assert.equal(movie({ original_language: 'ZH' }).category, '华语电影');
});

test('电影：外语电影（无条件兜底，任意非华语/非动画元数据）', () => {
  assert.equal(movie({ original_language: 'en', genre_ids: [28] }).category, '外语电影');
  assert.equal(movie({ original_language: 'ja', genre_ids: [18] }).category, '外语电影');
  assert.equal(movie({ genre_ids: [28] }).category, '外语电影'); // 无语言字段，动画不中→外语兜底
  assert.equal(movie({ title: 'Some Movie', release_date: '2023-05-01' }).category, '外语电影');
  const r = movie({ original_language: 'en' });
  assert.deepEqual(r, { category: '外语电影', matched: true, index: 2 });
});

// ===========================================================================
// 3. 默认策略的剧集匹配（真实分支）
// ===========================================================================

test('剧集：国漫（genre 16 + CN/TW/HK）', () => {
  assert.equal(tv({ genre_ids: [16], origin_country: ['CN'] }).category, '国漫');
  assert.equal(tv({ genre_ids: [16], origin_country: ['TW'] }).category, '国漫');
  assert.equal(tv({ genre_ids: [16], origin_country: ['HK'] }).category, '国漫');
  assert.equal(tv({ genre_ids: [16], original_language: 'zh', origin_country: ['CN'] }).category, '国漫');
  // 原始 TMDB 详情风格（raw 内字段）
  assert.equal(tv({ raw: { genre_ids: [16], origin_country: ['CN'] } }).category, '国漫');
  const r = tv({ genre_ids: [16], origin_country: ['CN'] });
  assert.deepEqual(r, { category: '国漫', matched: true, index: 0 });
});

test('剧集：日番（genre 16 + JP）', () => {
  const r = tv({ genre_ids: [16], origin_country: ['JP'] });
  assert.equal(r.category, '日番');
  assert.equal(r.index, 1);
  assert.equal(tv({ genre_ids: [16], original_language: 'ja', origin_country: ['JP'] }).category, '日番');
  // 动画但国家不在 CN/TW/HK/JP（US）→ 落到 欧美剧
  assert.equal(tv({ genre_ids: [16], origin_country: ['US'] }).category, '欧美剧');
});

test('剧集：纪录片（genre 99，优先于国家分类）', () => {
  assert.equal(tv({ genre_ids: [99], origin_country: ['US'] }).category, '纪录片');
  assert.equal(tv({ genre_ids: [99], origin_country: ['CN'] }).category, '纪录片');
  assert.equal(tv({ genre_ids: [99], origin_country: ['JP'] }).category, '纪录片');
  assert.equal(tv({ genre_ids: [99] }).category, '纪录片');
  assert.equal(tv({ genre_ids: [99] }).index, 2);
});

test('剧集：儿童（genre 10762）', () => {
  assert.equal(tv({ genre_ids: [10762], origin_country: ['US'] }).category, '儿童');
  assert.equal(tv({ genre_ids: [10762], origin_country: ['JP'] }).category, '儿童');
  assert.equal(tv({ genre_ids: [10762] }).index, 3);
});

test('剧集：综艺（genre 10764 或 10767，优先于国家分类）', () => {
  assert.equal(tv({ genre_ids: [10764], origin_country: ['CN'] }).category, '综艺');
  assert.equal(tv({ genre_ids: [10767], origin_country: ['CN'] }).category, '综艺');
  assert.equal(tv({ genre_ids: [10767], origin_country: ['US'] }).category, '综艺');
  assert.equal(tv({ genre_ids: [10767] }).index, 4);
});

test('剧集：国产剧（origin_country CN/TW/HK）', () => {
  assert.equal(tv({ genre_ids: [18], origin_country: ['CN'] }).category, '国产剧');
  assert.equal(tv({ genre_ids: [18], origin_country: ['TW'] }).category, '国产剧');
  assert.equal(tv({ genre_ids: [18], origin_country: ['HK'] }).category, '国产剧');
  assert.equal(tv({ genre_ids: [18], origin_country: ['CN', 'US'] }).category, '国产剧'); // 顺序优先
  assert.equal(tv({ genre_ids: [18], origin_country: ['CN'] }).index, 5);
  // 仅 production_countries 不算 origin_country（默认 tv 用 origin_country）
  assert.equal(tv({ genre_ids: [18], production_countries: [{ iso_3166_1: 'CN' }] }).category, '未分类');
});

test('剧集：欧美剧（US/FR/GB/DE/ES/IT/NL/PT/RU/UK）', () => {
  for (const code of ['US', 'FR', 'GB', 'DE', 'ES', 'IT', 'NL', 'PT', 'RU', 'UK']) {
    const r = tv({ genre_ids: [18], origin_country: [code] });
    assert.equal(r.category, '欧美剧', `origin_country=${code}`);
    assert.equal(r.index, 6);
  }
  assert.equal(tv({ genre_ids: [18], origin_country: ['US', 'GB'] }).category, '欧美剧');
  // 大小写不敏感（元数据小写）
  assert.equal(tv({ genre_ids: [18], origin_country: ['us'] }).category, '欧美剧');
  // 标量形式
  assert.equal(tv({ genre_ids: [18], origin_country: 'US' }).category, '欧美剧');
  // 原始详情风格
  assert.equal(tv({ raw: { genre_ids: [18], origin_country: ['GB'] } }).category, '欧美剧');
});

test('剧集：日韩剧（JP/KP/KR/TH/IN/SG）', () => {
  for (const code of ['JP', 'KP', 'KR', 'TH', 'IN', 'SG']) {
    const r = tv({ genre_ids: [18], origin_country: [code] });
    assert.equal(r.category, '日韩剧', `origin_country=${code}`);
    assert.equal(r.index, 7);
  }
  assert.equal(tv({ genre_ids: [18], origin_country: ['KR'] }).category, '日韩剧');
  assert.equal(tv({ genre_ids: [18], origin_country: ['US', 'JP'] }).category, '欧美剧'); // 欧美在前
});

test('剧集：未分类（有元数据但无命中）', () => {
  const r = tv({ genre_ids: [18], origin_country: ['BR'] });
  assert.deepEqual(r, { category: '未分类', matched: true, index: 8 });
  assert.equal(tv({ original_language: 'en' }).category, '未分类'); // 无国家/类型
  assert.equal(tv({ title: '某剧', first_air_date: '2022-01-01' }).category, '未分类');
  assert.equal(tv({ origin_country: ['BR'], genre_ids: [18] }).category, '未分类');
});

// ===========================================================================
// 4. 无 TMDB 元数据 / 空元数据 / 字段缺失
// ===========================================================================

test('无 TMDB 元数据：存在 未分类 则归 未分类，否则空字符串', () => {
  // tv 默认有 未分类
  for (const meta of [null, undefined, {}, { raw: {} }, { raw: null }, { genre_ids: [] }, { mediaType: 'tv' }, { tmdbid: 123 }]) {
    const r = tv(meta);
    assert.equal(r.category, '未分类', `meta=${JSON.stringify(meta)}`);
    assert.equal(r.matched, true);
    assert.equal(r.index, 8);
  }
  // movie 默认没有 未分类
  for (const meta of [null, undefined, {}, { raw: {} }, { genre_ids: [] }, { mediaType: 'movie' }, { tmdbid: 1 }]) {
    const r = movie(meta);
    assert.equal(r.category, '', `meta=${JSON.stringify(meta)}`);
    assert.equal(r.matched, false);
    assert.equal(r.index, -1);
  }
});

test('无 未分类 的自定义策略：无元数据/无命中均返回空字符串', () => {
  const text = 'movie:\n  A:\n    genre_ids: \'16\'\n';
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(matchCategory(parsed.categories, 'movie', null), { category: '', matched: false, index: -1 });
  assert.deepEqual(matchCategory(parsed.categories, 'movie', {}), { category: '', matched: false, index: -1 });
  assert.equal(matchCategory(parsed.categories, 'movie', { genre_ids: [16] }).category, 'A');
  assert.equal(matchCategory(parsed.categories, 'movie', { genre_ids: [28] }).category, '');
});

test('字段缺失不命中（含只有 ! 排除的条件）', () => {
  const text = 'movie:\n  A:\n    original_language: \'!zh\'\n';
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta).category;
  assert.equal(m({ original_language: 'en' }), 'A');
  assert.equal(m({ original_language: 'zh' }), '');
  assert.equal(m({ genre_ids: [16] }), ''); // 字段缺失：! 条件也不命中
  assert.equal(m({ original_language: '' }), ''); // 空值视为缺失
});

// ===========================================================================
// 5. 自定义策略：AND / OR / ! / 范围 / 大小写 / 归一化 / 点路径
// ===========================================================================

test('AND：同分类多条件同时满足', () => {
  const text = 'movie:\n  A:\n    genre_ids: \'16\'\n    original_language: \'ja\'\n';
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta);
  assert.equal(m({ genre_ids: [16], original_language: 'ja' }).category, 'A');
  assert.equal(m({ genre_ids: [16], original_language: 'en' }).category, '');
  assert.equal(m({ genre_ids: [28], original_language: 'ja' }).category, '');
  assert.equal(m({ genre_ids: [16] }).category, '');
  assert.equal(m({ original_language: 'ja' }).category, '');
});

test('OR：逗号分隔多值任一命中；空项忽略；空格容忍', () => {
  const text = 'movie:\n  A:\n    original_language: \'zh, ja,,\'\n';
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta).category;
  assert.equal(m({ original_language: 'zh' }), 'A');
  assert.equal(m({ original_language: 'ja' }), 'A');
  assert.equal(m({ original_language: 'JA' }), 'A');
  assert.equal(m({ original_language: 'en' }), '');
});

test('! 排除：只有排除值 = 字段存在且不等于排除值', () => {
  const text = 'movie:\n  A:\n    original_language: \'!zh,!ja\'\n';
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta).category;
  assert.equal(m({ original_language: 'en' }), 'A');
  assert.equal(m({ original_language: 'fr' }), 'A');
  assert.equal(m({ original_language: 'zh' }), '');
  assert.equal(m({ original_language: 'ja' }), '');
  assert.equal(m({ original_language: 'ZH' }), ''); // 大小写不敏感
  assert.equal(m({ title: 'missing language' }), ''); // 缺失不命中
});

test('! 排除与正向混合：至少一个正向命中且不命中任何排除值', () => {
  const text = 'movie:\n  A:\n    original_language: \'en,!ja\'\n';
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta).category;
  assert.equal(m({ original_language: 'en' }), 'A');
  assert.equal(m({ original_language: 'ja' }), '');
  assert.equal(m({ original_language: 'fr' }), ''); // 不在正向值里
  assert.equal(m({ title: 'x' }), '');
});

test('数组字段的 ! 排除：值数组含排除值则该条件不命中', () => {
  const text = 'movie:\n  A:\n    genre_ids: \'16,!18\'\n';
  const parsed = parse(text);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta).category;
  assert.equal(m({ genre_ids: [16] }), 'A');
  assert.equal(m({ genre_ids: [16, 35] }), 'A');
  assert.equal(m({ genre_ids: [16, 18] }), '');
  assert.equal(m({ genre_ids: [18] }), '');
  assert.equal(m({ genre_ids: [28] }), '');
});

test('数字范围：release_year 闭区间（单年/范围/缺失/越界/倒置）', () => {
  const range = parse('movie:\n  A:\n    release_year: \'2020-2022\'\n');
  assert.equal(range.errors.length, 0);
  const mr = (meta) => matchCategory(range.categories, 'movie', meta).category;
  assert.equal(mr({ release_date: '2020-01-01' }), 'A');
  assert.equal(mr({ release_date: '2021-06-15' }), 'A');
  assert.equal(mr({ release_date: '2022-12-31' }), 'A');
  assert.equal(mr({ release_date: '2019-12-31' }), '');
  assert.equal(mr({ release_date: '2023-01-01' }), '');
  assert.equal(mr({ title: 'no date' }), '');
  assert.equal(mr({ release_date: '' }), '');
  assert.equal(mr({ year: 2021 }), 'A');
  assert.equal(mr({ release_year: 2020 }), 'A');

  const single = parse('movie:\n  A:\n    release_year: \'2020\'\n');
  assert.equal(single.errors.length, 0);
  const ms = (meta) => matchCategory(single.categories, 'movie', meta).category;
  assert.equal(ms({ release_date: '2020-12-31' }), 'A');
  assert.equal(ms({ release_date: '2021-01-01' }), '');
  assert.equal(ms({ year: 2020 }), 'A');

  // 剧集范围走 first_air_date；兼容 release_date
  const tvRange = parse('tv:\n  A:\n    release_year: \'2020-2022\'\n');
  const mt = (meta) => matchCategory(tvRange.categories, 'tv', meta).category;
  assert.equal(mt({ first_air_date: '2021-05-05' }), 'A');
  assert.equal(mt({ release_date: '2021-05-05' }), 'A');
  assert.equal(mt({ first_air_date: '2023-05-05' }), '');
});

test('数字范围：! 反向范围与 genre_ids 范围', () => {
  const neg = parse('movie:\n  A:\n    release_year: \'!2020-2022\'\n');
  assert.equal(neg.errors.length, 0);
  const mn = (meta) => matchCategory(neg.categories, 'movie', meta).category;
  assert.equal(mn({ release_date: '2019-01-01' }), 'A');
  assert.equal(mn({ release_date: '2020-01-01' }), '');
  assert.equal(mn({ release_date: '2022-12-31' }), '');
  assert.equal(mn({ release_date: '2023-01-01' }), 'A');
  assert.equal(mn({ title: 'missing' }), '');

  const genre = parse('movie:\n  A:\n    genre_ids: \'16-18\'\n');
  assert.equal(genre.errors.length, 0);
  const mg = (meta) => matchCategory(genre.categories, 'movie', meta).category;
  assert.equal(mg({ genre_ids: [16] }), 'A');
  assert.equal(mg({ genre_ids: [17] }), 'A');
  assert.equal(mg({ genre_ids: [18] }), 'A');
  assert.equal(mg({ genre_ids: [19] }), '');
  assert.equal(mg({ genre_ids: [15] }), '');
  assert.equal(mg({ genre_ids: [16, 19] }), 'A'); // 数组任一值落入区间即可
});

test('大小写不敏感：语言/国家/普通字段/元数据与策略两侧', () => {
  const langParsed = parse('movie:\n  A:\n    original_language: \'ZH\'\n');
  assert.equal(langParsed.errors.length, 0);
  assert.equal(matchCategory(langParsed.categories, 'movie', { original_language: 'zh' }).category, 'A');
  assert.equal(matchCategory(langParsed.categories, 'movie', { original_language: 'Zh' }).category, 'A');

  const country = parse('tv:\n  A:\n    origin_country: \'cn,tw\'\n');
  assert.equal(country.errors.length, 0);
  assert.equal(matchCategory(country.categories, 'tv', { origin_country: ['CN'] }).category, 'A');
  assert.equal(matchCategory(country.categories, 'tv', { origin_country: ['TW'] }).category, 'A');
  assert.equal(matchCategory(country.categories, 'tv', { raw: { origin_country: ['cn'] } }).category, 'A');

  const status = parse('tv:\n  A:\n    status: \'Returning Series\'\n');
  assert.equal(status.errors.length, 0);
  assert.equal(matchCategory(status.categories, 'tv', { status: 'returning series' }).category, 'A');
  assert.equal(matchCategory(status.categories, 'tv', { raw: { status: 'Returning Series' } }).category, 'A');
  assert.equal(matchCategory(status.categories, 'tv', { status: 'Ended' }).category, '');
});

test('production_countries：对象数组 iso_3166_1 归一化，raw 与顶层两种来源', () => {
  const text = 'movie:\n  华语:\n    production_countries: \'CN,TW,HK\'\n';
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta).category;
  assert.equal(m({ production_countries: [{ iso_3166_1: 'CN' }] }), '华语');
  assert.equal(m({ production_countries: [{ iso_3166_1: 'TW' }, { iso_3166_1: 'US' }] }), '华语');
  assert.equal(m({ production_countries: [{ iso_3166_1: 'us' }] }), '');       // 小写元数据归一化
  assert.equal(m({ raw: { production_countries: [{ iso_3166_1: 'HK' }] } }), '华语');
  assert.equal(m({ production_countries: ['CN'] }), '华语');                  // 字符串数组
  assert.equal(m({ production_countries: [{ iso_3166_1: 'US' }] }), '');
  // 与原字段同时存在时顶层/raw 均兼容
  assert.equal(m({ production_countries: [], raw: { production_countries: [{ iso_3166_1: 'CN' }] } }), '华语');
});

test('origin_country：数组 / 标量 / raw 三种来源', () => {
  const text = 'tv:\n  JP:\n    origin_country: \'JP\'\n';
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  const m = (meta) => matchCategory(parsed.categories, 'tv', meta).category;
  assert.equal(m({ origin_country: ['JP'] }), 'JP');
  assert.equal(m({ origin_country: 'JP' }), 'JP');
  assert.equal(m({ raw: { origin_country: ['JP'] } }), 'JP');
  assert.equal(m({ raw: { origin_country: 'JP' } }), 'JP');
  assert.equal(m({ origin_country: ['US'] }), '');
});

test('genre_ids：数组 / 标量 / 字符串 / 原始详情', () => {
  const text = 'movie:\n  A:\n    genre_ids: \'16\'\n';
  const parsed = parse(text);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta).category;
  assert.equal(m({ genre_ids: [16] }), 'A');
  assert.equal(m({ genre_ids: 16 }), 'A');
  assert.equal(m({ genre_ids: '16' }), 'A');
  assert.equal(m({ raw: { genre_ids: [16] } }), 'A');
  assert.equal(m({ raw: { genre_ids: [16], genres: [{ id: 16, name: '动画' }] } }), 'A');
  assert.equal(m({ genre_ids: ['16'] }), 'A');
  assert.equal(m({ genre_ids: [16.0] }), 'A');
  assert.equal(m({ genre_ids: [28] }), '');
});

test('其他 TMDB 一级字段：status / vote_average / 点路径 / 原始 raw', () => {
  const text = [
    'movie:',
    '  系列:',
    '    belongs_to_collection.name: \'速度与激情\'',
    '  高分:',
    '    vote_average: \'8-10\'',
    '  完结:',
    '    status: \'Ended\'',
  ].join('\n');
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta).category;

  assert.equal(m({ raw: { belongs_to_collection: { name: '速度与激情' } } }), '系列');
  assert.equal(m({ belongs_to_collection: { name: '速度与激情' } }), '系列');
  assert.equal(m({ belongs_to_collection: { name: '别的系列' } }), '');
  assert.equal(m({ raw: { belongs_to_collection: {} } }), ''); // 空对象按缺失处理

  assert.equal(m({ vote_average: 8.5 }), '高分');
  assert.equal(m({ vote_average: '9' }), '高分');
  assert.equal(m({ vote_average: 10 }), '高分');
  assert.equal(m({ raw: { vote_average: 8.5 } }), '高分');
  assert.equal(m({ vote_average: 7.9 }), '');
  assert.equal(m({ vote_average: 11 }), '');

  assert.equal(m({ status: 'Ended' }), '完结');
  assert.equal(m({ raw: { status: 'Ended' } }), '完结');
  assert.equal(m({ status: 'Returning Series' }), '');
  assert.equal(m({ title: '未知字段不命中' }), '');
});

test('空值条件视为不存在：空/引号空串/~/null；分类因此成为无条件兜底', () => {
  const text = [
    'movie:',
    '  A:',
    '    genre_ids:',
    '    original_language: \'\'',
    '  B:',
    '    genre_ids: \'16\'',
    'tv:',
    '  X:',
    '    genre_ids: \'16\'',
  ].join('\n');
  const parsed = parse(text);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.categories.movie[0].name, 'A');
  assert.equal(parsed.categories.movie[0].conditions.length, 0);
  assert.equal(parsed.categories.movie[0].unconditional, true);
  assert.equal(parsed.categories.movie[1].conditions.length, 1);
  // A 不在最后 → 警告（tv 已定义，因此只有这一条警告）
  assert.equal(parsed.warnings.length, 1);
  assert.equal(parsed.warnings[0].line, 2);
  assert.match(parsed.warnings[0].message, /无条件分类 "A" 不在最后/);
  // 匹配：A 先命中（兜底在前）
  assert.equal(matchCategory(parsed.categories, 'movie', { genre_ids: [16] }).category, 'A');
  assert.equal(matchCategory(parsed.categories, 'movie', { genre_ids: [28] }).category, 'A');

  const tilde = parse('movie:\n  A:\n    genre_ids: ~\n');
  assert.equal(tilde.errors.length, 0);
  assert.equal(tilde.categories.movie[0].unconditional, true);
  const nul = parse('movie:\n  A:\n    genre_ids: null\n');
  assert.equal(nul.errors.length, 0);
  assert.equal(nul.categories.movie[0].unconditional, true);
});

test('数字与非引号标量：无引号数字、年份、逗号空项', () => {
  const parsed = parse('movie:\n  A:\n    genre_ids: 16\n    release_year: 2020\n');
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.categories.movie[0].conditions[0].values[0].items, ['16']);
  const m = (meta) => matchCategory(parsed.categories, 'movie', meta).category;
  assert.equal(m({ genre_ids: [16], release_date: '2020-06-01' }), 'A');
  assert.equal(m({ genre_ids: [16], release_date: '2021-06-01' }), '');
});

test('注释：整行注释、行内注释（引号外且前有空白）、引号内 # 保留', () => {
  const text = [
    '# 顶部注释',
    'movie: # 类型注释',
    '  # 分类注释',
    '  B:',
    '    genre_ids: \'16\' # 行内注释',
    '    # genre_ids: \'28\'',
    '  C:',
    '    title: \'C# Story\' # 引号内 # 不是注释',
    '  A: # 注释被去掉后为空分类（无条件兜底，放最后）',
    'tv:',
    '  X:',
    '    genre_ids: \'16\'',
    '',
  ].join('\n');
  const parsed = parse(text);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(parsed.categories.movie.map((c) => c.name), ['B', 'C', 'A']);
  assert.deepEqual(parsed.categories.movie[0].conditions[0].values[0].items, ['16']);
  assert.deepEqual(parsed.categories.movie[1].conditions[0].values[0].items, ['C# Story']);
  assert.equal(parsed.categories.movie[2].unconditional, true);
  assert.equal(parsed.categories.movie[2].line, 9);
  // A 是最后一个无条件兜底，且缩进与其它分类一致
  assert.equal(parsed.categories.movie[0].line, 4);
  assert.equal(parsed.categories.movie[1].line, 7);
  assert.equal(matchCategory(parsed.categories, 'movie', { title: 'C# Story' }).category, 'C');
  assert.equal(matchCategory(parsed.categories, 'movie', { title: '别的' }).category, 'A');
});

test('YAML 子集：CRLF / BOM / 前置 --- / 空行 / 宽松缩进（2 或 4 空格一致即可）', () => {
  const crlf = 'movie:\r\n  A:\r\n    genre_ids: \'16\'\r\n';
  assert.deepEqual(parse(crlf).errors, []);
  assert.equal(parse(crlf).categories.movie[0].line, 2);
  assert.equal(parse(crlf).categories.movie[0].conditions[0].line, 3);

  const bom = '\uFEFFmovie:\n  A:\n    genre_ids: \'16\'\n';
  assert.deepEqual(parse(bom).errors, []);
  assert.equal(parse(bom).categories.movie[0].name, 'A');

  const docStart = '---\nmovie:\n  A:\n    genre_ids: \'16\'\n';
  assert.deepEqual(parse(docStart).errors, []);
  assert.equal(parse(docStart).categories.movie[0].line, 3);

  // 4 空格缩进同样合法
  const four = 'movie:\n    A:\n        genre_ids: \'16\'\n';
  assert.deepEqual(parse(four).errors, []);
  assert.equal(parse(four).categories.movie[0].name, 'A');
  assert.equal(matchCategory(parse(four).categories, 'movie', { genre_ids: [16] }).category, 'A');
});

// ===========================================================================
// 6. 校验：错误带行号（不抛异常）
// ===========================================================================

test('非法缩进：与当前层级不一致 / 顶层非 0 缩进 / Tab', () => {
  const bad = parse('movie:\n  A:\n    genre_ids: \'16\'\n   original_language: zh\n');
  assert.equal(bad.errors.length >= 1, true);
  assert.equal(bad.errors[0].line, 4);
  assert.match(bad.errors[0].message, /缩进错误/);
  assert.equal(validateStrategy('movie:\n  A:\n    genre_ids: \'16\'\n   original_language: zh\n').ok, false);

  const top = parse('  movie:\n    A:\n      genre_ids: \'16\'\n');
  assert.ok(top.errors.some((e) => e.line === 1 && /顶层键必须为 0 缩进/.test(e.message)));
  assert.equal(top.errors[0].line, 1);

  const tab = parse('movie:\n\tA:\n\t\tgenre_ids: \'16\'\n');
  assert.ok(tab.errors.some((e) => e.line === 2 && /制表符/.test(e.message)));
  assert.ok(tab.errors.some((e) => e.line === 3 && /制表符/.test(e.message)));
});

test('重复分类名：报错带行号并指向首次定义', () => {
  const text = 'movie:\n  A:\n    genre_ids: \'16\'\n  A:\n    genre_ids: \'28\'\n';
  const r = parse(text);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].line, 4);
  assert.match(r.errors[0].message, /分类名重复/);
  assert.match(r.errors[0].message, /"A"/);
  assert.match(r.errors[0].message, /第 2 行/);
  assert.equal(r.categories.movie.length, 1);
  assert.equal(validateStrategy(text).ok, false);
});

test('非法分类名 / 缺条件映射 / 空名', () => {
  const slash = parse('movie:\n  A/B:\n    genre_ids: \'16\'\n');
  assert.equal(slash.errors.length, 1);
  assert.equal(slash.errors[0].line, 2);
  assert.match(slash.errors[0].message, /非法分类名/);

  for (const name of ['A:B', 'A*B', 'A?B', 'A"B', 'A<B', 'A>B', 'A|B', 'A\\\\B']) {
    const r = parse(`movie:\n  ${name}:\n    genre_ids: '16'\n`);
    assert.equal(r.errors.length, 1, `name=${name}`);
    assert.equal(r.errors[0].line, 2, `name=${name}`);
    assert.match(r.errors[0].message, /非法分类名/, `name=${name}`);
  }

  const dot = parse('movie:\n  ..:\n    genre_ids: \'16\'\n');
  assert.equal(dot.errors[0].line, 2);
  assert.match(dot.errors[0].message, /非法分类名/);

  const scalar = parse('movie:\n  A: 16\n');
  assert.equal(scalar.errors.length, 1);
  assert.equal(scalar.errors[0].line, 2);
  assert.match(scalar.errors[0].message, /缺少条件映射/);

  const empty = parse('movie:\n  "":\n    genre_ids: \'16\'\n');
  assert.equal(empty.errors.length, 1);
  assert.equal(empty.errors[0].line, 2);
  assert.match(empty.errors[0].message, /分类名不能为空/);
});

test('非法字段名 / 重复字段 / 嵌套映射 / 三层点路径', () => {
  const badField = parse('movie:\n  A:\n    Genre-Ids: \'16\'\n');
  assert.equal(badField.errors.length, 1);
  assert.equal(badField.errors[0].line, 3);
  assert.match(badField.errors[0].message, /非法字段名/);
  // 坏字段不产生条件 → 不当作无条件兜底，也不误报兜底顺序
  assert.equal(badField.categories.movie[0].conditions.length, 0);
  assert.equal(badField.categories.movie[0].unconditional, false);
  assert.equal(badField.warnings.filter((w) => /无条件/.test(w.message)).length, 0);

  const dupField = parse('movie:\n  A:\n    genre_ids: \'16\'\n    genre_ids: \'28\'\n');
  assert.equal(dupField.errors.length, 1);
  assert.equal(dupField.errors[0].line, 4);
  assert.match(dupField.errors[0].message, /重复字段/);
  assert.equal(dupField.categories.movie[0].conditions.length, 1);

  const nested = parse('movie:\n  A:\n    belongs_to_collection:\n      name: x\n');
  assert.ok(nested.errors.some((e) => e.line === 3 && /嵌套映射/.test(e.message)));

  const deep = parse('movie:\n  A:\n    a.b.c: x\n');
  assert.equal(deep.errors.length, 1);
  assert.equal(deep.errors[0].line, 3);
  assert.match(deep.errors[0].message, /非法字段名/);
});

test('非法取值/范围：release_year、genre_ids、vote_average、语言/国家、! 空值', () => {
  const cases = [
    ['movie:\n  A:\n    release_year: abc\n', 3, /release_year/],
    ['movie:\n  A:\n    release_year: \'2020-abc\'\n', 3, /release_year/],
    ['movie:\n  A:\n    release_year: \'2022-2020\'\n', 3, /起始值 2022 不能大于结束值 2020/],
    ['movie:\n  A:\n    release_year: \'2020-\'\n', 3, /缺少起始值或结束值/],
    ['movie:\n  A:\n    release_year: 999\n', 3, /release_year/],
    ['movie:\n  A:\n    release_year: 2500\n', 3, /超出范围/],
    ['movie:\n  A:\n    genre_ids: abc\n', 3, /genre_ids/],
    ['movie:\n  A:\n    genre_ids: \'16-abc\'\n', 3, /genre_ids/],
    ['movie:\n  A:\n    genre_ids: \'18-16\'\n', 3, /不能大于/],
    ['movie:\n  A:\n    genre_ids: 0\n', 3, /超出范围/],
    ['movie:\n  A:\n    vote_average: 11\n', 3, /vote_average/],
    ['movie:\n  A:\n    vote_average: \'7-11\'\n', 3, /超出范围/],
    ['movie:\n  A:\n    original_language: \'zh!ja\'\n', 3, /非法/],
    ['movie:\n  A:\n    origin_country: \'C-N-T\'\n', 3, /非法/],
    ['movie:\n  A:\n    genre_ids: \'!\'\n', 3, /"!" 后缺少值/],
    ['movie:\n  A:\n    genre_ids: \'16, !\'\n', 3, /"!" 后缺少值/],
  ];
  for (const [text, line, re] of cases) {
    const r = parse(text);
    assert.ok(r.errors.length >= 1, `should error: ${JSON.stringify(text)}`);
    assert.equal(r.errors[0].line, line, `line for ${JSON.stringify(text)}`);
    assert.match(r.errors[0].message, re, `message for ${JSON.stringify(text)}: ${r.errors[0].message}`);
    assert.equal(validateStrategy(text).ok, false);
  }
});

test('不支持的 YAML 结构：列表 / 锚点别名 / 块标量 / 行内集合，均带行号', () => {
  const list = parse('movie:\n  - A\n  - B\n');
  assert.deepEqual(errorLines(list), [2, 3]);
  assert.match(list.errors[0].message, /列表项/);
  assert.match(list.errors[1].message, /列表项/);
  assert.equal(list.errors[0].line, 2);

  const topList = parse('- A\n- B\n');
  assert.equal(topList.errors.length >= 2, true);
  assert.ok(topList.errors.some((e) => e.line === 1 && /列表项/.test(e.message)));

  const anchor = parse('movie:\n  A:\n    genre_ids: &g \'16\'\n');
  assert.ok(anchor.errors.some((e) => e.line === 3 && /锚点/.test(e.message)));

  const alias = parse('movie:\n  A:\n    genre_ids: *g\n');
  assert.ok(alias.errors.some((e) => e.line === 3 && /锚点/.test(e.message)));

  const block = parse('movie:\n  A:\n    genre_ids: |\n      16\n');
  assert.ok(block.errors.some((e) => e.line === 3 && /块标量/.test(e.message)));

  const folded = parse('movie:\n  A:\n    genre_ids: >\n      16\n');
  assert.ok(folded.errors.some((e) => e.line === 3 && /块标量/.test(e.message)));

  const inlineList = parse('movie:\n  A:\n    genre_ids: [16, 35]\n');
  assert.equal(inlineList.errors.length, 1);
  assert.equal(inlineList.errors[0].line, 3);
  assert.match(inlineList.errors[0].message, /行内集合/);

  const inlineMap = parse('movie:\n  A: {genre_ids: \'16\'}\n');
  assert.equal(inlineMap.errors.length, 1);
  assert.equal(inlineMap.errors[0].line, 2);
  assert.match(inlineMap.errors[0].message, /行内集合/);

  const inlineTop = parse('movie: [A]\n');
  assert.equal(inlineTop.errors.length, 1);
  assert.equal(inlineTop.errors[0].line, 1);
  assert.match(inlineTop.errors[0].message, /行内集合/);

  // 列表在分类条件层
  const deepList = parse('movie:\n  A:\n    genre_ids:\n      - 16\n');
  assert.ok(deepList.errors.some((e) => e.line === 4 && /列表项/.test(e.message)));
});

test('其他语法错误：顶层键非法/非映射、无法解析的行、引号未闭合、重复顶层键', () => {
  const unknown = parse('film:\n  A:\n    genre_ids: \'16\'\n');
  assert.equal(unknown.errors.length, 1);
  assert.equal(unknown.errors[0].line, 1);
  assert.match(unknown.errors[0].message, /不支持的顶层键/);
  assert.equal(unknown.categories.movie.length, 0);

  const scalarTop = parse('movie: A\n');
  assert.equal(scalarTop.errors.length, 1);
  assert.equal(scalarTop.errors[0].line, 1);
  assert.match(scalarTop.errors[0].message, /必须为缩进映射/);

  const junk = parse('movie:\n  A:\n    genre_ids 16\n');
  assert.equal(junk.errors.length, 1);
  assert.equal(junk.errors[0].line, 3);
  assert.match(junk.errors[0].message, /无法解析的行/);

  const openQuote = parse('movie:\n  A:\n    original_language: \'zh\n');
  assert.equal(openQuote.errors.length, 1);
  assert.equal(openQuote.errors[0].line, 3);
  assert.match(openQuote.errors[0].message, /引号未闭合/);

  const dupTop = parse('movie:\n  A:\n    genre_ids: \'16\'\nmovie:\n  B:\n    genre_ids: \'28\'\n');
  assert.ok(dupTop.errors.some((e) => e.line === 4 && /重复的顶层键/.test(e.message)));
});

test('空策略 / 非字符串输入：返回 errors，不抛异常', () => {
  for (const input of ['', '   \n\n', '# only comments\n']) {
    const p = parse(input);
    assert.ok(p.errors.length >= 1, `input=${JSON.stringify(input)}`);
    assert.equal(p.errors[0].line, 1);
    assert.match(p.errors[0].message, /策略为空/);
    assert.equal(validateStrategy(input).ok, false);
  }
  for (const bad of [null, undefined, 123, {}, []]) {
    const p = parse(bad);
    assert.ok(p.errors.length >= 1);
    assert.equal(validateStrategy(bad).ok, false);
    assert.doesNotThrow(() => parseStrategyYaml(bad));
  }
  // 随机垃圾文本均不抛异常
  for (const junkText of [':::', '!!!', 'a', 'a b c', 'movie:\n  A:\n    : 1\n', '\t\t', 'movie: {', 'movie:\n  A:\n    genre_ids: "16']) {
    assert.doesNotThrow(() => parseStrategyYaml(junkText), junkText);
    assert.equal(validateStrategy(junkText).ok, false, junkText);
  }
});

// ===========================================================================
// 7. 警告（不影响 ok）
// ===========================================================================

test('警告：无条件分类不在最后 / 多于一个 / 某类型无分类 / 缺少顶层键', () => {
  // 无条件不在最后
  const notLastText = 'movie:\n  A:\n  B:\n    genre_ids: \'16\'\ntv:\n  X:\n    genre_ids: \'16\'\n';
  const notLast = parse(notLastText);
  assert.deepEqual(notLast.errors, []);
  assert.equal(notLast.warnings.length, 1);
  assert.equal(notLast.warnings[0].line, 2);
  assert.match(notLast.warnings[0].message, /无条件分类 "A" 不在最后/);
  assert.equal(validateStrategy(notLastText).ok, true);

  // 多于一个无条件分类：A 不在最后 + 多兜底
  const multipleText = 'movie:\n  A:\n  B:\ntv:\n  X:\n    genre_ids: \'16\'\n';
  const multiple = parse(multipleText);
  assert.deepEqual(multiple.errors, []);
  assert.equal(multiple.warnings.length, 2);
  assert.ok(multiple.warnings.some((w) => w.line === 2 && /不在最后/.test(w.message)));
  assert.ok(multiple.warnings.some((w) => w.line === 3 && /无条件分类多于一个/.test(w.message)));
  assert.equal(validateStrategy(multipleText).ok, true);

  // 缺少 tv 顶层键
  const noTv = parse('movie:\n  A:\n    genre_ids: \'16\'\n');
  assert.deepEqual(noTv.errors, []);
  assert.equal(noTv.warnings.length, 1);
  assert.equal(noTv.warnings[0].line, 1);
  assert.match(noTv.warnings[0].message, /未定义 "tv" 分类/);
  assert.deepEqual(noTv.categories.tv, []);

  // 缺少 movie 顶层键
  const noMovie = parse('tv:\n  A:\n    genre_ids: \'16\'\n');
  assert.deepEqual(noMovie.errors, []);
  assert.ok(noMovie.warnings.some((w) => w.line === 1 && /未定义 "movie" 分类/.test(w.message)));
  assert.deepEqual(noMovie.categories.movie, []);

  // 类型下无分类
  const emptyTv = parse('movie:\n  A:\n    genre_ids: \'16\'\ntv:\n');
  assert.deepEqual(emptyTv.errors, []);
  assert.ok(emptyTv.warnings.some((w) => w.line === 4 && /"tv" 下未定义任何分类/.test(w.message)));
});

// ===========================================================================
// 8. resolveCategory：兼容 strategy 形态 / 关闭 / 手动分类 / reason
// ===========================================================================

test('resolveCategory：strategy 兼容 validate 结果 / parse 结果 / 原始 YAML / {categories} / {strategy}', () => {
  const cases = [
    ['原始 YAML 字符串', DEFAULT_YAML],
    ['validate 结果', defaultResult],
    ['parse 结果', parseStrategyYaml(DEFAULT_YAML)],
    ['{categories}', { categories: cats }],
    ['嵌套 {strategy}', { strategy: DEFAULT_YAML }],
    ['{movie,tv}', cats],
  ];
  for (const [label, strategyValue] of cases) {
    const r = resolveCategory({
      strategy: strategyValue,
      mediaType: 'movie',
      metadata: { original_language: 'zh', genre_ids: [18] },
      categoryEnabled: true,
    });
    assert.deepEqual(r, { category: '华语电影', reason: 'matched' }, label);
    assert.deepEqual(Object.keys(r).sort(), ['category', 'reason'], label);
  }
  // tv 分支
  const tvRes = resolveCategory({
    strategy: defaultResult,
    mediaType: 'tv',
    metadata: { genre_ids: [16], origin_country: ['CN'] },
    categoryEnabled: true,
  });
  assert.deepEqual(tvRes, { category: '国漫', reason: 'matched' });
});

test('resolveCategory：关闭分类优先于手动分类，返回空字符串', () => {
  for (const flag of [false, 0, 'false', '0']) {
    const r = resolveCategory({
      strategy: DEFAULT_YAML,
      mediaType: 'tv',
      metadata: { genre_ids: [16], origin_country: ['CN'] },
      categoryEnabled: flag,
      forceCategory: '手动分类',
    });
    assert.deepEqual(r, { category: '', reason: 'disabled' }, `flag=${JSON.stringify(flag)}`);
  }
  // 未传/undefined/true 均视为开启
  for (const flag of [undefined, true]) {
    const r = resolveCategory({
      strategy: DEFAULT_YAML,
      mediaType: 'tv',
      metadata: { genre_ids: [16], origin_country: ['CN'] },
      categoryEnabled: flag,
    });
    assert.equal(r.category, '国漫');
    assert.equal(r.reason, 'matched');
  }
});

test('resolveCategory：无元数据 / 无命中 / 无 未分类 的 reason 与 category', () => {
  const noMetaTv = resolveCategory({ strategy: defaultResult, mediaType: 'tv', metadata: null, categoryEnabled: true });
  assert.deepEqual(noMetaTv, { category: '未分类', reason: 'no-metadata' });

  const noMetaMovie = resolveCategory({ strategy: defaultResult, mediaType: 'movie', metadata: {}, categoryEnabled: true });
  assert.deepEqual(noMetaMovie, { category: '', reason: 'no-metadata' });

  // raw-only 元数据也算有元数据
  const rawOnly = resolveCategory({
    strategy: defaultResult,
    mediaType: 'movie',
    metadata: { raw: { genre_ids: [16], original_language: 'zh' } },
    categoryEnabled: true,
  });
  assert.deepEqual(rawOnly, { category: '动画电影', reason: 'matched' });

  // 自定义策略：有元数据但无命中且无兜底
  const custom = 'movie:\n  A:\n    genre_ids: \'16\'\n';
  const noHit = resolveCategory({ strategy: custom, mediaType: 'movie', metadata: { genre_ids: [28] }, categoryEnabled: true });
  assert.deepEqual(noHit, { category: '', reason: 'no-match' });
  const hit = resolveCategory({ strategy: custom, mediaType: 'movie', metadata: { genre_ids: [16] }, categoryEnabled: true });
  assert.deepEqual(hit, { category: 'A', reason: 'matched' });
  const missing = resolveCategory({ strategy: custom, mediaType: 'movie', metadata: null, categoryEnabled: true });
  assert.deepEqual(missing, { category: '', reason: 'no-metadata' });

  // validate 失败 / 原始 YAML 非法 → invalid-strategy
  const badYaml = resolveCategory({
    strategy: 'movie:\n  A:\n    release_year: \'2022-2020\'\n',
    mediaType: 'movie',
    metadata: {},
    categoryEnabled: true,
  });
  assert.deepEqual(badYaml, { category: '', reason: 'invalid-strategy' });
  const badValidated = resolveCategory({
    strategy: validateStrategy('movie:\n  A:\n    release_year: \'2022-2020\'\n'),
    mediaType: 'movie',
    metadata: {},
    categoryEnabled: true,
  });
  assert.deepEqual(badValidated, { category: '', reason: 'invalid-strategy' });
});

test('resolveCategory：手动分类 forceCategory 覆盖（含 不分类 与空串）', () => {
  const base = { strategy: DEFAULT_YAML, mediaType: 'movie', metadata: { original_language: 'zh' }, categoryEnabled: true };
  assert.deepEqual(resolveCategory({ ...base, forceCategory: '我的收藏' }), { category: '我的收藏', reason: 'forced' });
  assert.deepEqual(resolveCategory({ ...base, forceCategory: '不分类' }), { category: '', reason: 'forced' });
  assert.deepEqual(resolveCategory({ ...base, forceCategory: '' }), { category: '', reason: 'forced' });
  assert.deepEqual(resolveCategory({ ...base, forceCategory: '  不分类  ' }), { category: '', reason: 'forced' });
  // null / undefined 不覆盖
  assert.deepEqual(resolveCategory({ ...base, forceCategory: null }), { category: '华语电影', reason: 'matched' });
  assert.deepEqual(resolveCategory({ ...base, forceCategory: undefined }), { category: '华语电影', reason: 'matched' });
});

test('resolveCategory / matchCategory：不抛异常、非法 mediaType 返回安全值', () => {
  assert.doesNotThrow(() => resolveCategory(null));
  assert.doesNotThrow(() => resolveCategory({ strategy: {}, mediaType: 'music', metadata: {}, categoryEnabled: true }));
  assert.deepEqual(resolveCategory({ strategy: DEFAULT_YAML, mediaType: 'music', metadata: {}, categoryEnabled: true }),
    { category: '', reason: 'invalid-media-type' });
  assert.deepEqual(resolveCategory(null), { category: '', reason: 'invalid-media-type' });

  assert.doesNotThrow(() => matchCategory(null, 'movie', null));
  assert.doesNotThrow(() => matchCategory(cats, 'music', { genre_ids: [16] }));
  assert.deepEqual(matchCategory(cats, 'music', { genre_ids: [16] }), { category: '', matched: false, index: -1 });
  assert.deepEqual(matchCategory(undefined, 'movie', {}), { category: '', matched: false, index: -1 });
  assert.deepEqual(Object.keys(matchCategory(cats, 'movie', { genre_ids: [16] })).sort(), ['category', 'index', 'matched']);
});

test('matchCategory 也接受 parse/validate 结果与原始 YAML；手写分类数组亦可匹配', () => {
  const meta = { genre_ids: [16], origin_country: ['CN'] };
  assert.equal(matchCategory(defaultResult, 'tv', meta).category, '国漫');
  assert.equal(matchCategory(parseStrategyYaml(DEFAULT_YAML), 'tv', meta).category, '国漫');
  assert.equal(matchCategory(DEFAULT_YAML, 'tv', meta).category, '国漫');

  // 手写最小分类（无条件分类以 conditions: [] 表示）
  const custom = [
    { name: '动画', conditions: [{ field: 'genre_ids', line: 1, values: [{ negate: false, range: false, items: ['16'] }] }] },
    { name: '未分类', conditions: [] },
  ];
  assert.equal(matchCategory(custom, 'tv', { genre_ids: [16] }).category, '动画');
  assert.equal(matchCategory(custom, 'tv', { genre_ids: [99] }).category, '未分类');
  assert.equal(matchCategory(custom, 'tv', null).category, '未分类');
});

// ===========================================================================
// 9. 辅助导出：normalizeMetadata / buildMetadata / hashStrategy
// ===========================================================================

test('hashStrategy：sha256 hex，与 crypto 公式一致，可跨 YAML 副本比对', () => {
  const docsFile = path.join(__dirname, '..', '..', 'docs', 'design', 'category-strategy-default.yaml');
  const docsText = fs.readFileSync(docsFile, 'utf8');
  const expected = crypto.createHash('sha256').update(docsText, 'utf8').digest('hex');
  assert.equal(hashStrategy(DEFAULT_YAML), expected);
  assert.equal(hashStrategy(DEFAULT_YAML), hashStrategy(docsText));
  assert.equal(hashStrategy(DEFAULT_YAML), hashStrategy(fs.readFileSync(
    path.join(__dirname, '..', 'lib', 'organize', 'category-strategy-default.yaml'), 'utf8')));
  assert.match(hashStrategy('abc'), /^[0-9a-f]{64}$/);
  assert.equal(hashStrategy('abc'), crypto.createHash('sha256').update('abc').digest('hex'));
  assert.notEqual(hashStrategy(DEFAULT_YAML), hashStrategy(DEFAULT_YAML + '\n'));
});

test('normalizeMetadata / buildMetadata：兼容原始详情与简化元数据，不修改入参', () => {
  const rawMeta = {
    raw: {
      title: '某电影',
      release_date: '2021-07-01',
      genre_ids: [16],
      original_language: 'ZH',
      production_countries: [{ iso_3166_1: 'cn' }],
      origin_country: ['us'],
      status: 'Released',
      vote_average: 8.2,
    },
  };
  const before = JSON.stringify(rawMeta);
  const meta = normalizeMetadata('movie', rawMeta);
  assert.equal(JSON.stringify(rawMeta), before); // 不修改入参
  assert.equal(meta.release_year, '2021');
  assert.equal(meta.year, 2021);
  assert.deepEqual(meta.genre_ids, ['16']);
  assert.equal(meta.original_language, 'zh');
  assert.deepEqual(meta.production_countries, ['CN']);
  assert.deepEqual(meta.origin_country, ['US']);
  assert.equal(meta.title, '某电影');
  assert.equal(meta.status, 'Released');
  assert.equal(meta.vote_average, 8.2);

  // 简化元数据（tmdb.js 归一化结果风格）
  const simple = normalizeMetadata('tv', {
    title: '某剧',
    year: 2020,
    genre_ids: [18],
    original_language: 'ja',
    origin_country: ['JP'],
    release_date: '2020-01-01',
    raw: { first_air_date: '2020-01-01' },
  });
  assert.equal(simple.release_year, '2020');
  assert.equal(simple.original_language, 'ja');
  assert.deepEqual(simple.origin_country, ['JP']);

  // 缺失字段不补空串（meta 中保持缺省/空），year 可由 release_date 推出
  const onlyDate = normalizeMetadata('movie', { release_date: '2019-03-02' });
  assert.equal(onlyDate.release_year, '2019');
  assert.equal(onlyDate.original_language, '');
  assert.deepEqual(onlyDate.genre_ids, []);

  // 单参形式 / 空值安全
  assert.equal(normalizeMetadata({ mediaType: 'movie', year: 2022 }).release_year, '2022');
  assert.deepEqual(normalizeMetadata('movie', null), { mediaType: 'movie', raw: {} });
  assert.deepEqual(normalizeMetadata('tv', 'oops'), { mediaType: 'tv', raw: {} });
  assert.deepEqual(buildMetadata('movie', rawMeta), normalizeMetadata('movie', rawMeta));
});

// ===========================================================================
// 10. 端到端：默认策略 × 构造的 TMDB 元数据（含 raw 形态）
// ===========================================================================

test('端到端：原始 TMDB 详情形态（fields 全在 raw）经默认策略分类', () => {
  const cases = [
    ['movie', { raw: { title: '流浪地球', original_language: 'zh', genre_ids: [878, 35], release_date: '2019-02-05' } }, '华语电影'],
    ['movie', { raw: { title: 'Toy Story', original_language: 'en', genre_ids: [16], release_date: '1995-11-22' } }, '动画电影'],
    ['movie', { raw: { title: 'Inception', original_language: 'en', genre_ids: [28, 878], release_date: '2010-07-16' } }, '外语电影'],
    ['tv', { raw: { name: '斗罗大陆', original_language: 'zh', genre_ids: [16], origin_country: ['CN'], first_air_date: '2018-01-20' } }, '国漫'],
    ['tv', { raw: { name: '进击的巨人', original_language: 'ja', genre_ids: [16], origin_country: ['JP'], first_air_date: '2013-04-07' } }, '日番'],
    ['tv', { raw: { name: 'Planet Earth', original_language: 'en', genre_ids: [99], origin_country: ['GB'], first_air_date: '2006-03-05' } }, '纪录片'],
    ['tv', { raw: { name: 'Peppa Pig', original_language: 'en', genre_ids: [10762], origin_country: ['GB'], first_air_date: '2004-05-31' } }, '儿童'],
    ['tv', { raw: { name: 'Running Man', original_language: 'ko', genre_ids: [10764], origin_country: ['KR'], first_air_date: '2010-07-11' } }, '综艺'],
    ['tv', { raw: { name: '觉醒年代', original_language: 'zh', genre_ids: [18], origin_country: ['CN'], first_air_date: '2021-02-01' } }, '国产剧'],
    ['tv', { raw: { name: 'Breaking Bad', original_language: 'en', genre_ids: [18], origin_country: ['US'], first_air_date: '2008-01-20' } }, '欧美剧'],
    ['tv', { raw: { name: '鱿鱼游戏', original_language: 'ko', genre_ids: [18], origin_country: ['KR'], first_air_date: '2021-09-17' } }, '日韩剧'],
    ['tv', { raw: { name: 'Some Show', original_language: 'pt', genre_ids: [18], origin_country: ['BR'], first_air_date: '2022-01-01' } }, '未分类'],
  ];
  for (const [mediaType, meta, expected] of cases) {
    const r = matchCategory(cats, mediaType, meta);
    assert.equal(r.category, expected, `${mediaType} ${JSON.stringify(meta.raw.name)}`);
    assert.equal(r.matched, true);
    assert.equal(r.index >= 0 && r.index < (mediaType === 'movie' ? 3 : 9), true);
  }
});

test('端到端：resolveCategory 用于 planner 的调用形态（strategy 来自 getStrategy().categories）', () => {
  const categoryEnabled = true;
  const calls = [
    [{ mediaType: 'movie', metadata: { original_language: 'zh', genre_ids: [18] } }, '华语电影'],
    [{ mediaType: 'movie', metadata: { original_language: 'en', genre_ids: [16] } }, '动画电影'],
    [{ mediaType: 'tv', metadata: { genre_ids: [16], origin_country: ['CN'] } }, '国漫'],
    [{ mediaType: 'tv', metadata: null }, '未分类'],
  ];
  for (const [input, expected] of calls) {
    const res = resolveCategory({ strategy: defaultResult.categories, categoryEnabled, ...input });
    assert.equal(res.category, expected);
  }
  // 关闭分类：全部空字符串
  for (const [input] of calls) {
    const res = resolveCategory({ strategy: defaultResult.categories, categoryEnabled: false, ...input });
    assert.equal(res.category, '');
    assert.equal(res.reason, 'disabled');
  }
});
