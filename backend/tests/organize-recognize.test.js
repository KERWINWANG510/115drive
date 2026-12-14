'use strict';

/**
 * 影视整理识别测试（recognize.js）。
 * 覆盖：中英文电影、年份/多版本、剧集 S01E01 / 第01集 / EP01 / 动漫 - 01 / 季目录、
 * S01E01-E02 合集、版本/Part/edition/variant、父目录补全、通用目录过滤、无标题/非视频/空输入、
 * reasons 与置信度规则、纯函数不修改入参。
 * 每个用例独立调用 recognize，不依赖其它用例的执行结果。
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { recognize } = require('../lib/organize/recognize');

const rec = (name, relDirParts = []) => recognize({ name, relDirParts });
const reasonText = (r) => r.reasons.join('\n');
const hasReason = (r, part) => r.reasons.some((s) => String(s).includes(part));

/** 返回结果的字段集合（防止接口漂移）。 */
const EXPECTED_KEYS = [
  'mediaType',
  'title',
  'originalTitle',
  'year',
  'season',
  'episode',
  'episodeStart',
  'episodeEnd',
  'episodeTitle',
  'part',
  'edition',
  'variant',
  'videoFormat',
  'resourceType',
  'effect',
  'videoCodec',
  'audioCodec',
  'releaseGroup',
  'ext',
  'confidence',
  'reasons',
];

// ---------------------------------------------------------------------------
// 接口与返回结构
// ---------------------------------------------------------------------------

test('模块导出 recognize 函数，返回结构/字段类型/置信度枚举稳定', () => {
  assert.equal(typeof recognize, 'function');

  const r = rec('流浪地球.2019.2160p.WEB-DL.H265.AAC.mkv', ['电影']);
  assert.deepEqual(Object.keys(r).sort(), [...EXPECTED_KEYS].sort());
  for (const key of EXPECTED_KEYS) assert.notEqual(r[key], undefined, `字段 ${key} 不应为 undefined`);
  assert.ok(['high', 'medium', 'low'].includes(r.confidence));
  assert.ok(Array.isArray(r.reasons) && r.reasons.length > 0);
  for (const s of r.reasons) assert.equal(typeof s, 'string');
  assert.equal(r.episodeTitle, '');
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, '流浪地球');
  assert.equal(r.year, 2019);
  assert.equal(r.confidence, 'high');
});

test('纯函数：不修改入参，重复调用结果一致；relDirParts 省略时按根目录处理', () => {
  const input = { name: '三体.S01E01.1080p.WEB-DL.H264.AAC.mkv', relDirParts: ['电视剧', '国产剧', '三体 (2023)'] };
  const snapshot = JSON.parse(JSON.stringify(input));
  const a = recognize(input);
  const b = recognize(input);
  assert.deepEqual(a, b);
  assert.deepEqual(input, snapshot);

  const root = recognize({ name: 'The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv' });
  assert.equal(root.mediaType, 'movie');
  assert.equal(root.title, 'The Matrix');
  const undefinedDirs = recognize({ name: 'The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv', relDirParts: undefined });
  assert.deepEqual(undefinedDirs, root);
});

// ---------------------------------------------------------------------------
// 电影：中文 / 英文 / 年份 / 常见技术标记 / 发布组
// ---------------------------------------------------------------------------

test('中文电影：年份、分辨率、来源、编码、扩展名与 high 置信度', () => {
  const r = rec('流浪地球.2019.2160p.WEB-DL.H265.AAC.mkv', ['电影']);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, '流浪地球');
  assert.equal(r.year, 2019);
  assert.equal(r.videoFormat, '2160p');
  assert.equal(r.resourceType, 'WEB-DL');
  assert.equal(r.videoCodec, 'H265');
  assert.equal(r.audioCodec, 'AAC');
  assert.equal(r.releaseGroup, '');
  assert.equal(r.ext, '.mkv');
  assert.equal(r.season, null);
  assert.equal(r.episode, null);
  assert.equal(r.episodeEnd, null);
  assert.equal(r.part, '');
  assert.equal(r.edition, '');
  assert.equal(r.variant, '');
  assert.equal(r.confidence, 'high');
  assert.ok(hasReason(r, '未识别到季集信息，判定为电影'));
  assert.ok(hasReason(r, '标题来自文件名'));
  assert.ok(hasReason(r, '年份取自文件名 2019'));
  assert.ok(hasReason(r, '置信度：高（标题来自文件名且年份已知）'));
});

test('英文电影：点分隔标题、年份、BluRay/x264 与 -GROUP 发布组', () => {
  const r = rec('The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv', []);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, 'The Matrix');
  assert.equal(r.year, 1999);
  assert.equal(r.videoFormat, '1080p');
  assert.equal(r.resourceType, 'BluRay');
  assert.equal(r.videoCodec, 'H264');
  assert.equal(r.releaseGroup, 'GROUP');
  assert.equal(r.ext, '.mkv');
  assert.equal(r.confidence, 'high');
  assert.ok(hasReason(r, '识别到发布组：GROUP'));

  // 英文电影 + 父目录类型提示
  const withDir = rec('The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv', ['电影']);
  assert.equal(withDir.mediaType, 'movie');
  assert.equal(withDir.title, 'The Matrix');
  assert.equal(withDir.year, 1999);
  assert.equal(withDir.releaseGroup, 'GROUP');
  assert.equal(withDir.confidence, 'high');
});

test('英文电影：无年份 medium、只有年份 high、点号/撇号标题保真', () => {
  // 无年份：标题来自文件名 → medium
  let r = rec('The.Matrix.mkv', ['电影']);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, 'The Matrix');
  assert.equal(r.year, null);
  assert.equal(r.confidence, 'medium');
  assert.ok(hasReason(r, '置信度：中（缺少年份）'));

  // 仅年份：标题 + 年份 → high
  r = rec('The.Matrix.1999.mkv', []);
  assert.equal(r.title, 'The Matrix');
  assert.equal(r.year, 1999);
  assert.equal(r.confidence, 'high');

  // 撇号与连字符标题
  r = rec("Schindler's.List.1993.1080p.mkv", ['电影']);
  assert.equal(r.title, "Schindler's List");
  assert.equal(r.year, 1993);
  assert.equal(r.confidence, 'high');

  r = rec('SPIDER-MAN.2002.1080p.mkv', ['电影']);
  assert.equal(r.title, 'Spider-Man');
  assert.equal(r.year, 2002);
  assert.equal(r.releaseGroup, '');
  assert.equal(r.confidence, 'high');
});

test('年份型片名：1917 / 2001 / Blade Runner 2049 不被误当成年份或集数', () => {
  // 片名本身是年份数字，后面才是上映年份
  let r = rec('1917.2019.1080p.mkv', ['电影']);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, '1917');
  assert.equal(r.year, 2019);
  assert.equal(r.confidence, 'high');

  r = rec('2001.A.Space.Odyssey.1968.1080p.mkv', ['电影']);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, '2001 A Space Odyssey');
  assert.equal(r.year, 1968);
  assert.equal(r.confidence, 'high');

  r = rec('Blade.Runner.2049.2017.2160p.mkv', ['电影', '科幻片']);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, 'Blade Runner 2049');
  assert.equal(r.year, 2017);
  assert.equal(r.videoFormat, '2160p');
  assert.equal(r.confidence, 'high');
});

test('多版本：导演剪辑版 / 加长版 / 未删减版 / Extended / Director\'s Cut 进入 edition，不污染标题', () => {
  let r = rec('流浪地球.2019.导演剪辑版.1080p.mkv', ['电影']);
  assert.equal(r.title, '流浪地球');
  assert.equal(r.year, 2019);
  assert.equal(r.edition, '导演剪辑版');
  assert.equal(r.confidence, 'high');

  r = rec('流浪地球.2019.未删减版.1080p.mkv', ['电影']);
  assert.equal(r.title, '流浪地球');
  assert.equal(r.edition, '未删减版');
  assert.equal(r.year, 2019);

  r = rec("The.Matrix.1999.Director's.Cut.1080p.mkv", ['电影']);
  assert.equal(r.title, 'The Matrix');
  assert.equal(r.year, 1999);
  assert.equal(r.edition, "Director's Cut");
  assert.equal(r.confidence, 'high');

  r = rec('The.Matrix.1999.Extended.1080p.mkv', ['电影']);
  assert.equal(r.title, 'The Matrix');
  assert.equal(r.edition, 'Extended');
  assert.equal(r.confidence, 'high');
});

test('Part 与 variant：第2部/Part1/加长版 与 国语版/v2 分别归位', () => {
  // 中文「第2部」→ Part2
  let r = rec('流浪地球.2019.第2部.1080p.mkv', ['电影']);
  assert.equal(r.title, '流浪地球');
  assert.equal(r.part, 'Part2');
  assert.equal(r.year, 2019);

  // Part1 与 edition 共存
  r = rec('流浪地球.2019.加长版.Part1.1080p.mkv', ['电影']);
  assert.equal(r.title, '流浪地球');
  assert.equal(r.part, 'Part1');
  assert.equal(r.edition, '加长版');
  assert.equal(r.year, 2019);
  assert.equal(r.confidence, 'high');

  // 国语版 → variant
  r = rec('流浪地球.2019.国语版.1080p.mkv', ['电影']);
  assert.equal(r.title, '流浪地球');
  assert.equal(r.variant, '国语版');
  assert.equal(r.part, '');
  assert.equal(r.edition, '');
  assert.equal(r.year, 2019);
  assert.equal(r.confidence, 'high');

  // v2 → variant
  r = rec('流浪地球.2019.v2.1080p.mkv', ['电影']);
  assert.equal(r.title, '流浪地球');
  assert.equal(r.variant, 'v2');
  assert.equal(r.year, 2019);
  assert.equal(r.confidence, 'high');
});

// ---------------------------------------------------------------------------
// 剧集：S01E01 / 第01集 / EP01 / 季目录 / 动漫 - 01
// ---------------------------------------------------------------------------

test('剧集 S01E01：年份来自父目录、季集来自文件名 → high', () => {
  const r = rec('三体.S01E01.1080p.WEB-DL.H264.AAC.mkv', ['电视剧', '国产剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.episodeStart, 1);
  assert.equal(r.episodeEnd, null);
  assert.equal(r.episodeTitle, '');
  assert.equal(r.videoFormat, '1080p');
  assert.equal(r.resourceType, 'WEB-DL');
  assert.equal(r.videoCodec, 'H264');
  assert.equal(r.audioCodec, 'AAC');
  assert.equal(r.confidence, 'high');
  assert.ok(hasReason(r, '标题来自文件名'));
  // 剧集 high 的文案与电影（标题+年份）不同：要求标题来自文件名且集数/季/年份齐全
  assert.ok(hasReason(r, '置信度：高（标题来自文件名，集数/季/年份齐全）'));
});

test('剧集 S01E01：缺年份 → medium；父目录标题+年份但文件无季集之外的集信息 → high', () => {
  // 年份缺失
  let r = rec('三体.S01E01.1080p.WEB-DL.H264.mkv', ['电视剧']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, null);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'medium');
  assert.ok(hasReason(r, '置信度：中（缺少年份）'));

  // 标题/年份来自父目录、季集来自文件名
  r = rec('三体.S01E01.mkv', ['电视剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'high');
});

test('剧集 S01E01：variant v2 保留；S01E01 文件名即可确定剧集类型', () => {
  let r = rec('三体.S01E01.v2.1080p.mkv', ['电视剧']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.variant, 'v2');
  assert.equal(r.year, null);
  assert.equal(r.confidence, 'medium');

  // 没有目录提示，仅凭 S01E01 也能判定 tv
  r = rec('三体.S01E01.1080p.mkv', []);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.year, null);
  assert.equal(r.confidence, 'medium');
  assert.ok(hasReason(r, '缺少年份'));
});

test('EP01 / 第01集 / E01：无季信息 → season null 且 low；带「第X季」→ high', () => {
  // EP01（无季）
  for (const dirs of [['电视剧'], ['电视剧', '国产剧'], ['电视剧', '国产剧', '三体 (2023)']]) {
    const r = rec('三体.2023.EP01.1080p.mkv', dirs);
    assert.equal(r.mediaType, 'tv');
    assert.equal(r.title, '三体');
    assert.equal(r.year, 2023);
    assert.equal(r.season, null);
    assert.equal(r.episode, '01');
    assert.equal(r.episodeStart, 1);
    assert.equal(r.episodeEnd, null);
    assert.equal(r.confidence, 'low');
    assert.equal(r.season, null, `EP01 无季信息，不应臆造季 (${dirs.join('/')})`);
    assert.ok(hasReason(r, '缺少年份之外的') || hasReason(r, '季'), 'reasons 应说明季信息不确定');
    assert.ok(hasReason(r, '置信度：低（存在不确定因素，需人工确认）'));
  }

  // 第01集
  let r = rec('三体.2023.第01集.mkv', ['电视剧']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, null);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'low');

  r = rec('三体.2023.第01集.mkv', ['电视剧', '国产剧', '三体 (2023)']);
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'low');

  // E01 + 父目录年份
  r = rec('三体 E01.mkv', ['电视剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, null);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'low');

  // 第01集 + 父目录年份
  r = rec('三体 第01集.mkv', ['电视剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, null);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'low');

  // 「第1季 第01集」：季集都有 → high
  r = rec('三体 第1季 第01集.mkv', ['电视剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.episodeStart, 1);
  assert.equal(r.confidence, 'high');
});

test('季目录 Season 01：补全季号；与「动漫 - 01」风格组合', () => {
  // 动漫 [01]，无季目录 → low（季未知）
  let r = rec('某番 [01].mkv', ['动漫', '某番']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '某番');
  assert.equal(r.year, null);
  assert.equal(r.season, null);
  assert.equal(r.episode, '01');
  assert.equal(r.episodeStart, 1);
  assert.equal(r.confidence, 'low');

  // 有 Season 01 目录 → season 1，medium（无年份）
  r = rec('某番 [01].mkv', ['动漫', '某番', 'Season 01']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '某番');
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.year, null);
  assert.equal(r.confidence, 'medium');

  // 动漫 - 01 风格 + Season 目录
  r = rec('某番 - 01 [1080p].mkv', ['动漫', '某番', 'Season 01']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '某番');
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.videoFormat, '1080p');
  assert.equal(r.year, null);
  assert.equal(r.confidence, 'medium');

  // 无 Season 目录 → 季未知 low
  r = rec('某番 - 01 [1080p].mkv', ['动漫', '某番']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '某番');
  assert.equal(r.season, null);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'low');
});

test('字幕组前缀 + 动漫 - 01 + 父目录标题/年份/季 → 高置信度', () => {
  const r = rec('[Sakurato] 三体 - 01 [1080p].mkv', ['动漫', '三体 (2023)', 'Season 01']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.episodeStart, 1);
  assert.equal(r.releaseGroup, 'Sakurato');
  assert.equal(r.videoFormat, '1080p');
  assert.equal(r.ext, '.mkv');
  assert.equal(r.confidence, 'high');
  assert.ok(hasReason(r, '识别到发布组：Sakurato'));
});

test('动漫 - 01：父目录标题、Season 目录、年份 与 low/medium 规则', () => {
  // 标题来自父目录（文件名只有序号），有 Season 目录 → medium；无 Season → low
  let r = rec('进击的巨人 - 01.mkv', ['动漫', '进击的巨人', 'Season 01']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '进击的巨人');
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.year, null);
  assert.equal(r.confidence, 'medium');

  r = rec('进击的巨人 - 01.mkv', ['动漫', '进击的巨人']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '进击的巨人');
  assert.equal(r.season, null);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'low');

  // Season 02 目录 → season 2
  r = rec('三体 - 01.mkv', ['动漫', '三体', 'Season 02']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.season, 2);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'medium');

  // 年份来自父目录「三体 (2023)」+ Season 01 → high
  r = rec('三体 - 01.mkv', ['动漫', '三体 (2023)', 'Season 01']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'high');
});

// ---------------------------------------------------------------------------
// 多集合集 S01E01-E02（低置信）
// ---------------------------------------------------------------------------

test('S01E01-E02 合集：episode 范围、episodeStart/End、low 置信度', () => {
  // 父目录有年份
  let r = rec('三体.S01E01-E02.1080p.mkv', ['电视剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01-02');
  assert.equal(r.episodeStart, 1);
  assert.equal(r.episodeEnd, 2);
  assert.equal(r.confidence, 'low');
  assert.ok(hasReason(r, '多集'), 'reasons 应说明多集合集');
  assert.ok(hasReason(r, '01-02') || hasReason(r, '2 集') || hasReason(r, '两集') || hasReason(r, '合集'));
  // 发布组不应把 -E02 误识别为组名
  assert.equal(r.releaseGroup, '');

  // 年份在文件名
  r = rec('三体.2023.S01E01-E02.mkv', ['电视剧']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.episode, '01-02');
  assert.equal(r.episodeStart, 1);
  assert.equal(r.episodeEnd, 2);
  assert.equal(r.confidence, 'low');
  assert.equal(r.releaseGroup, '');
  assert.ok(hasReason(r, '置信度：低（存在不确定因素，需人工确认）'));

  // 动漫 - 01-02 风格
  r = rec('某番 - 01-02.mkv', ['动漫', '某番', 'Season 01']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '某番');
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01-02');
  assert.equal(r.episodeStart, 1);
  assert.equal(r.episodeEnd, 2);
  assert.equal(r.confidence, 'low');
});

// ---------------------------------------------------------------------------
// 父目录补全 / 通用目录 / 无标题
// ---------------------------------------------------------------------------

test('父目录补标题/年份/季：文件名只有季集或画质时仍可识别', () => {
  // 只有 S01E01：标题/年份/季来自父目录（Season 目录）
  let r = rec('S01E01.mkv', ['电视剧', '国产剧', '三体 (2023)', 'Season 01']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'medium');
  assert.ok(hasReason(r, '标题来自父目录'));

  // 只有画质：标题/年份来自父目录 → movie medium
  r = rec('1080p.mkv', ['电影', '流浪地球 (2019)']);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, '流浪地球');
  assert.equal(r.year, 2019);
  assert.equal(r.videoFormat, '1080p');
  assert.equal(r.confidence, 'medium');

  // 文件名以年份开头（无标题）：标题回退到父目录
  r = rec('2023.S01E01.1080p.mkv', ['电视剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'medium');

  // 文件名以年份开头且父目录无标题：年份数字保留为标题，不猜测年份
  r = rec('2023.S01E01.1080p.mkv', ['电视剧']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '2023');
  assert.equal(r.year, null);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'medium');

  // 2023.第01集 + 「三体 (2023)」父目录
  r = rec('2023.第01集.mkv', ['电视剧', '国产剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, null);
  assert.equal(r.episode, '01');
  assert.equal(r.confidence, 'low');
});

test('通用目录（待整理/下载/电影/电视剧等）不作为标题，也不作为发布组', () => {
  // 只有季集、父目录全是通用目录 → 无标题，无法判断媒体类型
  const r = rec('S01E01.mkv', ['待整理', '下载', '电影', '电视剧']);
  assert.equal(r.mediaType, 'unknown');
  assert.equal(r.title, '');
  assert.equal(r.confidence, 'low');
  assert.ok(hasReason(r, '缺少可用标题，无法判断媒体类型'));
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');

  // 通用目录中的「电视剧」只做类型提示，不进入标题
  const genericOnly = rec('S01E01.mkv', ['待整理', '下载', '电影', '电视剧', '国产剧']);
  assert.equal(genericOnly.title, '');
  assert.equal(genericOnly.mediaType, 'unknown');
  assert.equal(genericOnly.confidence, 'low');
});

test('文件名自身可作标题时，通用目录仅提供类型提示：X.mkv → movie medium', () => {
  const r = rec('X.mkv', ['待整理', '下载', '电影', '电视剧']);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, 'X');
  assert.equal(r.year, null);
  assert.equal(r.confidence, 'medium');
  assert.equal(r.ext, '.mkv');
  assert.equal(r.title.includes('待整理'), false);
  assert.equal(r.title.includes('下载'), false);
  assert.equal(r.title.includes('电影'), false);
  assert.equal(r.title.includes('电视剧'), false);
});

// ---------------------------------------------------------------------------
// 无标题 / 无季 / 非视频 / 空输入
// ---------------------------------------------------------------------------

test('无标题或无法判断媒体类型：返回 unknown + low，并说明原因', () => {
  // 只有文件名扩展名
  let r = rec('.mkv', ['电影']);
  assert.equal(r.mediaType, 'unknown');
  assert.equal(r.confidence, 'low');
  assert.ok(hasReason(r, '缺少可用信息') || hasReason(r, '无法判断'));

  // 空文件名
  r = rec('', []);
  assert.equal(r.mediaType, 'unknown');
  assert.equal(r.confidence, 'low');
  assert.ok(hasReason(r, '文件名为空'));

  // 非视频扩展名：即使能解析出标题/季集，也按 unknown/low 交给人工确认
  r = rec('三体.S01E01.ass', ['电视剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'unknown');
  assert.equal(r.confidence, 'low');
  assert.equal(r.ext, '.ass');
  assert.equal(r.title, '三体');
  assert.equal(r.episode, '01');
  assert.equal(r.season, 1);

  r = rec('README.txt', ['电影']);
  assert.equal(r.mediaType, 'unknown');
  assert.equal(r.confidence, 'low');
  assert.equal(r.ext, '.txt');

  r = rec('a.jpg', []);
  assert.equal(r.mediaType, 'unknown');
  assert.equal(r.confidence, 'low');
  assert.equal(r.ext, '.jpg');
});

test('无扩展名/无季信息：不报错、不臆造，按规则给出字段与置信度', () => {
  // 无扩展名：仍识别为电影
  let r = rec('流浪地球.2019.1080p', ['电影']);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, '流浪地球');
  assert.equal(r.year, 2019);
  assert.equal(r.ext, '');
  assert.equal(r.confidence, 'high');

  // 无季信息（EP01）见上文 → season null、low；这里验证没有年份的 S01E01 是 medium 而非 low
  r = rec('三体.S01E01.1080p.mkv', ['电视剧']);
  assert.equal(r.year, null);
  assert.equal(r.season, 1);
  assert.equal(r.confidence, 'medium');
});

// ---------------------------------------------------------------------------
// 版本标记 / 样片 / 预告 / 花絮 / OVA
// ---------------------------------------------------------------------------

test('样片/预告/花絮/OVA 等版本标记：variant 归位并降为 low，不自动整理', () => {
  const cases = [
    ['三体.S01E01.预告片.mkv', ['电视剧'], 'trailer'],
    ['三体.S01E01.sample.mkv', ['电视剧'], 'sample'],
    ['三体.S01E01.花絮.mkv', ['电视剧'], 'extra'],
    ['三体.S01E01.OVA.mkv', ['电视剧'], 'ova'],
  ];
  for (const [name, dirs, expectedVariant] of cases) {
    const r = rec(name, dirs);
    assert.equal(r.variant, expectedVariant, `${name} 的 variant 应为 ${expectedVariant}`);
    assert.equal(r.confidence, 'low', `${name} 应降为 low`);
    assert.equal(r.mediaType, 'tv', `${name} 仍可识别媒体类型`);
    assert.equal(r.title, '三体');
    assert.equal(r.episode, '01');
    assert.ok(
      hasReason(r, '样片') || hasReason(r, '预告') || hasReason(r, '花絮') || hasReason(r, 'OVA') || hasReason(r, '不自动整理'),
      `${name} reasons 应说明版本标记/不自动整理`,
    );
  }
});

// ---------------------------------------------------------------------------
// 置信度与 reasons 规则汇总
// ---------------------------------------------------------------------------

test('置信度规则：high/medium/low 的 reasons 文案与触发条件清晰', () => {
  // high：标题来自文件名 + 年份已知
  const high = rec('流浪地球.2019.1080p.BluRay.x264-GROUP.mkv', ['电影']);
  assert.equal(high.confidence, 'high');
  assert.ok(hasReason(high, '置信度：高（标题来自文件名且年份已知）'));

  // medium：缺年份
  const medium = rec('三体.S01E01.1080p.mkv', ['电视剧']);
  assert.equal(medium.confidence, 'medium');
  assert.ok(hasReason(medium, '置信度：中（缺少年份）'));

  // low：存在不确定因素
  const low = rec('三体.2023.EP01.1080p.mkv', ['电视剧']);
  assert.equal(low.confidence, 'low');
  assert.ok(hasReason(low, '置信度：低（存在不确定因素，需人工确认）'));

  // unknown：缺少可用标题
  const unknown = rec('S01E01.mkv', ['待整理', '下载']);
  assert.equal(unknown.mediaType, 'unknown');
  assert.equal(unknown.confidence, 'low');
  assert.ok(hasReason(unknown, '缺少可用标题，无法判断媒体类型'));

  // 电影判定原因
  const movie = rec('流浪地球.2019.1080p.mkv', ['电影']);
  assert.ok(hasReason(movie, '未识别到季集信息，判定为电影'));

  // 年份来自父目录
  const dirYear = rec('三体.S01E01.1080p.mkv', ['电视剧', '三体 (2023)']);
  assert.ok(hasReason(dirYear, '年份取自父目录 2023') || hasReason(dirYear, '取自父目录'));
});

test('reasons 是字符串数组且不重复；发布组不会把常见技术/版本词误当组名', () => {
  const r = rec('流浪地球.2019.2160p.WEB-DL.DDP5.1.Atmos.H265-CHD.mkv', ['电影']);
  assert.equal(r.mediaType, 'movie');
  assert.equal(r.title, '流浪地球');
  assert.equal(r.year, 2019);
  assert.equal(r.releaseGroup, 'CHD');
  assert.equal(new Set(r.reasons).size, r.reasons.length);

  // 中文方括号组名
  const bracket = rec('[FRDS] 流浪地球.2019.1080p.WEB-DL.H264.AAC.mkv', ['电影']);
  assert.equal(bracket.releaseGroup, 'FRDS');
  assert.equal(bracket.title, '流浪地球');
  assert.equal(bracket.year, 2019);
  assert.equal(bracket.mediaType, 'movie');

  // 无组名时不应误报
  const noGroup = rec('流浪地球.2019.1080p.WEB-DL.H264.AAC.mkv', ['电影']);
  assert.equal(noGroup.releaseGroup, '');
});

test('中文「字幕组/发布组」方括号与 - 后缀混合：标题/年份不被组名污染', () => {
  const r = rec('三体.S01E01.1080p.WEB-DL.H264.AAC-CHD.mkv', ['电视剧', '三体 (2023)']);
  assert.equal(r.mediaType, 'tv');
  assert.equal(r.title, '三体');
  assert.equal(r.year, 2023);
  assert.equal(r.season, 1);
  assert.equal(r.episode, '01');
  assert.equal(r.releaseGroup, 'CHD');
  assert.equal(r.confidence, 'high');

  // 英文电影：-FRDS 后缀
  const en = rec('Mission.Impossible.Fallout.2018.1080p.BluRay.x265-FRDS.mkv', ['电影']);
  assert.equal(en.mediaType, 'movie');
  assert.equal(en.title, 'Mission Impossible Fallout');
  assert.equal(en.year, 2018);
  assert.equal(en.videoCodec, 'H265');
  assert.equal(en.releaseGroup, 'FRDS');
  assert.equal(en.confidence, 'high');
});
