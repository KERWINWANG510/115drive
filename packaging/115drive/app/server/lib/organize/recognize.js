'use strict';

/**
 * 影视整理 - 媒体识别（纯函数）。
 *
 * 对外接口（见 docs/design/media-organize.md 第 5 章 / media-organize-dev-plan.md 5.3）：
 *   recognize({ name, relDirParts }) -> {
 *     mediaType: 'movie' | 'tv' | 'unknown',
 *     title, year, season, episode, episodeStart, episodeEnd, episodeTitle,
 *     part, edition, variant, videoFormat, resourceType, effect,
 *     videoCodec, audioCodec, releaseGroup, ext,
 *     confidence: 'high' | 'medium' | 'low',
 *     reasons: string[],
 *   }
 *
 * 字段约定（与 planner 对齐）：
 *   - ext 带点、小写（'.mkv'）；无法识别扩展名时为 ''。
 *   - season 为数字或 null（缺失时由 planner 在 tv 场景补 1）。
 *   - episode 为两位补零字符串（'01'）或范围串（'01-02'）；episodeStart / episodeEnd 为数字或 null。
 *   - episodeEnd 仅在多集合集（S01E01-E02 / 第01-02集 / 多集）时给出，此时置信度必为 low（需人工确认）。
 *   - part：'Part1' / 'Vol.2' / '上部'；edition：'导演剪辑版' / "Director's Cut" 等；
 *     variant：'sample' / 'trailer' / 'extra' / 'ova' / 'special' / '国语版' / 'v2' 等。
 *   - 非视频扩展名（srt/nfo/jpg/zip/...）仍会解析字段，但 mediaType='unknown'、confidence='low'。
 *   - 文件名无可用标题时（如裸 'S01E01.mkv' 且父目录都是通用目录）mediaType='unknown'、confidence='low'；
 *     若父目录含标题则用父目录补标题。
 *
 * 识别策略：
 *   1. 文件名优先；父目录（从近到远）只用于补标题、年份、季，绝不把通用目录
 *      （待整理/下载/电影/电视剧/国产剧/动漫/Season 01/年份目录 等）当作标题。
 *   2. 标题 = 文件名在最早出现的「年份 / 季集 / 版本·质量·编码等噪声 token」之前的部分，再做清理
 *      与英文标题大小写规范化；标题缺失时回退到最近的可用父目录。
 *   3. 类型：有集数或季信息 -> tv；否则父目录提示剧集（电视剧/美剧/番剧…）且无电影目录提示 -> tv；
 *      其余 -> movie；无标题或非视频 -> unknown。
 *   4. 置信度：
 *      - low：unknown、无标题、非视频、样片/预告/花絮/OVA/特别篇、多集合集、tv 缺集数、tv 缺季信息；
 *      - high：movie 标题来自文件名且年份已知；tv 标题来自文件名且集数/季/年份均已知；
 *      - medium：其余可识别情况（缺年份、标题来自父目录、季信息取自父目录等）。
 */

const VIDEO_EXTS = new Set([
  'mkv', 'mp4', 'avi', 'mov', 'wmv', 'flv', 'rmvb', 'rm', 'ts', 'm2ts', 'mts', 'tp', 'trp',
  'mpg', 'mpeg', 'mpe', 'm4v', 'webm', 'vob', 'iso', '3gp', '3g2', 'f4v', 'divx', 'asf',
  'ogm', 'ogv', 'mxf', 'wtv', 'dat', 'm2v', 'm1v',
]);

const OTHER_EXTS = new Set([
  'srt', 'ass', 'ssa', 'sub', 'idx', 'sup', 'vtt', 'smi', 'sami', 'pgs', 'mks', 'lrc',
  'nfo', 'txt', 'md', 'log', 'ini', 'json', 'xml', 'html', 'htm', 'pdf', 'doc', 'docx',
  'xls', 'xlsx', 'ppt', 'pptx', 'epub', 'mobi', 'azw3', 'cue', 'sfv', 'md5', 'sha1',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'heic',
  'zip', 'rar', '7z', 'tar', 'gz', 'exe', 'msi', 'apk', 'torrent', 'url',
  'mp3', 'flac', 'aac', 'm4a', 'm4b', 'wav', 'ape', 'ogg', 'opus', 'wma', 'ac3', 'dts', 'thd', 'eac3', 'mka',
]);

const KNOWN_EXT_SET = new Set([...VIDEO_EXTS, ...OTHER_EXTS]);

// 标题清理时去掉的 Windows 非法字符
const ILLEGAL_TITLE_RE = /[\\/:*?"<>|]/g;

// 标题里应保留全大写的常见缩写（罗马数字由 normalizeTitleWord 单独处理）
const TITLE_KEEP_UPPER = new Set([
  'tv', 'dvd', 'web', 'hd', '4k', '8k', '3d', 'imax', 'hdr', 'usa', 'uk', 'us', 'ufc', 'wwe',
  'nba', 'nfl', 'mlb', 'nhl', 'fbi', 'cia', 'ncis', 'csi', 'ai', 'vr', 'ar', 'ii', 'iii', 'vi',
  'vii', 'viii', 'ix', 'dc', 'ac', 'ed', 'mv', 'pj', 'st', 'dr', 'mr', 'mrs', 'ms', 'jr', 'sr',
]);

// 注：冠词 'a' 不放入虚词表，保证 "2001 A Space Odyssey" 这类标题里的 A 保持大写。
const TITLE_MINOR_WORDS = new Set([
  'an', 'and', 'as', 'at', 'but', 'by', 'for', 'if', 'in', 'nor', 'of', 'on', 'or', 'the',
  'to', 'up', 'via', 'vs', 'with', 'from', 'into', 'over',
]);

// 通用/分类目录：不能当标题，也不用于回退标题
const GENERIC_DIR_SET = new Set([
  '待整理', '待分类', '待确认', '待处理', '未整理', '未分类', '未识别', '未命名', '下载', '下载目录',
  '下载文件', '下载完成', '已完成', '已整理', '整理', '整理后', '整理结果', '我的资源', '资源', '影视',
  '影视剧', '视频', '视频文件', '媒体库', '云下载', '网盘', '115', '115网盘', '电影', '电视剧', '剧集',
  '连续剧', '综艺', '动漫', '动画', '纪录片', '番剧', '国产剧', '美剧', '日剧', '韩剧', '港剧',
  '台剧', '英剧', '泰剧', '欧美剧', '日韩剧', '国产动漫', '国漫', '日漫', '日番', '欧美动漫', '新番',
  '番组', '华语电影', '欧美电影', '日韩电影', '动画电影', '院线电影', '电影合集', '剧集合集',
  '电视剧合集', '其他', '其它', '新建文件夹', '高清', '超清', '蓝光', '蓝光原盘', '原盘', '合集',
  'download', 'downloads', 'downloaded', 'complete', 'completed', 'incomplete', 'movie', 'movies',
  'film', 'films', 'tv', 'tvshow', 'tvshows', 'tv shows', 'series', 'anime',
  'video', 'videos', 'media', 'new folder', 'unknown', 'untitled', 'other', 'others',
]);

const TV_DIR_HINTS = new Set([
  '电视剧', '剧集', '连续剧', '国产剧', '美剧', '日剧', '韩剧', '港剧', '台剧', '英剧', '泰剧',
  '欧美剧', '日韩剧', '番剧', '国漫', '日漫', '国产动漫', '欧美动漫', '新番', '番组',
  'tv', 'tvshow', 'tvshows', 'tv shows', 'series', 'anime', 'drama',
]);

const MOVIE_DIR_HINTS = new Set([
  '电影', '华语电影', '欧美电影', '日韩电影', '动画电影', '院线电影', '电影合集',
  'movie', 'movies', 'film', 'films',
]);

const GENERIC_TITLES = new Set([
  '电影', '电视剧', '剧集', '连续剧', '视频', '正片', '高清', '超清', '蓝光', '原盘', '未命名',
  '未识别', '待整理', '待分类', '下载', '资源', '影视', '合集', 'sample', 'trailer', 'movie',
  'film', 'video', 'tv', 'unknown', 'untitled', 'new folder', '新建文件夹',
]);

// 噪声 token：标题在此处截断；releaseGroup 校验时也会用它排除 "[1080p]" 之类。
// 注意：`(?:^|[^A-Za-z0-9])` 前缀，token 以字母/数字开头；中文 token 也走此前缀（中文属于 [^A-Za-z0-9]）。
const NOISE_TOKEN_RE = new RegExp(
  '(?:^|[^A-Za-z0-9])(' +
    [
      '2160p', '1080p', '1080i', '720p', '576p', '480p', '4k', '8k', 'uhd',
      'blu-?ray', 'bdrip', 'brrip', 'bdremux', 'bdmv', 'web-?dl', 'webdl', 'web-?rip', 'webrip',
      'hdtvrip', 'hdtv', 'dvdrip', 'dvdscr', 'hdrip', 'camrip', 'remux',
      'hevc', 'h\\.?265', 'x265', 'avc', 'h\\.?264', 'x264', 'av1', 'vp9', 'mpeg-?2', 'xvid', 'divx',
      '10bit', '8bit', '12bit',
      'truehd', 'atmos', 'dts[\\s._-]*hd(?:[\\s._-]*ma)?', 'dts[\\s._-]*x', 'dts',
      'ddp(?:\\s*(?:[257]\\.[01]|2\\.0))?', 'eac3', 'dd(?:\\s*(?:[257]\\.[01]|2\\.0))?',
      'ac3(?:\\s*(?:[257]\\.[01]|2\\.0))?', 'aac(?:\\s*(?:[257]\\.[01]|2\\.0))?', 'flac',
      'lpcm', 'pcm', 'opus', 'mp3',
      'hdr10\\+?', 'hdr', 'dovi', 'dolby[\\s._-]*vision', 'dv', 'imax', '3d', '60fps', 'hfr',
      'unrated', 'uncut', 'extended', "director'?s?[\\s._-]*cut", 'theatrical', 'remastered',
      'restored', 'special[\\s._-]*edition', "collector'?s?[\\s._-]*edition", 'anniversary',
      'criterion', 'special', 'sample', 'trailer', 'teaser', 'bonus', 'featurette', 'extras?',
      'ova', 'oad', 'ncop', 'nced', 'making[\\s._-]*of', 'part[\\s._-]*0*\\d+',
      'cd[\\s._-]*[1-9]', 'vol[\\s._-]*\\d+', 'internal', 'proper', 'repack', 'limited', 'readnfo',
      'nfofix', 'dubbed', 'subbed', 'dual[\\s._-]*audio',
      '导演剪辑版', '加长版', '未删减版?', '删减版', '修复版', '重制版', '特别版', '纪念版',
      '完整版', '公映版', '导演版', '预告片?', '花絮', '幕后', '特辑', '番外', '彩蛋', '片花',
      '中文字幕', '中英字幕', '双语字幕', '中字', '双语', '简繁', '简体', '繁体', '内封', '内嵌',
      '外挂', '中英', '国语', '粤语', '国配', '台配', '中配', '原声', '日语', '英语', '韩语',
      '法语', '德语',
      '第\\s*[一二三四五六七八九十百\\d]+\\s*[部篇]', '第\\s*[一二三四五六七八九十百\\d]+\\s*季',
      'season[\\s._-]*\\d{1,2}', 'S\\d{1,2}', 'v\\d{1,2}',
      '版本\\s*[一二三四五六七八九十\\d]+', '第\\s*[一二三四五六七八九十\\d]+\\s*版',
    ].join('|') +
    ')(?![A-Za-z0-9])',
  'i'
);

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function pad2(n) {
  const num = Math.trunc(Number(n));
  return String(Number.isFinite(num) && num >= 0 ? num : 0).padStart(2, '0');
}

function normalizeRelDirs(relDirParts) {
  if (!Array.isArray(relDirParts)) return [];
  const out = [];
  for (const part of relDirParts) {
    if (typeof part !== 'string') continue;
    for (const piece of part.split('/')) {
      const p = piece.trim();
      if (p && p !== '.' && p !== '..') out.push(p);
    }
  }
  return out;
}

function normalizeDirKey(dir) {
  return String(dir || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function isGenericDir(dir) {
  const raw = String(dir || '').trim();
  if (!raw) return true;
  const key = normalizeDirKey(raw);
  if (GENERIC_DIR_SET.has(key)) return true;
  if (/^(?:season[\s._-]*\d{1,2}|s\d{1,2}|第\s*[一二三四五六七八九十\d]+\s*季)$/.test(key)) return true;
  if (/^(?:19\d{2}|20[0-3]\d)$/.test(raw)) return true;
  if (/^(?:4k|8k|2160p|1080p|1080i|720p)$/.test(key)) return true;
  if (/^[\d\s._-]+$/.test(raw)) return true;
  return false;
}

function isGenericTitle(title) {
  const raw = String(title || '').trim();
  if (!raw) return true;
  const key = raw.toLowerCase();
  if (GENERIC_TITLES.has(key)) return true;
  if (GENERIC_DIR_SET.has(key)) return true;
  // 片名本身就是年份数字的（1917 / 2012 / 2001）允许作为标题；其余纯数字视为无效标题
  if (/^(?:19\d{2}|20[0-3]\d)$/.test(raw)) return false;
  if (/^[\d\s._-]+$/.test(raw)) return true;
  return false;
}

function parseCjkNumber(s) {
  const text = String(s || '').trim();
  if (/^\d+$/.test(text)) return Number(text);
  if (text === '百') return 100;
  if (text === '十') return 10;
  const digits = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  let m = text.match(/^十([一二三四五六七八九])$/);
  if (m) return 10 + digits[m[1]];
  m = text.match(/^([一二三四五六七八九])十([一二三四五六七八九])?$/);
  if (m) return digits[m[1]] * 10 + (m[2] ? digits[m[2]] : 0);
  if (digits[text] !== undefined) return digits[text];
  return null;
}

/** 匹配以字母/数字开头的 token 的起始位置（模式可能带一个前导非字母数字字符）。 */
function alnumTokenStart(m) {
  return /[A-Za-z0-9]/.test(m[0][0]) ? m.index : m.index + 1;
}

/** 匹配以符号开头的 token（如动漫 `- 01`）的起始位置：零宽前缀时为 m.index，否则前缀占 1 字符。 */
function symbolTokenStart(m) {
  return /[-–—]/.test(m[0][0]) ? m.index : m.index + 1;
}

// ---------------------------------------------------------------------------
// 扩展名
// ---------------------------------------------------------------------------

function extractExtension(name) {
  const m = name.match(/\.([A-Za-z0-9]{1,10})$/);
  if (!m) return { ext: '', base: name };
  const raw = m[1];
  const lower = raw.toLowerCase();
  const base = name.slice(0, name.length - m[0].length).trim();
  if (KNOWN_EXT_SET.has(lower)) return { ext: '.' + lower, base };
  // 形如 .1080p / .H264 / .x265 的不是扩展名，保留在文件名里参与标题截断
  if (NOISE_TOKEN_RE.test(' ' + raw + ' ')) return { ext: '', base: name };
  // 仅字母开头的未知后缀才当作扩展名（如 .rmvb 之外的自定义格式），数字后缀（.2020）不算
  if (!/^[A-Za-z]/.test(raw)) return { ext: '', base: name };
  return { ext: '.' + lower, base };
}

// ---------------------------------------------------------------------------
// 标题清理与大小写规范化
// ---------------------------------------------------------------------------

function normalizeTitleWord(word, isFirst) {
  if (!word) return word;
  if (!/[A-Za-z]/.test(word)) return word;
  const lower = word.toLowerCase();
  if (!isFirst && TITLE_MINOR_WORDS.has(lower)) return lower;
  if (/^[ivx]+$/.test(lower) && word === word.toUpperCase()) return word; // 罗马数字 II / III / IV / X
  if (word === word.toUpperCase() && TITLE_KEEP_UPPER.has(lower)) return word;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/** 英文标题规范化：每个单词首字母大写、虚词小写、连字符分段分别大写（Spider-Man、K-On）。 */
function smartTitleCase(text) {
  if (!/[A-Za-z]/.test(text)) return text;
  return text
    .split(' ')
    .map((word, wordIndex) =>
      word
        .split('-')
        .map((piece, pieceIndex) =>
          /[A-Za-z]/.test(piece) ? normalizeTitleWord(piece, wordIndex === 0 && pieceIndex === 0) : piece
        )
        .join('-')
    )
    .join(' ');
}

function cleanTitleText(raw) {
  let s = String(raw == null ? '' : raw);
  // 去掉括号/方括号内容（通常是年份、字幕组、版本信息）
  s = s
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/【[^】]*】/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/（[^）]*）/g, ' ');
  s = s.replace(ILLEGAL_TITLE_RE, ' ');
  // 文件名里用点分隔单词（The.Matrix -> The Matrix、2001.A.Space -> 2001 A Space）；保留 Dr. 这类点后跟空格的写法
  s = s.replace(/(?<=[A-Za-z0-9])\.(?=[A-Za-z0-9])/g, ' ');
  s = s.replace(/_+/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  // 去掉首尾残留的分隔符 / 未配对的括号
  s = s.replace(/^[\s\-–—:：,，.。;；~·]+/, '').replace(/[\s\-–—:：,，.。;；~·]+$/, '').trim();
  s = s.replace(/[(\[（【]+$/g, '').replace(/[)\]}）】]+$/g, '').trim();
  s = s.replace(/[\s\-–—:：,，.。;；~·]+$/, '').trim();
  return s;
}

// ---------------------------------------------------------------------------
// 年份
// ---------------------------------------------------------------------------

const YEAR_CORE = '(?:19\\d{2}|20[0-3]\\d)';

/**
 * 解析年份：返回 { year, index, bracket }，index 为标题截断位置。
 * 优先级：年份区间（2020-2021 取起始年）> 括号内年份 > 文件名中的最后一个独立年份。
 * 仅出现在开头的年份（如 1917、2012、2001）视为标题的一部分，不当作发行年份。
 */
function resolveYear(text) {
  if (!text) return { year: null, index: -1, bracket: false };

  // 1) 年份区间：Show.2020-2021.S01
  let m = text.match(new RegExp('(?:^|[^0-9])(' + YEAR_CORE + ')\\s*[-–—~至到]\\s*(' + YEAR_CORE + ')(?![0-9])'));
  if (m) {
    const idx = m.index + m[0].indexOf(m[1]);
    return { year: Number(m[1]), index: idx, bracket: false };
  }

  // 2) 括号内年份：(2019) / （2019） / [2019] / 【2019】
  m = text.match(new RegExp('[(（\\[【]\\s*(' + YEAR_CORE + ')\\s*[)）\\]】]'));
  if (m) {
    return { year: Number(m[1]), index: m.index, bracket: true };
  }

  // 3) 独立年份：取最后一个位于标题之后的年份（标题可能以年份数字开头，如 1917 / 2012 / 2001）
  const re = new RegExp('(?:^|[^0-9])(' + YEAR_CORE + ')(?![0-9xX])', 'g');
  const candidates = [];
  let mm;
  while ((mm = re.exec(text))) {
    const idx = mm.index + mm[0].indexOf(mm[1]);
    candidates.push({ year: Number(mm[1]), index: idx });
    re.lastIndex = idx + mm[1].length;
  }
  if (!candidates.length) return { year: null, index: -1, bracket: false };
  const afterTitle = candidates.filter((c) => c.index > 0);
  if (afterTitle.length) {
    const last = afterTitle[afterTitle.length - 1];
    return { year: last.year, index: last.index, bracket: false };
  }
  return { year: null, index: -1, bracket: false };
}

// ---------------------------------------------------------------------------
// 季 / 集
// ---------------------------------------------------------------------------

/** 在文本中查找季信息：Season 01 / 第1季 / 第X季 / S01。返回 { season, index } 或 null。 */
function findSeason(text) {
  if (!text) return null;
  let m = text.match(new RegExp('(?:^|[^A-Za-z0-9])season[\\s._-]*0*(\\d{1,2})(?![0-9])', 'i'));
  if (m) {
    return { season: Number(m[1]), index: alnumTokenStart(m) };
  }
  m = text.match(/第\s*([一二三四五六七八九十\d]+)\s*季/);
  if (m) {
    const n = parseCjkNumber(m[1]);
    if (n !== null) return { season: n, index: m.index };
  }
  m = text.match(/(?:^|[^A-Za-z0-9])S(\d{1,2})(?![0-9A-Za-z])/i);
  if (m) {
    return { season: Number(m[1]), index: alnumTokenStart(m) };
  }
  return null;
}

const EMPTY_EPISODE = Object.freeze({ season: null, episode: null, episodeEnd: null, index: -1, kind: null, raw: '' });

function rangeEnd(start, end) {
  if (end === null || end === undefined) return null;
  const e = Number(end);
  if (!Number.isFinite(e) || e <= start) return null;
  return e;
}

/**
 * 在文件名（去扩展名）中解析季集。支持：
 *   S01E01 / S01E01-E02 / S01E01E02 / S01.E01 / S01E01-02
 *   EP01 / E01 / EP01-02
 *   第01集 / 第1-3集 / 第01话
 *   动漫 `- 01` / `- 01-02`（仅 1–3 位数字，避免误伤年份/分辨率）
 *   [01] 方括号集数
 * 返回 { season, episode, episodeEnd, index, kind, raw }，index 为标题截断位置。
 */
function resolveEpisode(text) {
  if (!text) return EMPTY_EPISODE;

  // 1) S01E01（含范围）
  let m = text.match(
    /(?:^|[^A-Za-z0-9])S(\d{1,2})[\s._-]*E(?:P)?(\d{1,4})(?:[\s._-]*(?:E|[-~至到])\s*(?:S\d{1,2}[\s._-]*)?E?(\d{1,4}))?(?![0-9])/i
  );
  if (m) {
    const start = Number(m[2]);
    return {
      season: Number(m[1]),
      episode: start,
      episodeEnd: rangeEnd(start, m[3]),
      index: alnumTokenStart(m),
      kind: 'season-episode',
      raw: m[0].replace(/^[^A-Za-z0-9]+/, '').trim(),
    };
  }

  // 2) EP01 / EP.01（含范围）
  m = text.match(/(?:^|[^A-Za-z0-9])EP[\s._-]*0*(\d{1,4})(?:[\s._-]*[-~]\s*(?:EP|E)?\s*0*(\d{1,4}))?(?![A-Za-z0-9])/i);
  if (m) {
    const start = Number(m[1]);
    return {
      season: null,
      episode: start,
      episodeEnd: rangeEnd(start, m[2]),
      index: alnumTokenStart(m),
      kind: 'ep',
      raw: m[0].replace(/^[^A-Za-z0-9]+/, '').trim(),
    };
  }

  // 3) E01（要求 2 位以上，避免误伤 E3 之类）
  m = text.match(/(?:^|[^A-Za-z0-9])E(\d{2,4})(?:[\s._-]*[-~]\s*(?:EP|E)?\s*0*(\d{1,4}))?(?![A-Za-z0-9])/i);
  if (m) {
    const start = Number(m[1]);
    return {
      season: null,
      episode: start,
      episodeEnd: rangeEnd(start, m[2]),
      index: alnumTokenStart(m),
      kind: 'e',
      raw: m[0].replace(/^[^A-Za-z0-9]+/, '').trim(),
    };
  }

  // 4) 第01-03集 / 第01至03话
  m = text.match(/第\s*0*(\d{1,4})\s*[-~至到]\s*(?:第\s*)?0*(\d{1,4})\s*[集话話]/);
  if (m) {
    const start = Number(m[1]);
    return {
      season: null,
      episode: start,
      episodeEnd: rangeEnd(start, m[2]),
      index: m.index,
      kind: 'cn-range',
      raw: m[0].trim(),
    };
  }

  // 5) 第01集 / 第1话
  m = text.match(/第\s*0*(\d{1,4})\s*[集话話]/);
  if (m) {
    return {
      season: null,
      episode: Number(m[1]),
      episodeEnd: null,
      index: m.index,
      kind: 'cn',
      raw: m[0].trim(),
    };
  }

  // 6) 动漫 `- 01` / `- 01-02`
  m = text.match(/(?:^|[^A-Za-z0-9])[-–—]\s*0*(\d{1,3})(?:[\s._-]*[-~]\s*0*(\d{1,3}))?(?![A-Za-z0-9])/);
  if (m) {
    const start = Number(m[1]);
    return {
      season: null,
      episode: start,
      episodeEnd: rangeEnd(start, m[2]),
      index: symbolTokenStart(m),
      kind: 'anime-dash',
      raw: m[0].replace(/^[^\-–—]+/, '').trim(),
    };
  }

  // 7) [01] 方括号集数
  m = text.match(/[[(（【]\s*0*(\d{1,3})\s*[\])）】]/);
  if (m) {
    return {
      season: null,
      episode: Number(m[1]),
      episodeEnd: null,
      index: m.index,
      kind: 'bracket',
      raw: m[0].trim(),
    };
  }

  return EMPTY_EPISODE;
}

// ---------------------------------------------------------------------------
// 其他元数据（part / edition / variant / 格式 / 来源 / 编码 / 音轨 / 效果 / 发布组）
// ---------------------------------------------------------------------------

const PART_PATTERNS = [
  {
    re: /(?:^|[^A-Za-z0-9])part[\s._-]*0*(\d+)(?![0-9])/i,
    value: (m) => `Part${Number(m[1])}`,
  },
  {
    re: /第\s*([一二三四五六七八九十百\d]+)\s*[部篇]/,
    value: (m) => {
      const n = parseCjkNumber(m[1]);
      return n !== null ? `Part${n}` : `第${m[1]}部`;
    },
  },
  {
    re: /(?:^|[^A-Za-z0-9])cd[\s._-]*0*([1-9])(?![0-9])/i,
    value: (m) => `Part${Number(m[1])}`,
  },
  {
    re: /(?:^|[^A-Za-z0-9])(?:vol|volume)[\s._-]*0*(\d+)(?![0-9])/i,
    value: (m) => `Vol.${Number(m[1])}`,
  },
  {
    re: /(上|下)[部篇]/,
    value: (m) => m[0],
  },
];

const EDITION_PATTERNS = [
  { re: /(?:^|[^A-Za-z0-9])director'?s?[\s._-]*cut(?![A-Za-z0-9])/i, value: "Director's Cut" },
  { re: /(?:^|[^A-Za-z0-9])extended(?![A-Za-z0-9])/i, value: 'Extended' },
  { re: /(?:^|[^A-Za-z0-9])unrated(?![A-Za-z0-9])/i, value: 'Unrated' },
  { re: /(?:^|[^A-Za-z0-9])uncut(?![A-Za-z0-9])/i, value: 'Uncut' },
  { re: /(?:^|[^A-Za-z0-9])theatrical(?![A-Za-z0-9])/i, value: 'Theatrical' },
  { re: /(?:^|[^A-Za-z0-9])remastered(?![A-Za-z0-9])/i, value: 'Remastered' },
  { re: /(?:^|[^A-Za-z0-9])restored(?![A-Za-z0-9])/i, value: 'Restored' },
  { re: /(?:^|[^A-Za-z0-9])special[\s._-]*edition(?![A-Za-z0-9])/i, value: 'Special Edition' },
  { re: /(?:^|[^A-Za-z0-9])collector'?s?[\s._-]*edition(?![A-Za-z0-9])/i, value: "Collector's Edition" },
  { re: /(?:^|[^A-Za-z0-9])anniversary(?:[\s._-]*edition)?(?![A-Za-z0-9])/i, value: 'Anniversary' },
  { re: /(?:^|[^A-Za-z0-9])criterion(?![A-Za-z0-9])/i, value: 'Criterion' },
  { re: /导演剪辑版/, value: '导演剪辑版' },
  { re: /加长版/, value: '加长版' },
  { re: /未删减版?/, value: '未删减版' },
  { re: /删减版/, value: '删减版' },
  { re: /修复版/, value: '修复版' },
  { re: /重制版/, value: '重制版' },
  { re: /特别版/, value: '特别版' },
  { re: /纪念版/, value: '纪念版' },
  { re: /完整版/, value: '完整版' },
  { re: /公映版/, value: '公映版' },
  { re: /导演版/, value: '导演版' },
];

const VARIANT_PATTERNS = [
  { re: /(?:^|[^A-Za-z0-9])sample(?![A-Za-z0-9])/i, value: 'sample' },
  { re: /(?:^|[^A-Za-z0-9])(?:trailer|teaser)(?![A-Za-z0-9])/i, value: 'trailer' },
  { re: /(?:^|[^A-Za-z0-9])(?:extras?|bonus|featurette|making[\s._-]*of)(?![A-Za-z0-9])/i, value: 'extra' },
  { re: /(?:^|[^A-Za-z0-9])(?:ova|oad)(?![A-Za-z0-9])/i, value: 'ova' },
  { re: /(?:^|[^A-Za-z0-9])(?:special|ncop|nced)(?![\s._-]*edition)(?![A-Za-z0-9])/i, value: 'special' },
  { re: /预告片?|先导预告/, value: 'trailer' },
  { re: /花絮|幕后|特辑|彩蛋|片花|制作特辑/, value: 'extra' },
  { re: /番外|特别篇/, value: 'special' },
  { re: /(?:国语|粤语|国配|台配|中配|原声|日语|英语|韩语|法语|德语)(?:版|配音)/, value: (m) => m[0] },
  { re: /(?:^|[^A-Za-z0-9])v(\d{1,2})(?![0-9])/i, value: (m) => `v${Number(m[1])}` },
  { re: /(?:^|[^A-Za-z0-9])version[\s._-]*(\d{1,2})(?![0-9])/i, value: (m) => `v${Number(m[1])}` },
  { re: /版本\s*([一二三四五六七八九十\d]+)/, value: (m) => `版本${m[1]}` },
  { re: /第\s*([一二三四五六七八九十\d]+)\s*版/, value: (m) => `版本${m[1]}` },
];

const FORMAT_PATTERNS = [
  { re: /(?:^|[^A-Za-z0-9])2160p(?![A-Za-z0-9])/i, value: '2160p' },
  { re: /(?:^|[^A-Za-z0-9])1080p(?![A-Za-z0-9])/i, value: '1080p' },
  { re: /(?:^|[^A-Za-z0-9])1080i(?![A-Za-z0-9])/i, value: '1080i' },
  { re: /(?:^|[^A-Za-z0-9])720p(?![A-Za-z0-9])/i, value: '720p' },
  { re: /(?:^|[^A-Za-z0-9])576p(?![A-Za-z0-9])/i, value: '576p' },
  { re: /(?:^|[^A-Za-z0-9])480p(?![A-Za-z0-9])/i, value: '480p' },
  { re: /(?:^|[^A-Za-z0-9])4k(?![A-Za-z0-9])/i, value: '4K' },
  { re: /(?:^|[^A-Za-z0-9])8k(?![A-Za-z0-9])/i, value: '8K' },
];

const RESOURCE_PATTERNS = [
  { re: /(?:^|[^A-Za-z0-9])(?:remux|bdremux)(?![A-Za-z0-9])/i, value: 'REMUX' },
  { re: /(?:^|[^A-Za-z0-9])(?:blu-?ray|bdrip|brrip|bdmv|bd)(?![A-Za-z0-9])/i, value: 'BluRay' },
  { re: /(?:^|[^A-Za-z0-9])(?:web-?dl|webdl)(?![A-Za-z0-9])/i, value: 'WEB-DL' },
  { re: /(?:^|[^A-Za-z0-9])(?:web-?rip|webrip)(?![A-Za-z0-9])/i, value: 'WEBRip' },
  { re: /(?:^|[^A-Za-z0-9])(?:hdtvrip|hdtv)(?![A-Za-z0-9])/i, value: 'HDTV' },
  { re: /(?:^|[^A-Za-z0-9])(?:dvdrip|dvdscr|dvd)(?![A-Za-z0-9])/i, value: 'DVD' },
  { re: /(?:^|[^A-Za-z0-9])hdrip(?![A-Za-z0-9])/i, value: 'HDRip' },
  { re: /(?:^|[^A-Za-z0-9])(?:camrip|cam)(?![A-Za-z0-9])/i, value: 'CAM' },
  { re: /(?:^|[^A-Za-z0-9])web(?![A-Za-z0-9])/i, value: 'WEB' },
];

const EFFECT_PATTERNS = [
  { re: /(?:^|[^A-Za-z0-9])hdr10\+(?![A-Za-z0-9])/i, value: 'HDR10+' },
  { re: /(?:^|[^A-Za-z0-9])hdr10(?![A-Za-z0-9+])/i, value: 'HDR10' },
  { re: /(?:^|[^A-Za-z0-9])hdr(?![A-Za-z0-9])/i, value: 'HDR' },
  { re: /(?:^|[^A-Za-z0-9])(?:dovi|dolby[\s._-]*vision|dv)(?![A-Za-z0-9])/i, value: 'DV' },
  { re: /(?:^|[^A-Za-z0-9])imax(?![A-Za-z0-9])/i, value: 'IMAX' },
  { re: /(?:^|[^A-Za-z0-9])3d(?![A-Za-z0-9])/i, value: '3D' },
  { re: /(?:^|[^A-Za-z0-9])60fps(?![A-Za-z0-9])/i, value: '60fps' },
  { re: /(?:^|[^A-Za-z0-9])hfr(?![A-Za-z0-9])/i, value: 'HFR' },
];

const VCODEC_PATTERNS = [
  { re: /(?:^|[^A-Za-z0-9])(?:hevc|h\.?265|x265)(?![A-Za-z0-9])/i, value: 'H265' },
  { re: /(?:^|[^A-Za-z0-9])(?:avc|h\.?264|x264)(?![A-Za-z0-9])/i, value: 'H264' },
  { re: /(?:^|[^A-Za-z0-9])av1(?![A-Za-z0-9])/i, value: 'AV1' },
  { re: /(?:^|[^A-Za-z0-9])vp9(?![A-Za-z0-9])/i, value: 'VP9' },
  { re: /(?:^|[^A-Za-z0-9])mpeg-?2(?![A-Za-z0-9])/i, value: 'MPEG2' },
  { re: /(?:^|[^A-Za-z0-9])vc-?1(?![A-Za-z0-9])/i, value: 'VC1' },
  { re: /(?:^|[^A-Za-z0-9])(?:xvid|divx)(?![A-Za-z0-9])/i, value: 'XviD' },
];

const ACODEC_PATTERNS = [
  { re: /(?:^|[^A-Za-z0-9])truehd(?![A-Za-z0-9])/i, value: 'TrueHD' },
  { re: /(?:^|[^A-Za-z0-9])(?:dts[\s._-]*hd(?:[\s._-]*ma)?|dts[\s._-]*x)(?![A-Za-z0-9])/i, value: 'DTS-HD' },
  { re: /(?:^|[^A-Za-z0-9])dts(?![A-Za-z0-9])/i, value: 'DTS' },
  { re: /(?:^|[^A-Za-z0-9])(?:ddp|eac3|e-ac-3|dd\+)(?:\s*(?:[257]\.[01]|2\.0))?(?![A-Za-z0-9])/i, value: 'DDP' },
  { re: /(?:^|[^A-Za-z0-9])(?:dd|ac3)(?:\s*(?:[257]\.[01]|2\.0))?(?![A-Za-z0-9])/i, value: 'AC3' },
  { re: /(?:^|[^A-Za-z0-9])atmos(?![A-Za-z0-9])/i, value: 'Atmos' },
  { re: /(?:^|[^A-Za-z0-9])aac(?:\s*(?:[257]\.[01]|2\.0))?(?![A-Za-z0-9])/i, value: 'AAC' },
  { re: /(?:^|[^A-Za-z0-9])flac(?![A-Za-z0-9])/i, value: 'FLAC' },
  { re: /(?:^|[^A-Za-z0-9])(?:lpcm|pcm)(?![A-Za-z0-9])/i, value: 'PCM' },
  { re: /(?:^|[^A-Za-z0-9])opus(?![A-Za-z0-9])/i, value: 'Opus' },
  { re: /(?:^|[^A-Za-z0-9])mp3(?![A-Za-z0-9])/i, value: 'MP3' },
];

const GROUP_BLOCKLIST = new Set([
  'hd', 'sd', 'web', 'webdl', 'webrip', 'rip', 'bd', 'dvd', 'bluray', 'remux', 'x264', 'x265',
  'h264', '265', 'hevc', 'avc', 'aac', 'ac3', 'dts', 'ddp', 'hdr', 'dv', 'imax', '3d', '4k',
  '8k', '2160p', '1080p', '720p', '576p', '480p', 'uhd', 'end', 'fin', 'ova', 'oad', 'sp',
  'sample', 'trailer', 'teaser', 'extra', 'extras', 'special', 'part', 'cd', 'vol', 'extended',
  'unrated', 'uncut', 'theatrical', 'remastered', 'restored', 'criterion', 'anniversary',
  // WEB-DL / Blu-Ray / DTS-HD / H.264 等连字符 token 的右半段
  'dl', 'ray', 'ma', 'x', '264', 'atmos', 'truehd', 'plus', 'hdr10', 'av1', 'vp9',
]);

function matchToken(text, patterns) {
  for (const p of patterns) {
    const m = text.match(p.re);
    if (m) {
      const value = typeof p.value === 'function' ? p.value(m) : p.value;
      if (value) return value;
    }
  }
  return '';
}

function extractMetadata(text) {
  return {
    part: matchToken(text, PART_PATTERNS),
    edition: matchToken(text, EDITION_PATTERNS),
    variant: matchToken(text, VARIANT_PATTERNS),
    videoFormat: matchToken(text, FORMAT_PATTERNS),
    resourceType: matchToken(text, RESOURCE_PATTERNS),
    effect: matchToken(text, EFFECT_PATTERNS),
    videoCodec: matchToken(text, VCODEC_PATTERNS),
    audioCodec: matchToken(text, ACODEC_PATTERNS),
  };
}

function isValidGroupToken(g) {
  if (!g || g.length < 2 || g.length > 24) return false;
  const lower = g.toLowerCase();
  if (GROUP_BLOCKLIST.has(lower)) return false;
  if (/^\d+$/.test(g)) return false;
  if (/^(?:19\d{2}|20[0-3]\d)$/.test(g)) return false;
  // 集数/季/版本标记（E02、EP01、S01、Vol.1、v2 等）不是发布组，避免把 S01E01-E02 的右半段当组名
  if (/^(?:e|ep|s|season|vol|cd|v)\d{1,4}$/i.test(g)) return false;
  // 纯噪声/元数据词（如 HDR、x264、Extended、WEB-DL）不是发布组
  if (NOISE_TOKEN_RE.test(' ' + g + ' ')) return false;
  return true;
}

/**
 * 发布组：末尾/开头 [GROUP] 或末尾 -GROUP。
 * 末尾 -GROUP 需满足：- 前有年份或质量/编码等元数据，或组名全大写（避免误伤 Spider-Man 这类标题）。
 */
function extractReleaseGroup(text) {
  if (!text) return '';
  // 1) 方括号发布组：[GROUP] / 【GROUP】；末尾优先，其次开头，最后任意位置。
  //    [1080p] / [HDR] / [2023] / [01] / [中字] / [Special Edition] 等会被 isValidGroupToken 排除。
  const bracketRe = /[[【]\s*([A-Za-z][A-Za-z0-9._ -]{1,24})\s*[\]】]/g;
  const bracketCandidates = [];
  let bm;
  while ((bm = bracketRe.exec(text))) {
    const g = bm[1].trim();
    if (!g.includes(' ') && isValidGroupToken(g)) {
      bracketCandidates.push({ g, index: bm.index, end: bm.index + bm[0].length });
    }
  }
  if (bracketCandidates.length) {
    const trailing = bracketCandidates.find((c) => text.slice(c.end).trim() === '');
    if (trailing) return trailing.g;
    const leading = bracketCandidates.find((c) => text.slice(0, c.index).trim() === '');
    return leading ? leading.g : bracketCandidates[0].g;
  }
  // 2) 末尾 -GROUP：从最右侧的 '-' 取候选（避免把 DTS-HD / WEB-DL 的右半段当组名）。
  const lastHyphen = text.lastIndexOf('-');
  if (lastHyphen > 0) {
    const candidate = text.slice(lastHyphen + 1);
    if (
      /^[A-Za-z][A-Za-z0-9._]{1,24}$/.test(candidate) &&
      isValidGroupToken(candidate) &&
      resolveYear(candidate).year === null
    ) {
      const before = text.slice(0, lastHyphen);
      const hasMetaBefore = NOISE_TOKEN_RE.test(before) || resolveYear(before).year !== null;
      const looksCaps = candidate.length >= 2 && candidate === candidate.toUpperCase() && /[A-Z]/.test(candidate);
      if (hasMetaBefore || looksCaps) return candidate;
    }
  }
  return '';
}

// ---------------------------------------------------------------------------
// 标题 / 噪声截断
// ---------------------------------------------------------------------------

function findNoiseIndex(text) {
  if (!text) return -1;
  const m = NOISE_TOKEN_RE.exec(text);
  if (!m) return -1;
  return m.index + m[0].length - m[1].length;
}

/**
 * 从一段文本（文件名去扩展名 / 父目录名）推导标题：
 * 在最早的年份 / 季 / 集 / 噪声 token 处截断，清理后再做大小写规范化。
 */
function deriveTitle(text) {
  if (!text) return '';
  let cut = text.length;
  const yi = resolveYear(text);
  if (yi.index >= 0) cut = Math.min(cut, yi.index);
  const si = findSeason(text);
  if (si && si.index >= 0) cut = Math.min(cut, si.index);
  const epi = resolveEpisode(text);
  if (epi.index >= 0) cut = Math.min(cut, epi.index);
  const ni = findNoiseIndex(text);
  if (ni >= 0) cut = Math.min(cut, ni);
  const cleaned = cleanTitleText(text.slice(0, cut));
  if (!cleaned) return '';
  return smartTitleCase(cleaned);
}

// ---------------------------------------------------------------------------
// 主入口
// ---------------------------------------------------------------------------

const EMPTY_RESULT = Object.freeze({
  mediaType: 'unknown',
  title: '',
  originalTitle: '',
  year: null,
  season: null,
  episode: null,
  episodeStart: null,
  episodeEnd: null,
  episodeTitle: '',
  part: '',
  edition: '',
  variant: '',
  videoFormat: '',
  resourceType: '',
  effect: '',
  videoCodec: '',
  audioCodec: '',
  releaseGroup: '',
  ext: '',
  confidence: 'low',
  reasons: [],
});

/**
 * 识别单个条目（纯函数，不读写文件、不访问网络）。
 * @param {{name?: string, relDirParts?: string[]}} input
 * @returns {object} 见文件头注释
 */
function recognize(input) {
  const src = input && typeof input === 'object' ? input : {};
  const rawName = typeof src.name === 'string' ? src.name.trim() : '';
  const relDirs = normalizeRelDirs(src.relDirParts);
  const reasons = [];

  const extInfo = extractExtension(rawName);
  const ext = extInfo.ext;
  const baseName = extInfo.base;

  if (!baseName) {
    reasons.push(rawName ? '文件名只有扩展名，缺少可用信息' : '文件名为空');
    return { ...EMPTY_RESULT, ext, reasons };
  }

  const nonVideo = ext !== '' && !VIDEO_EXTS.has(ext.slice(1));

  // ---- 年份：文件名优先，其次父目录（从近到远）----
  const nameYear = resolveYear(baseName);
  let year = nameYear.year;
  let yearFromDir = false;
  if (year === null) {
    for (let i = relDirs.length - 1; i >= 0; i -= 1) {
      const yi = resolveYear(relDirs[i]);
      if (yi.year !== null) {
        year = yi.year;
        yearFromDir = true;
        break;
      }
    }
  }

  // ---- 季集：集数只从文件名解析（`S01E01` 同时带季）；季其次看文件名，再看父目录 ----
  const epInfo = resolveEpisode(baseName);
  let episode = epInfo.episode;
  let episodeEnd = epInfo.episodeEnd;
  let season = epInfo.season;
  let seasonFromDir = false;
  if (season === null) {
    const seasonInName = findSeason(baseName);
    if (seasonInName) season = seasonInName.season;
  }
  if (season === null) {
    for (let i = relDirs.length - 1; i >= 0; i -= 1) {
      const si = findSeason(relDirs[i]);
      if (si) {
        season = si.season;
        seasonFromDir = true;
        break;
      }
    }
  }

  // ---- 元数据（只从文件名提取）----
  const meta = extractMetadata(baseName);
  const releaseGroup = extractReleaseGroup(baseName);

  // ---- 标题：先文件名，缺失时用最近的非通用父目录 ----
  let title = deriveTitle(baseName);
  if (isGenericTitle(title)) title = '';
  let titleSource = title ? 'file' : 'none';
  const findTitleFromDirs = () => {
    for (let i = relDirs.length - 1; i >= 0; i -= 1) {
      const dir = relDirs[i];
      if (isGenericDir(dir)) continue;
      const dirTitle = deriveTitle(dir);
      if (dirTitle && !isGenericTitle(dirTitle)) return dirTitle;
    }
    return '';
  };
  // 文件名以年份数字开头（如 `2023.S01E01` / `2023.第01集`）时，这个数字更像年份而非片名，
  // 若父目录能给出标题则以父目录为准；`1917.2019` 这类没有父目录标题的仍保留 1917 做片名。
  if (title && /^(?:19\d{2}|20[0-3]\d)$/.test(title)) {
    const dirTitle = findTitleFromDirs();
    if (dirTitle && dirTitle !== title) {
      title = dirTitle;
      titleSource = 'dir';
    }
  }
  if (!title) {
    const dirTitle = findTitleFromDirs();
    if (dirTitle) {
      title = dirTitle;
      titleSource = 'dir';
    }
  }

  // ---- 类型判定 ----
  const movieHint = relDirs.some((d) => MOVIE_DIR_HINTS.has(normalizeDirKey(d)));
  const tvHint = relDirs.some((d) => TV_DIR_HINTS.has(normalizeDirKey(d)));
  const hasEpisodeInfo = episode !== null || season !== null;

  let mediaType = 'unknown';
  if (nonVideo) {
    mediaType = 'unknown';
    reasons.push(`非视频扩展名 ${ext}，不参与影视整理`);
  } else if (!title) {
    mediaType = 'unknown';
    reasons.push('缺少可用标题，无法判断媒体类型');
  } else if (hasEpisodeInfo) {
    mediaType = 'tv';
    reasons.push('含季集信息，判定为剧集');
  } else if (tvHint && !movieHint) {
    mediaType = 'tv';
    reasons.push('父目录提示为剧集');
  } else {
    mediaType = 'movie';
    reasons.push('未识别到季集信息，判定为电影');
  }

  // ---- reasons：标题 / 年份 / 季集 / 版本 ----
  if (titleSource === 'file') reasons.push('标题来自文件名');
  else if (titleSource === 'dir') reasons.push('标题来自父目录');
  else reasons.push('未能从文件名或父目录识别标题');

  if (year !== null) reasons.push(yearFromDir ? `年份取自父目录 ${year}` : `年份取自文件名 ${year}`);

  if (episode !== null) {
    if (epInfo.kind === 'season-episode') {
      reasons.push(`识别到季集格式 ${epInfo.raw}（S${pad2(season)}E${pad2(episode)}）`);
    } else if (epInfo.kind === 'cn' || epInfo.kind === 'cn-range') {
      reasons.push(`识别到中文集数 ${epInfo.raw}`);
    } else if (epInfo.kind === 'anime-dash') {
      reasons.push(`识别到动漫集数标记 ${epInfo.raw}`);
    } else {
      reasons.push(`识别到集数标记 ${epInfo.raw}`);
    }
    if (episodeEnd !== null) reasons.push(`识别到多集合集（${pad2(episode)}-${pad2(episodeEnd)}），需人工确认`);
  }
  if (season !== null) {
    if (seasonFromDir) reasons.push(`季信息取自父目录（Season ${pad2(season)}）`);
    else if (epInfo.season === null) reasons.push(`季信息取自文件名（Season ${pad2(season)}）`);
  }
  if (meta.part) reasons.push(`识别到部/篇：${meta.part}`);
  if (meta.edition) reasons.push(`识别到剪辑版本：${meta.edition}`);
  if (meta.variant) reasons.push(`识别到版本标记：${meta.variant}`);
  if (releaseGroup) reasons.push(`识别到发布组：${releaseGroup}`);

  // ---- 置信度 ----
  const lowVariant = ['sample', 'trailer', 'extra', 'special', 'ova'].includes(meta.variant);
  const hasRange = episode !== null && episodeEnd !== null && episodeEnd > episode;
  const lowFlags = [];
  if (!title) lowFlags.push('未识别到标题');
  if (nonVideo) lowFlags.push('非视频文件');
  if (lowVariant) lowFlags.push(`样片/预告/花絮类（${meta.variant}）`);
  if (hasRange) lowFlags.push(`多集合集（${pad2(episode)}-${pad2(episodeEnd)}）`);
  if (mediaType === 'tv' && episode === null) lowFlags.push('未识别到集数');
  if (mediaType === 'tv' && season === null) lowFlags.push('未识别到季信息，仅能按第 1 季处理');
  if (lowVariant) reasons.push(`版本标记为 ${meta.variant}，按样片/预告类处理，不自动整理`);

  let confidence;
  if (mediaType === 'unknown' || lowFlags.length > 0) {
    confidence = 'low';
    for (const flag of lowFlags) reasons.push(flag);
    reasons.push('置信度：低（存在不确定因素，需人工确认）');
  } else if (mediaType === 'movie') {
    if (titleSource === 'file' && year !== null) {
      confidence = 'high';
      reasons.push('置信度：高（标题来自文件名且年份已知）');
    } else {
      confidence = 'medium';
      reasons.push(titleSource === 'file' ? '置信度：中（缺少年份）' : '置信度：中（标题来自父目录）');
    }
  } else {
    if (titleSource === 'file' && episode !== null && season !== null && year !== null) {
      confidence = 'high';
      reasons.push('置信度：高（标题来自文件名，集数/季/年份齐全）');
    } else {
      confidence = 'medium';
      const lacking = [];
      if (titleSource !== 'file') lacking.push('标题来自父目录');
      if (year === null) lacking.push('缺少年份');
      if (seasonFromDir || epInfo.season === null) lacking.push('季信息非文件名直接给出');
      reasons.push(`置信度：中（${lacking.join('、') || '辅助信息不完整'}）`);
    }
  }

  const episodeLabel =
    episode !== null ? pad2(episode) + (episodeEnd !== null ? `-${pad2(episodeEnd)}` : '') : null;

  return {
    mediaType,
    title,
    originalTitle: '',
    year: year !== null ? year : null,
    season: season !== null ? season : null,
    episode: episodeLabel,
    episodeStart: episode !== null ? episode : null,
    episodeEnd: episodeEnd !== null ? episodeEnd : null,
    episodeTitle: '',
    part: meta.part,
    edition: meta.edition,
    variant: meta.variant,
    videoFormat: meta.videoFormat,
    resourceType: meta.resourceType,
    effect: meta.effect,
    videoCodec: meta.videoCodec,
    audioCodec: meta.audioCodec,
    releaseGroup,
    ext,
    confidence,
    reasons,
  };
}

module.exports = { recognize };
