'use strict';

/**
 * 影视整理模板测试（template.js）。
 * 覆盖：默认模板、上下文构建、if/elif/else/嵌套、for/set、过滤器与运算符、空白裁剪与注释、
 * 路径安全（非法字符/越级/绝对路径/空段/尾点）、截断、未知变量、带行号的编译错误、validateTemplate 校验。
 * 每个用例独立构造输入，不依赖其它用例的执行结果。
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  compileTemplate,
  validateTemplate,
  renderTemplate,
  buildTemplateContext,
  DEFAULT_MOVIE_TEMPLATE,
  DEFAULT_TV_TEMPLATE,
  DEFAULT_TEMPLATES,
  MAX_SEGMENT_LENGTH,
} = require('../lib/organize/template');

/** 电影上下文：默认带 年份 + 2160p + .mkv。 */
function movieCtx(over = {}) {
  return buildTemplateContext({
    title: '流浪地球',
    year: 2019,
    part: '',
    videoFormat: '2160p',
    fileExt: '.mkv',
    mediaType: 'movie',
    ...over,
  });
}

/** 剧集上下文：默认 S01E03 + 年份 2023 + .mkv。 */
function tvCtx(over = {}) {
  return buildTemplateContext({
    title: '三体',
    year: 2023,
    season: 1,
    episode: 3,
    episodeTitle: '',
    part: '',
    fileExt: '.mkv',
    mediaType: 'tv',
    ...over,
  });
}

const codes = (warnings) => (warnings || []).map((w) => w.code);
const hasCode = (warnings, code) => codes(warnings).includes(code);
const hasMessage = (list, part) => (list || []).some((item) => String(item.message || '').includes(part));

const ILLEGAL_SEGMENT_CHARS = /[/\\:*?"<>|\u0000-\u001f]/;

function assertSafeSegments(segments) {
  for (const seg of segments) {
    assert.equal(ILLEGAL_SEGMENT_CHARS.test(seg), false, `路径段含非法字符: ${JSON.stringify(seg)}`);
    assert.notEqual(seg, '.');
    assert.notEqual(seg, '..');
    assert.equal(seg.startsWith('/'), false, `路径段不应以 / 开头: ${JSON.stringify(seg)}`);
    assert.equal(seg.startsWith('\\'), false, `路径段不应以 \\ 开头: ${JSON.stringify(seg)}`);
  }
}

// ---------------------------------------------------------------------------
// 导出与默认模板
// ---------------------------------------------------------------------------

test('模块导出接口齐全，默认模板常量一致', () => {
  for (const fn of [compileTemplate, validateTemplate, renderTemplate, buildTemplateContext]) {
    assert.equal(typeof fn, 'function');
  }
  assert.equal(typeof DEFAULT_MOVIE_TEMPLATE, 'string');
  assert.equal(typeof DEFAULT_TV_TEMPLATE, 'string');
  assert.equal(DEFAULT_TEMPLATES.movie, DEFAULT_MOVIE_TEMPLATE);
  assert.equal(DEFAULT_TEMPLATES.tv, DEFAULT_TV_TEMPLATE);
  assert.equal(typeof MAX_SEGMENT_LENGTH, 'number');
  assert.ok(MAX_SEGMENT_LENGTH >= 64);
});

test('默认电影模板：可编译、变量齐全、validateTemplate 通过且预览为「目录 + 文件」', () => {
  const compiled = compileTemplate(DEFAULT_MOVIE_TEMPLATE);
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.ast.type, 'root');
  for (const name of ['title', 'year', 'part', 'videoFormat', 'fileExt']) {
    assert.ok(Array.from(compiled.variables).includes(name), `缺少变量 ${name}`);
  }

  const res = validateTemplate(DEFAULT_MOVIE_TEMPLATE, 'movie');
  assert.equal(res.ok, true);
  assert.deepEqual(res.errors, []);
  assert.equal(res.preview.segments.length, 2);
  assert.deepEqual(res.preview.segments, ['流浪地球 (2019)', '流浪地球 (2019) - 2160p.mkv']);
  assert.equal(res.preview.fileName, '流浪地球 (2019) - 2160p.mkv');
  assert.ok(res.preview.fileName.endsWith('.mkv'));
});

test('默认电影模板渲染：年份/部/格式可选，缺失时相应片段整体消失', () => {
  // 有年份 + 有 part + 有格式
  let out = renderTemplate(DEFAULT_MOVIE_TEMPLATE, {
    ...movieCtx(),
    part: 'Part1',
    videoFormat: '1080p',
  });
  assert.deepEqual(out.segments, ['流浪地球 (2019)', '流浪地球 (2019)-Part1 - 1080p.mkv']);
  assert.equal(out.fileName, out.segments[out.segments.length - 1]);
  assert.deepEqual(out.dirSegments, ['流浪地球 (2019)']);
  assert.deepEqual(out.warnings, []);

  // 无年份：目录不带括号，文件名也不带；无 part：不出现孤立的 "-"
  out = renderTemplate(DEFAULT_MOVIE_TEMPLATE, movieCtx({ year: undefined, part: '', videoFormat: '2160p' }));
  assert.deepEqual(out.segments, ['流浪地球', '流浪地球 - 2160p.mkv']);
  assert.equal(out.fileName, '流浪地球 - 2160p.mkv');
  assert.equal(out.fileName.includes('()'), false);

  // 无格式：文件名不带 " - "
  out = renderTemplate(DEFAULT_MOVIE_TEMPLATE, movieCtx({ videoFormat: '', part: 'Part2' }));
  assert.deepEqual(out.segments, ['流浪地球 (2019)', '流浪地球 (2019)-Part2.mkv']);
});

test('默认剧集模板：可编译、变量齐全、validateTemplate 通过且预览含季目录与集标题', () => {
  const compiled = compileTemplate(DEFAULT_TV_TEMPLATE);
  assert.deepEqual(compiled.errors, []);
  for (const name of ['title', 'year', 'season', 'season_episode', 'part', 'episode', 'fileExt']) {
    assert.ok(Array.from(compiled.variables).includes(name), `缺少变量 ${name}`);
  }

  const res = validateTemplate(DEFAULT_TV_TEMPLATE, 'tv');
  assert.equal(res.ok, true);
  assert.deepEqual(res.errors, []);
  assert.deepEqual(res.preview.segments, ['三体 (2023)', 'Season 01', '三体 - S01E01 - 第 01 集.mkv']);
  assert.equal(res.preview.fileName, '三体 - S01E01 - 第 01 集.mkv');
});

test('默认剧集模板渲染：Season 目录、SxxExx、part、集数与扩展名', () => {
  let out = renderTemplate(DEFAULT_TV_TEMPLATE, tvCtx());
  assert.deepEqual(out.segments, ['三体 (2023)', 'Season 01', '三体 - S01E03 - 第 03 集.mkv']);
  assert.equal(out.fileName, '三体 - S01E03 - 第 03 集.mkv');
  assert.deepEqual(out.dirSegments, ['三体 (2023)', 'Season 01']);
  assert.deepEqual(out.warnings, []);

  out = renderTemplate(DEFAULT_TV_TEMPLATE, tvCtx({ year: 2022, season: 2, episode: 5, part: 'Part1' }));
  assert.deepEqual(out.segments, ['三体 (2022)', 'Season 02', '三体 - S02E05-Part1 - 第 05 集.mkv']);

  // 多集合集：episode 用范围串，SxxExx 与「第 x 集」都反映范围
  out = renderTemplate(DEFAULT_TV_TEMPLATE, tvCtx({ episode: '01-02', year: undefined }));
  assert.deepEqual(out.segments, ['三体', 'Season 01', '三体 - S01E01-E02 - 第 01-02 集.mkv']);

  // 无年份：目录不带括号
  out = renderTemplate(DEFAULT_TV_TEMPLATE, tvCtx({ year: undefined }));
  assert.deepEqual(out.segments, ['三体', 'Season 01', '三体 - S01E03 - 第 03 集.mkv']);
});

// ---------------------------------------------------------------------------
// buildTemplateContext
// ---------------------------------------------------------------------------

test('buildTemplateContext：季/集两位补零、season_episode、season_fmt 与 fileExt', () => {
  const ctx = buildTemplateContext({ title: '三体', year: 2023, season: 2, episode: 5, fileExt: '.mkv', mediaType: 'tv' });
  assert.equal(ctx.season, '02');
  assert.equal(ctx.episode, '05');
  assert.equal(ctx.season_episode, 'S02E05');
  assert.equal(ctx.season_fmt, 'S02');
  assert.equal(ctx.fileExt, '.mkv');
  assert.equal(ctx.year, 2023);
  assert.equal(ctx.title_year, '三体 (2023)');
  assert.equal(ctx.type, '电视剧');
});

test('buildTemplateContext：数字/字符串季集都能转两位；TV 缺省季为 01，电影无集数时为空', () => {
  const fromString = buildTemplateContext({ title: 'X', season: '1', episode: '3', fileExt: '.mkv', mediaType: 'tv' });
  assert.equal(fromString.season, '01');
  assert.equal(fromString.episode, '03');
  assert.equal(fromString.season_episode, 'S01E03');

  const fromNumber = buildTemplateContext({ title: 'X', season: 12, episode: 100, fileExt: '.mkv', mediaType: 'tv' });
  assert.equal(fromNumber.season, '12');
  assert.equal(fromNumber.episode, '100');
  assert.equal(fromNumber.season_episode, 'S12E100');

  // 剧集未给季：默认第 1 季
  const noSeason = buildTemplateContext({ title: 'X', episode: 4, fileExt: '.mkv', mediaType: 'tv' });
  assert.equal(noSeason.season, '01');
  assert.equal(noSeason.episode, '04');
  assert.equal(noSeason.season_episode, 'S01E04');

  // 电影无季集：保持为空串，不生成 Season
  const movie = buildTemplateContext({ title: '流浪地球', year: 2019, fileExt: '.mkv', mediaType: 'movie' });
  assert.equal(movie.season, '');
  assert.equal(movie.episode, '');
  assert.equal(movie.season_episode, '');
  assert.equal(movie.season_fmt, '');
  assert.equal(movie.type, '电影');
  assert.equal(movie.title_year, '流浪地球 (2019)');
});

test('buildTemplateContext：episode 集标题不覆盖集数，episodeTitle 生成 episode_title / episodeTitle', () => {
  // 集数与集标题同时存在：episode 保持集数
  const both = buildTemplateContext({
    title: '三体',
    season: 1,
    episode: 3,
    episodeTitle: '科学边界',
    fileExt: '.mkv',
    mediaType: 'tv',
  });
  assert.equal(both.episode, '03');
  assert.equal(both.season_episode, 'S01E03');
  assert.equal(both.episode_title, '科学边界');
  assert.equal(both.episodeTitle, '科学边界');

  // 只给集标题（item.episode 是文本而非集数）：不当作集数，落到 episode_title
  const titleOnly = buildTemplateContext({
    title: '三体',
    season: 1,
    episode: '科学边界',
    fileExt: '.mkv',
    mediaType: 'tv',
  });
  assert.equal(titleOnly.episode, '');
  assert.equal(titleOnly.season_episode, '');
  assert.equal(titleOnly.episode_title, '科学边界');
  assert.equal(titleOnly.episodeTitle, '科学边界');
  assert.equal(titleOnly.season, '01');

  // 两种写法都能在模板中使用
  const out = renderTemplate(
    '{{ title }}/Season {{ season }}/{{ title }} - {{ season_episode }} - {{ episode_title }} ({{ episodeTitle }}){{ fileExt }}',
    both,
  );
  assert.deepEqual(out.segments, ['三体', 'Season 01', '三体 - S01E03 - 科学边界 (科学边界).mkv']);
  assert.deepEqual(out.warnings, []);
});

test('buildTemplateContext：别名与默认值（originalTitle/part/videoFormat/resolution/fileExt 等）', () => {
  const ctx = buildTemplateContext({
    title: '流浪地球',
    originalTitle: 'The Wandering Earth',
    year: '2019',
    part: 2,
    videoFormat: '1080p',
    resolution: '2160p',
    resourceType: 'WEB-DL',
    videoCodec: 'H265',
    audioCodec: 'AAC',
    releaseGroup: 'FRDS',
    sourceName: '流浪地球.2019.2160p.WEB-DL.H265.AAC.mkv',
    mediaType: 'movie',
    category: '华语电影',
  });
  assert.equal(ctx.title, '流浪地球');
  assert.equal(ctx.original_title, 'The Wandering Earth');
  assert.equal(ctx.year, 2019);
  assert.equal(ctx.part, 'Part2');
  assert.equal(ctx.videoFormat, '1080p');
  assert.equal(ctx.resourceType, 'WEB-DL');
  assert.equal(ctx.videoCodec, 'H265');
  assert.equal(ctx.audioCodec, 'AAC');
  assert.equal(ctx.releaseGroup, 'FRDS');
  assert.equal(ctx.category, '华语电影');
  // 没给 fileExt 时从 sourceName 的后缀兜底
  assert.equal(ctx.fileExt, '.mkv');

  // 直接接受 recognize() 的返回对象（ext 字段 + episodeStart/episodeEnd）
  const fromRecognize = buildTemplateContext({
    mediaType: 'tv',
    title: '三体',
    year: 2023,
    season: 1,
    episode: '01-02',
    episodeStart: 1,
    episodeEnd: 2,
    ext: '.mkv',
  });
  assert.equal(fromRecognize.episode, '01-02');
  assert.equal(fromRecognize.season_episode, 'S01E01-E02');
  assert.equal(fromRecognize.fileExt, '.mkv');
});

// ---------------------------------------------------------------------------
// if / elif / else / 嵌套
// ---------------------------------------------------------------------------

test('if/elif/else 分支选择与嵌套 if', () => {
  const tpl = '{% if part %}P{% elif year %}Y{% else %}N{% endif %}/{{ title }}{{ fileExt }}';
  const render = (ctx) => renderTemplate(tpl, { title: 'T', fileExt: '.mkv', ...ctx }).segments[0];

  assert.equal(render({ part: 'Part1', year: 2019 }), 'P');
  assert.equal(render({ part: '', year: 2019 }), 'Y');
  assert.equal(render({ part: '', year: '' }), 'N');
  assert.equal(render({}), 'N');

  // 嵌套：外层 if 中再嵌 if/else
  const nested = '{% if year %}{% if part %}P{% else %}N{% endif %}{% else %}Y{% endif %}/{{ title }}{{ fileExt }}';
  const renderNested = (ctx) => renderTemplate(nested, { title: 'T', fileExt: '.mkv', ...ctx }).segments[0];
  assert.equal(renderNested({ year: 2019, part: 'Part1' }), 'P');
  assert.equal(renderNested({ year: 2019, part: '' }), 'N');
  assert.equal(renderNested({ year: '', part: '' }), 'Y');

  // 空串 / 0 / 未定义 都按假值处理
  const truthy = '{% if n %}Y{% else %}N{% endif %}/{{ fileExt }}';
  assert.equal(renderTemplate(truthy, { n: 0, fileExt: '.mkv' }).segments[0], 'N');
  assert.equal(renderTemplate(truthy, { n: 1, fileExt: '.mkv' }).segments[0], 'Y');
  assert.equal(renderTemplate(truthy, { n: '', fileExt: '.mkv' }).segments[0], 'N');
  assert.equal(renderTemplate(truthy, { n: 'x', fileExt: '.mkv' }).segments[0], 'Y');
});

// ---------------------------------------------------------------------------
// for / set
// ---------------------------------------------------------------------------

test('for 循环：遍历列表/对象键，循环变量可用且不泄漏到循环外', () => {
  let out = renderTemplate('{% for x in items %}{{ x }}-{% endfor %}{{ title }}/{{ fileExt }}', {
    items: ['甲', '乙', '丙'],
    title: 'T',
    fileExt: '.mkv',
  });
  assert.deepEqual(out.segments, ['甲-乙-丙-T', '.mkv']);
  assert.deepEqual(out.warnings, []);

  // 嵌套 for
  out = renderTemplate('{% for a in xs %}{% for b in ys %}{{ a }}{{ b }}{% endfor %}{% endfor %}/{{ fileExt }}', {
    xs: ['1', '2'],
    ys: ['a', 'b'],
    fileExt: '.mkv',
  });
  assert.equal(out.segments[0], '1a1b2a2b');

  // 遍历对象取键
  out = renderTemplate('{% for k in obj %}{{ k }}{% endfor %}/{{ fileExt }}', {
    obj: { a: 1, b: 2 },
    fileExt: '.mkv',
  });
  assert.equal(out.segments[0], 'ab');

  // 循环变量覆盖上下文同名变量，但不污染循环外（`~` 是安全字面量；`|` 属于非法路径字符会被清理）
  out = renderTemplate('{% for x in xs %}{{ x }}{% endfor %}~{{ x }}/{{ fileExt }}', {
    xs: ['L'],
    x: 'OUT',
    fileExt: '.mkv',
  });
  assert.equal(out.segments[0], 'L~OUT');
});

test('set 赋值：可保存表达式结果供后续使用，支持与过滤器/拼接组合', () => {
  let out = renderTemplate('{% set se = "S" + season + "E" + episode %}{{ title }}/{{ title }} - {{ se }}{{ fileExt }}', tvCtx());
  assert.deepEqual(out.segments, ['三体', '三体 - S01E03.mkv']);
  assert.deepEqual(out.warnings, []);

  out = renderTemplate('{% set t = title | upper %}{{ t }}/{{ t }}{{ fileExt }}', { title: 'abc', fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['ABC', 'ABC.mkv']);

  // set 的变量也参与变量收集
  const compiled = compileTemplate('{% set y = year %}{{ y }}');
  assert.deepEqual(compiled.errors, []);
  assert.ok(Array.from(compiled.variables).includes('y'));
  assert.ok(Array.from(compiled.variables).includes('year'));
});

// ---------------------------------------------------------------------------
// 过滤器 / 运算符
// ---------------------------------------------------------------------------

test('过滤器：default / lower / upper / trim / replace / int / string', () => {
  const render = (tpl, ctx) => renderTemplate(`${tpl}/{{ title }}{{ fileExt }}`, { title: 'T', fileExt: '.mkv', ...ctx }).segments[0];

  // default：变量未定义时回退；空串按 Jinja 语义不回退
  assert.equal(render('{{ part | default("无") }}', { part: 'Part1' }), 'Part1');
  assert.equal(render('{{ part | default("无") }}', {}), '无');
  assert.equal(render('A{{ part | default("无") }}', { part: '' }), 'A');

  // lower / upper / trim
  assert.equal(render('{{ title | lower }}', { title: 'AbC' }), 'abc');
  assert.equal(render('{{ title | upper }}', { title: 'AbC' }), 'ABC');
  assert.equal(render('{{ title | trim }}', { title: '  AbC  ' }), 'AbC');
  assert.equal(render('{{ title | trim }}', { title: '  AbC  ' }), 'AbC');

  // replace：全部替换
  assert.equal(render('{{ title | replace("a", "b") }}', { title: 'banana' }), 'bbnbnb');
  assert.equal(render('{{ title | replace(" ", "_") }}', { title: 'a b c' }), 'a_b_c');

  // int / string
  assert.equal(render('{{ n | int }}', { n: '03' }), '3');
  assert.equal(render('{{ n | int }}', { n: 'abc' }), '0');
  assert.equal(render('{{ n | string }}', { n: 42 }), '42');
  assert.equal(render('{{ s | string }}', { s: 'x' }), 'x');

  // 链式过滤器
  assert.equal(
    render('{{ title | trim | upper | replace(" ", "_") }}', { title: '  hello world  ' }),
    'HELLO_WORLD',
  );
});

test('运算符：not / and / or / 比较 / in / not in / + 拼接与括号', () => {
  const render = (cond, ctx) => renderTemplate(`{% if ${cond} %}Y{% else %}N{% endif %}/{{ fileExt }}`, { fileExt: '.mkv', ...ctx }).segments[0];

  assert.equal(render('not part', { part: '' }), 'Y');
  assert.equal(render('not part', { part: 'Part1' }), 'N');
  assert.equal(render('a and b', { a: 'x', b: 'y' }), 'Y');
  assert.equal(render('a and b', { a: 'x', b: '' }), 'N');
  assert.equal(render('a or b', { a: '', b: 'y' }), 'Y');
  assert.equal(render('a or b', { a: '', b: '' }), 'N');
  assert.equal(render('(a or b) and c', { a: 'x', b: '', c: 1 }), 'Y');
  assert.equal(render('not (a == "x")', { a: 'y' }), 'Y');

  // 比较
  assert.equal(render('year == 2019', { year: 2019 }), 'Y');
  assert.equal(render('year != 2019', { year: 2023 }), 'Y');
  assert.equal(render('year >= 2019', { year: 2019 }), 'Y');
  assert.equal(render('year < 2019', { year: 2019 }), 'N');
  assert.equal(render('1 < 2 and 3 >= 3', {}), 'Y');
  assert.equal(render('season == "01"', { season: '01' }), 'Y');
  assert.equal(render('title == "三体"', { title: '三体' }), 'Y');

  // in / not in：字符串与列表
  assert.equal(render('"三" in title', { title: '三体' }), 'Y');
  assert.equal(render('"x" not in title', { title: '三体' }), 'Y');
  assert.equal(render('"b" in items', { items: ['a', 'b'] }), 'Y');
  assert.equal(render('"c" not in items', { items: ['a', 'b'] }), 'Y');

  // + 拼接：字符串/数字 + 数字
  let out = renderTemplate('{{ title + " - " + year }}/{{ title + " - " + year }}{{ fileExt }}', { title: 'T', year: 2020, fileExt: '.mkv' });
  assert.equal(out.segments[0], 'T - 2020');
  out = renderTemplate('{{ 2 + 3 }}/{{ 2 + 3 }}{{ fileExt }}', { fileExt: '.mkv' });
  assert.equal(out.segments[0], '5');
  out = renderTemplate('{{ "a" + "b" }}/{{ "a" + "b" }}{{ fileExt }}', { fileExt: '.mkv' });
  assert.equal(out.segments[0], 'ab');
});

// ---------------------------------------------------------------------------
// 空白裁剪 / 注释
// ---------------------------------------------------------------------------

test('空白裁剪 `-` 与注释 `{# #}`：不产生多余空格或输出', () => {
  // 输出标签两侧裁剪
  let out = renderTemplate('A  {{- title -}}  B/{{ title }}{{ fileExt }}', { title: 'X', fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['AXB', 'X.mkv']);
  assert.deepEqual(out.warnings, []);

  // 不裁剪时保留模板字面空格（按设计「合并空白」：连续空格合并为一个，不删除）
  out = renderTemplate('A  {{ title }}  B/{{ title }}{{ fileExt }}', { title: 'X', fileExt: '.mkv' });
  assert.equal(out.segments[0], 'A X B');
  assert.notEqual(out.segments[0], 'AXB');

  // 块标签两侧裁剪
  out = renderTemplate('A  {%- if year -%}  Y  {%- endif -%}  B/{{ fileExt }}', { year: 2020, fileExt: '.mkv' });
  assert.equal(out.segments[0], 'AYB');
  assert.deepEqual(out.warnings, []);

  // 注释被完全丢弃（含多行注释）
  out = renderTemplate('A{# 注释 #}B{# 多行\n注释 #}C/{{ fileExt }}', { fileExt: '.mkv' });
  assert.equal(out.segments[0], 'ABC');
});

// ---------------------------------------------------------------------------
// 渲染路径安全
// ---------------------------------------------------------------------------

test('变量值清理：/ \\ : * ? " < > | 与控制字符被替换为空格，不产生非法路径段', () => {
  const dirty = 'a/b\\c:d*e?f"g<h>i|j\tk\nl';
  const out = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', { title: dirty, fileExt: '.mkv' });
  assert.equal(out.segments.length, 2);
  assertSafeSegments(out.segments);
  assert.equal(out.segments[0], 'a b c d e f g h i j k l');
  assert.equal(out.segments[1], 'a b c d e f g h i j k l.mkv');
  assert.deepEqual(out.warnings, []);
});

test('变量里的 `/` 不会切目录：只有模板字面量 `/` 才分段', () => {
  // 变量内斜杠被替换为空格，仍是同一段
  let out = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', { title: 'A/B/C', fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['A B C', 'A B C.mkv']);

  // 模板字面量 `/` 切出目录：默认电影模板 2 段、默认剧集模板 3 段
  assert.equal(renderTemplate(DEFAULT_MOVIE_TEMPLATE, movieCtx()).segments.length, 2);
  assert.equal(renderTemplate(DEFAULT_TV_TEMPLATE, tvCtx()).segments.length, 3);

  // 自定义多级目录：字面量 / 决定层级
  out = renderTemplate('{{ title }}/{{ title }} ({{ year }})/Season {{ season }}/{{ title }} - {{ season_episode }}{{ fileExt }}', tvCtx());
  assert.deepEqual(out.segments, ['三体', '三体 (2023)', 'Season 01', '三体 - S01E03.mkv']);
  assert.deepEqual(out.dirSegments, ['三体', '三体 (2023)', 'Season 01']);
});

test('越级与绝对路径防护：变量无法产生 `..`/`.` 段或绝对路径', () => {
  // 变量为 `..`：目录段被丢弃并给出 unsafe-segment 警告
  let out = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', { title: '..', fileExt: '.mkv' });
  assert.equal(hasCode(out.warnings, 'unsafe-segment'), true);
  assertSafeSegments(out.segments);
  assert.equal(out.segments.some((s) => s === '..'), false);

  // 变量为 `../..`：斜杠被清理为空格，不会形成 `..`/`.` 段或越级路径
  out = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', { title: '../..', fileExt: '.mkv' });
  assertSafeSegments(out.segments);
  assert.equal(out.segments.some((s) => s === '..' || s === '.'), false);
  for (const seg of out.segments) {
    assert.equal(seg.split(/[\\/]/).some((p) => p === '..' || p === '.'), false, `不应出现 .. 路径段: ${seg}`);
  }

  // 变量为绝对路径：不产生以 / 开头的段
  out = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', { title: '/etc/passwd', fileExt: '.mkv' });
  assertSafeSegments(out.segments);
  assert.equal(out.segments[0], 'etc passwd');

  // 模板字面量 `..` 段：被丢弃，其余段保留
  out = renderTemplate('{{ title }}/../{{ title }}{{ fileExt }}', { title: '流浪地球', fileExt: '.mkv' });
  assert.equal(hasCode(out.warnings, 'unsafe-segment'), true);
  assert.deepEqual(out.segments, ['流浪地球', '流浪地球.mkv']);

  // 字面量 `/./` 同样被丢弃
  out = renderTemplate('{{ title }}/./{{ title }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  assert.equal(hasCode(out.warnings, 'unsafe-segment'), true);
  assert.deepEqual(out.segments, ['A', 'A.mkv']);
});

test('空段、纯空白段与尾部点处理', () => {
  // 空段被去掉（连续 / 或开头 /）
  let out = renderTemplate('{{ title }}//{{ title }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['A', 'A.mkv']);
  assert.deepEqual(out.warnings, []);

  // 空白变量产生的空段被去掉
  out = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', { title: '   ', fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['.mkv']);
  assert.equal(hasCode(out.warnings, 'too-few-segments'), true);

  // 目录段尾部点被去掉
  out = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', { title: 'ABC.', fileExt: '.mkv' });
  assert.equal(out.segments[0], 'ABC');

  // 只有点/空白的段被整体丢弃；全空输出报 empty-output
  out = renderTemplate('{{ nope }}', {});
  assert.deepEqual(out.segments, []);
  assert.deepEqual(out.fileName, '');
  assert.equal(hasCode(out.warnings, 'empty-output'), true);
  assert.equal(hasCode(out.warnings, 'unknown-variable'), true);
});

test('输出至少两段（目录 + 文件），最后一段必须含扩展名，否则产生 warning', () => {
  // 只有一段
  let out = renderTemplate('{{ title }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['A.mkv']);
  assert.equal(hasCode(out.warnings, 'too-few-segments'), true);

  // 两段但最后一段没有扩展名
  out = renderTemplate('{{ title }}/{{ title }}', { title: 'A', fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['A', 'A']);
  assert.equal(hasCode(out.warnings, 'missing-extension'), true);
  assert.equal(hasCode(out.warnings, 'too-few-segments'), false);

  // 上下文没有 fileExt 时，最后一段没有点号后缀同样 warning
  out = renderTemplate('{{ title }}/{{ title }}', { title: 'A' });
  assert.equal(hasCode(out.warnings, 'missing-extension'), true);

  // 正常的「目录 + 文件」+ 扩展名没有任何 warning
  out = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  assert.deepEqual(out.warnings, []);
});

test('超长路径段按 MAX_SEGMENT_LENGTH 截断，文件名保留扩展名', () => {
  const longTitle = '长'.repeat(MAX_SEGMENT_LENGTH + 40);
  const out = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', { title: longTitle, fileExt: '.mkv' });
  assert.equal(hasCode(out.warnings, 'segment-truncated'), true);
  for (const seg of out.segments) {
    assert.ok(Array.from(seg).length <= MAX_SEGMENT_LENGTH, `路径段超长: ${Array.from(seg).length}`);
  }
  assert.ok(out.fileName.endsWith('.mkv'));
});

// ---------------------------------------------------------------------------
// 未知变量
// ---------------------------------------------------------------------------

test('未知变量按空字符串处理并给出带行号/变量名的 warning', () => {
  // 单行
  let out = renderTemplate('{{ title }}/{{ nope }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['A', '.mkv']);
  const w = out.warnings.find((x) => x.code === 'unknown-variable');
  assert.ok(w, '应有 unknown-variable 警告');
  assert.equal(w.variable, 'nope');
  assert.equal(w.line, 1);

  // 多行：行号指向引用处
  out = renderTemplate('{{ title }}\n{{ nope }}/{{ title }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  const w2 = out.warnings.find((x) => x.code === 'unknown-variable');
  assert.ok(w2);
  assert.equal(w2.variable, 'nope');
  assert.equal(w2.line, 2);

  // 未定义变量在 if 中为假
  out = renderTemplate('{% if nope %}Y{% else %}N{% endif %}/{{ title }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  assert.equal(out.segments[0], 'N');
  assert.equal(hasCode(out.warnings, 'unknown-variable'), true);

  // 未定义变量上的过滤器仍先告警，default 返回默认值
  out = renderTemplate('{{ part | default("无") }}/{{ title }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  assert.equal(out.segments[0], '无');
  assert.equal(hasCode(out.warnings, 'unknown-variable'), true);

  // 属性不存在：空串 + 告警（不抛异常）
  out = renderTemplate('{{ item.title }}/{{ item.title }}{{ fileExt }}', { item: {}, fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['.mkv']);
  assert.equal(hasCode(out.warnings, 'unknown-variable'), true);
});

// ---------------------------------------------------------------------------
// 表达式与编译错误（带行号）
// ---------------------------------------------------------------------------

test('未闭合/未知标签/孤立结束标签等编译错误：返回 errors 且带正确行号', () => {
  // 未闭合输出标签（第 2 行）
  let c = compileTemplate('A\n{{ title\n');
  assert.ok(c.errors.length >= 1);
  assert.equal(c.errors[0].line, 2);
  assert.ok(hasMessage(c.errors, '未闭合'));

  // 未闭合 if：错误行指向 if 所在行
  c = compileTemplate('A\nB\n{% if year %}\n{{ title }}');
  assert.ok(c.errors.some((e) => e.line === 3 && String(e.message).includes('endif')));

  // 未闭合 for
  c = compileTemplate('{% for x in items %}a');
  assert.ok(c.errors.some((e) => String(e.message).includes('endfor')));

  // 未知标签（第 2 行）
  c = compileTemplate('A\n{% nope %}\n');
  assert.ok(c.errors.some((e) => e.line === 2 && String(e.message).includes('未知标签') && String(e.message).includes('nope')));

  // 孤立结束标签 / elif / else
  assert.ok(compileTemplate('{% endif %}').errors.some((e) => String(e.message).includes('endif')));
  assert.ok(compileTemplate('{% endfor %}').errors.some((e) => String(e.message).includes('endfor')));
  assert.ok(compileTemplate('{% elif a %}').errors.some((e) => String(e.message).includes('elif')));
  assert.ok(compileTemplate('{% else %}').errors.some((e) => String(e.message).includes('else')));

  // 未闭合注释
  c = compileTemplate('{# 没关');
  assert.ok(c.errors.some((e) => String(e.message).includes('注释')));

  // 标签结构错误：if 缺条件 / for 语法错误 / set 语法错误 / 未闭合字符串
  assert.ok(compileTemplate('{% if %}x{% endif %}').errors.length >= 1);
  assert.ok(compileTemplate('{% for x items %}a{% endfor %}').errors.length >= 1);
  assert.ok(compileTemplate('{% set = 1 %}').errors.length >= 1);
  assert.ok(compileTemplate('{{ "abc }}').errors.length >= 1);

  // 表达式语法错误（第 2 行）
  c = compileTemplate('A\n{% if year == %}{% endif %}');
  assert.ok(c.errors.some((e) => e.line === 2 && String(e.message).includes('表达式')));

  // 非字符串模板
  c = compileTemplate(null);
  assert.ok(c.errors.length >= 1);
  assert.deepEqual(Array.from(c.variables), []);
});

test('安全性：禁止函数调用、方法调用、原型/保留属性访问与不支持的运算符', () => {
  const err = (tpl) => compileTemplate(tpl).errors.map((e) => e.message).join('\n');

  assert.ok(err('{{ title() }}').includes('函数调用'), '函数调用应被拒绝');
  assert.ok(err('{{ title.upper() }}').includes('方法调用'), '方法调用应被拒绝');
  assert.ok(err('{{ __proto__ }}').includes('__proto__'), '原型名应被拒绝');
  assert.ok(err('{{ constructor }}').includes('constructor'));
  assert.ok(err('{{ prototype }}').includes('prototype'));
  assert.ok(err('{{ title.__proto__ }}').includes('__proto__'), '原型属性访问应被拒绝');
  assert.ok(err('{{ title.constructor }}').includes('constructor'));
  assert.ok(err('{{ title.__defineGetter__ }}').includes('禁止访问属性'));
  for (const banned of ['toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString']) {
    assert.ok(err(`{{ title.${banned} }}`).includes(`禁止访问属性 "${banned}"`), `属性 ${banned} 应被拒绝`);
    assert.ok(err(`{{ obj["${banned}"] }}`).includes('禁止访问属性'), `索引 ${banned} 应被拒绝`);
  }
  // 下划线开头的内部字段同样禁止（变量与属性）
  assert.ok(err('{{ _secret }}').includes('禁止使用保留名'));
  assert.ok(err('{{ title._private }}').includes('禁止访问属性'));
  assert.ok(compileTemplate('{% for _x in xs %}a{% endfor %}').errors.some((e) => String(e.message).includes('保留名')));
  assert.ok(compileTemplate('{% set _y = 1 %}').errors.some((e) => String(e.message).includes('保留名')));
  assert.ok(err('{{ 1 ** 2 }}').includes('运算符'), '不支持的运算符应报错');
  assert.ok(err('{{ 1 // 2 }}').includes('运算符'));
  assert.ok(err('{{ title + }}').includes('表达式'), '不完整表达式应报错');
  assert.ok(err('{{ title. }}').includes('属性') || err('{{ title. }}').includes('语法'), '非法属性访问应报错');

  // 未知过滤器
  const badFilter = compileTemplate('{{ title | nope }}').errors;
  assert.ok(badFilter.some((e) => String(e.message).includes('未知过滤器') && String(e.message).includes('nope')));

  // 合法属性访问可用（白名单对象）
  const out = renderTemplate('{{ item.title }}/{{ item.title }}{{ fileExt }}', { item: { title: 'T' }, fileExt: '.mkv' });
  assert.deepEqual(out.segments, ['T', 'T.mkv']);
  assert.deepEqual(out.warnings, []);
});

test('编译失败的模板在 renderTemplate 中不抛异常：返回空结果 + compile-error warning', () => {
  const out = renderTemplate('{{ title() }}/{{ title }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  assert.deepEqual(out.segments, []);
  assert.equal(out.fileName, '');
  assert.equal(hasCode(out.warnings, 'compile-error'), true);

  // 未闭合的模板文本
  const out2 = renderTemplate('{{ title }/{{ title }}{{ fileExt }}', { title: 'A', fileExt: '.mkv' });
  assert.equal(hasCode(out2.warnings, 'compile-error'), true);
  assert.deepEqual(out2.segments, []);

  // 非字符串输入
  const out3 = renderTemplate(123, {});
  assert.equal(hasCode(out3.warnings, 'compile-error'), true);
});

// ---------------------------------------------------------------------------
// validateTemplate
// ---------------------------------------------------------------------------

test('validateTemplate：默认模板通过；自定义合法模板通过并返回 preview', () => {
  let res = validateTemplate(DEFAULT_MOVIE_TEMPLATE, 'movie');
  assert.equal(res.ok, true);
  assert.deepEqual(res.errors, []);
  assert.deepEqual(res.warnings, []);
  assert.equal(res.preview.fileName, '流浪地球 (2019) - 2160p.mkv');

  res = validateTemplate('{{ title }}/{{ title }}{{ fileExt }}', 'movie');
  assert.equal(res.ok, true);
  assert.deepEqual(res.preview.segments, ['流浪地球', '流浪地球.mkv']);

  res = validateTemplate(
    '{{ title }}{% if year %} ({{ year }}){% endif %}/Season {{ season }}/{{ title }} - {{ season_episode }}{{ fileExt }}',
    'tv',
  );
  assert.equal(res.ok, true);
  assert.deepEqual(res.preview.segments, ['三体 (2023)', 'Season 01', '三体 - S01E01.mkv']);
});

test('validateTemplate：缺少 {{fileExt}}、只有一段、字面量 .. 越级、样例缺标题时校验失败', () => {
  // 最后一段未包含 fileExt
  let res = validateTemplate('{{ title }}/{{ title }}', 'movie');
  assert.equal(res.ok, false);
  assert.ok(hasMessage(res.errors, 'fileExt'));
  assert.equal(res.preview.segments.length, 2);

  // 最后一段是固定文本而非 fileExt 也不行
  res = validateTemplate('{{ title }}/{{ title }} - trailer', 'movie');
  assert.equal(res.ok, false);
  assert.ok(hasMessage(res.errors, 'fileExt'));

  // 只有一段（缺目录）
  res = validateTemplate('{{ title }}{{ fileExt }}', 'movie');
  assert.equal(res.ok, false);
  assert.ok(hasMessage(res.errors, '两段'));
  assert.equal(res.preview.segments.length, 1);

  // 模板字面量 ../ 越级
  res = validateTemplate('{{ title }}/../{{ title }}{{ fileExt }}', 'movie');
  assert.equal(res.ok, false);
  assert.ok(hasMessage(res.errors, '不安全'));

  // 示例数据标题为空
  res = validateTemplate('{{ title }}/{{ title }}{{ fileExt }}', 'movie', { title: '' });
  assert.equal(res.ok, false);
  assert.ok(hasMessage(res.errors, '标题'));

  // 语法错误
  res = validateTemplate('{{ title() }}/{{ title }}{{ fileExt }}', 'movie');
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => String(e.message).includes('函数调用')));
  assert.deepEqual(res.preview.segments, []);
});

test('validateTemplate：样例数据里未知变量产生 warning，非法字符样例被清理后仍可校验', () => {
  // 模板引用 nope，样例里没有 → 空串 + warning，不视为错误
  let res = validateTemplate('{{ title }}/{{ nope }}{{ fileExt }}', 'movie', { title: 'A' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.errors, []);
  assert.ok(res.warnings.some((w) => w.code === 'unknown-variable' && w.variable === 'nope'));
  assert.equal(res.preview.segments[0], 'A');

  // 样例标题里带非法字符：渲染时被清理，最终校验通过且预览不含非法字符
  res = validateTemplate('{{ title }}/{{ title }}{{ fileExt }}', 'movie', { title: 'a/b:c?' });
  assert.equal(res.ok, true);
  assert.equal(res.preview.segments.length, 2);
  assertSafeSegments(res.preview.segments);
  assert.equal(res.preview.segments[0], 'a b c');

  // 样例标题为 `..`：越级段被丢弃并报不安全
  res = validateTemplate('{{ title }}/{{ title }}{{ fileExt }}', 'movie', { title: '..' });
  assert.equal(res.ok, false);
  assert.ok(hasMessage(res.errors, '不安全'));
});

test('validateTemplate：sampleData 覆盖默认样例，支持平铺 item 与 {movie, tv} 集合', () => {
  // 平铺 item 覆盖季/集/年份
  let res = validateTemplate(DEFAULT_TV_TEMPLATE, 'tv', { title: 'X', year: 2020, season: 2, episode: 5, fileExt: '.mkv' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.preview.segments, ['X (2020)', 'Season 02', 'X - S02E05 - 第 05 集.mkv']);

  // 缺省字段用默认样例补齐（只覆盖 title/year）
  res = validateTemplate(DEFAULT_MOVIE_TEMPLATE, 'movie', { title: 'A', year: 2000 });
  assert.equal(res.ok, true);
  assert.deepEqual(res.preview.segments, ['A (2000)', 'A (2000) - 2160p.mkv']);

  // 集合形式：{movie, tv}
  res = validateTemplate(DEFAULT_MOVIE_TEMPLATE, 'movie', { movie: { title: 'A', year: 2000, fileExt: '.mp4' } });
  assert.equal(res.ok, true);
  assert.equal(res.preview.segments[0], 'A (2000)');
  assert.ok(res.preview.fileName.endsWith('.mp4'));

  res = validateTemplate(DEFAULT_TV_TEMPLATE, 'tv', {
    tv: { title: 'B', year: 2021, season: 2, episode: 5, fileExt: '.mkv' },
  });
  assert.equal(res.ok, true);
  assert.deepEqual(res.preview.segments, ['B (2021)', 'Season 02', 'B - S02E05 - 第 05 集.mkv']);

  // episode 字段是集标题（文本）时：不覆盖样例集数（样例默认 01），标题转入 episode_title
  res = validateTemplate(DEFAULT_TV_TEMPLATE, 'tv', { title: 'B', year: 2021, season: 1, episode: '科学边界', fileExt: '.mkv' });
  assert.equal(res.ok, true);
  assert.deepEqual(res.preview.segments, ['B (2021)', 'Season 01', 'B - S01E01 - 第 01 集.mkv']);

  // 该集标题确实进入上下文：自定义模板可用 episode_title 渲染出来
  res = validateTemplate(
    '{{ title }}/Season {{ season }}/{{ title }} - {{ season_episode }} - {{ episode_title | default("无") }}{{ fileExt }}',
    'tv',
    { title: 'B', year: 2021, season: 1, episode: '科学边界', fileExt: '.mkv' },
  );
  assert.equal(res.ok, true);
  assert.deepEqual(res.preview.segments, ['B', 'Season 01', 'B - S01E01 - 科学边界.mkv']);
});

test('validateTemplate：未知 mediaType 给出 warning 并按 movie 校验', () => {
  const res = validateTemplate(DEFAULT_MOVIE_TEMPLATE, 'foo', { title: 'A' });
  assert.equal(res.ok, true);
  assert.ok(res.warnings.some((w) => w.code === 'unknown-media-type'));
  assert.equal(res.preview.segments[0], 'A (2019)');
});

// ---------------------------------------------------------------------------
// AST 输入 / 纯函数 / 确定性
// ---------------------------------------------------------------------------

test('renderTemplate 接受 compileTemplate 返回的 AST，结果与传文本一致', () => {
  const compiled = compileTemplate(DEFAULT_MOVIE_TEMPLATE);
  assert.deepEqual(compiled.errors, []);
  const fromText = renderTemplate(DEFAULT_MOVIE_TEMPLATE, movieCtx());
  const fromAst = renderTemplate(compiled.ast, movieCtx());
  assert.deepEqual(fromAst, fromText);

  const tvCompiled = compileTemplate(DEFAULT_TV_TEMPLATE);
  const tvOut = renderTemplate(tvCompiled.ast, tvCtx());
  assert.deepEqual(tvOut.segments, ['三体 (2023)', 'Season 01', '三体 - S01E03 - 第 03 集.mkv']);
  assert.deepEqual(tvOut.warnings, []);
});

test('渲染是纯函数：不修改传入的上下文，重复渲染结果稳定', () => {
  const ctx = buildTemplateContext({ title: '三体', year: 2023, season: 2, episode: 5, part: 'Part1', fileExt: '.mkv', mediaType: 'tv' });
  const snapshot = JSON.parse(JSON.stringify(ctx));
  const first = renderTemplate(DEFAULT_TV_TEMPLATE, ctx);
  const second = renderTemplate(DEFAULT_TV_TEMPLATE, ctx);
  assert.deepEqual(first, second);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx)), snapshot);
  assert.equal(first.warnings.length, 0);

  // 同一个已编译 AST 可被多次渲染
  const compiled = compileTemplate(DEFAULT_MOVIE_TEMPLATE);
  const a = renderTemplate(compiled.ast, movieCtx());
  const b = renderTemplate(compiled.ast, movieCtx({ title: '另一部' }));
  assert.equal(a.segments[0], '流浪地球 (2019)');
  assert.equal(b.segments[0], '另一部 (2019)');
});

test('上下文为空/缺字段时不抛异常，按未知变量处理', () => {
  const out = renderTemplate(DEFAULT_MOVIE_TEMPLATE, {});
  assert.deepEqual(out.segments, []);
  assert.equal(hasCode(out.warnings, 'unknown-variable'), true);

  // 上下文为 null 也安全
  const out2 = renderTemplate('{{ title }}/{{ title }}{{ fileExt }}', null);
  assert.deepEqual(out2.segments, []);
  assert.equal(hasCode(out2.warnings, 'unknown-variable'), true);
  assert.equal(hasCode(out2.warnings, 'empty-output'), true);
});
