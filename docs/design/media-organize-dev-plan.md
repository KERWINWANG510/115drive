# 网盘影视文件整理 — 开发实施方案（2.4.0）

- 状态：**2.4.0 已按本方案实现并打包**（2026-12-14）；实际测试与交付范围见 README / `dist/release-2.4.0.md`；本地 NAS 来源/目标不在 2.4.0 范围
- 对应功能方案：[`media-organize.md`](./media-organize.md)（已按「统一全局流控」更新）
- 默认二级分类策略：[`category-strategy-default.yaml`](./category-strategy-default.yaml)（用户提供的 `二级分类策略.txt`）
- 基线版本：2.3.0（已发布）；目标版本：**2.4.0**（已实现）
- 核心原则：全部 115 请求统一走现有 `Api115` + 全局 `RateLimiter`，不新增整理/TMDB 限额字段；先预览后执行；默认移动、默认不覆盖；同目标批量 move/copy 降低请求数；写操作可暂停/续跑/对账。

---

## 1. 开发目标与交付范围

### 1.1 v1（2.4.0）交付

1. 「影视整理」页面：来源文件夹多选、设置、TMDB（Key / API 地址 / HTTP(S) 专用代理）、二级分类策略编辑/导入/导出/校验/恢复默认、扫描预览、人工修正、执行、历史、失败重试、定时预览/自动执行高置信度；
2. 目标固定为网盘根目录，其下固定 `/电影`、`/电视剧` 两个一级目录；分类位于各自一级目录下；
3. 识别器 + Jinja2 兼容安全子集模板（默认模板按用户提供格式）；
4. 二级分类策略：内置默认（用户提供的 YAML）+ 自定义编辑，MoviePilot 兼容匹配引擎；
5. 执行：默认 `move`、可选 `copy`；默认跳过同名、显式开启覆盖且二次确认后旧文件进 115 回收站；字幕跟随；不清理空目录、不自动删旧版本；
6. 统一全局流控：`Api115` + 现有 `RateLimiter`；同目标批量 move/copy；暂停/继续/取消/断点；限流重试耗尽后手动 `paused-by-throttle`、自动 `rate-limited`；TMDB 独立 `RateLimiter`，参数取全局 `config.limits`；
7. 联动：本地索引更新、STRM 增量重建、`mediaproxy.clearCache()`；不直接调用 Emby/Jellyfin API；
8. 测试、文档、changelog/i18n、2.4.0 签名包与真机验收。

### 1.2 v1 不做（明确边界）

- 整理撤销/自动回滚；本地 NAS 硬链接/软链接；挂载 115 的目录监控；跨账号整理；`/电影`/`/电视剧` 改名或自定义目标根目录；
- NFO/图片刮削、压缩包解压、转码、自动去重/删旧版本、清空源目录；
- SOCKS5 代理；多级分类（分类名带 `/`）；可视化规则编辑器（v1 用 YAML 文本 + 校验）；
- 复用现有 SSE 做逐项推送（v1 用轮询，见 §9.4）。

---

## 2. 现状基线与约束

### 2.1 工程结构

```text
backend/
  server.js              配置、ctx、启动恢复、关停
  lib/
    routes.js            全部 HTTP 接口（makeRouter / createHandler）
    api115.js            115 全部 API（限流统一在 call()）
    ratelimit.js         RateLimiter / TtlCache / Semaphore（本次不修改）
    index.js             本地文件索引
    strm.js              STRM 扫描/重建
    mediaproxy.js        Emby 302 反代
    store.js             config.json 原子存储
    ...
  tests/                 node:test 测试
web/
  app.js                 单文件前端（无构建）
  index.html
  style.css
docs/design/
  media-organize.md
  category-strategy-default.yaml
data/
  config.json
```

### 2.2 关键可复用点（实现时按这些入口接线）

| 能力 | 入口 | 说明 |
| --- | --- | --- |
| 全局限流 | `api.call()`（所有 115 方法内部） | 自动进入全局 `RateLimiter`；`mkdir/rename/move/copy/remove` 已 `serial:true` |
| 限流阈值 | `api.limiter.snapshot()` | `{options,stats,pending,running,cooldownMs,windowCount}` |
| 写操作 | `api115.js` `mkdir(parentId,name)` / `rename(fileId,name)` / `remove(fileIds)` / `move(fileIds,parentId)` / `copy(fileIds,parentId)` | `move/copy/remove` 支持数组；`rename` 仅单文件；均无逐文件结果 |
| 目录读取 | `api.listDir(cid,{limit,offset,refresh})` / `api.listAll(cid)` / `api.getDirInfo(cid)` | `getDirInfo` 返回 `{id,name,isDir,paths:[{id,name}]}`，`paths` 为父目录链 |
| 账号标识 | `api.userId` | 扫描/执行校验 `String(api.userId)` 未变化；为 0 时先 `getUser()` |
| 索引 | `index.status()` / `index.node(id)` / `index.collectFiles({cids})` / `index.refreshDir(cid)` / `index.insertDir(obj)` / `index.renameNode(id,name)` / `index.moveNodes(ids,pid)` | `collectFiles` 只返回已加载 children 的目录；未就绪回退 API；`moveNodes` 会异步刷新目标目录 |
| STRM | `strm.scan({baseUrl,mode:'incremental'})` | 本地操作，不占 115 配额；整理完成后异步触发 |
| 媒体反代 | `ctx.mediaProxy`（`createMediaProxy` 返回对象） | **需新增 `clearCache()`**（清理 `sources.emby/fntv` 两个 Map 和 `linkCache`） |
| 路由注册 | `routes.js` `makeRouter(ctx)` 内 `add(method, pattern, handler)` | 新路由由 `registerOrganizeRoutes` 注入；`readJson/sendJson/sendError` 复用 |
| 存储 | `store.get/set/save` | 设置存 store 的 `organize`；README 说明写 `config.json` |
| 前端 | `web/app.js` `views`/`gotoView`/`render`/`refreshView`/`pickSyncCloud`/`openModal`/`api` | 无构建；新增 `organize` view 与页面渲染函数 |

### 2.3 硬约束

- **不改** `backend/lib/ratelimit.js`、`backend/lib/routes.js` 的 `/api/limits` 与 `LIMIT_FIELDS`、`server.js` 的 `applyLimits` 字段/范围；不新增整理/TMDB 限额配置项、不新增优先级；
- 所有 115 调用必须经 `Api115`；不得在整理模块里直接 `http`/`https` 调 115；扫描/目标检查/执行/对账/回收站都算；
- 写操作保持串行；任务单飞（同一时间只有一个整理任务，暂停占锁）；
- 不引入第三方依赖；Node 22；YAML/模板/代理均自实现；
- 不改 `/p/` 播放、302、媒体反代既有行为，只新增 `clearCache()` 与联动调用；
- 现有配置/数据向后兼容：新 `organize` 字段缺省即默认关闭自动整理，升级不迁移旧数据。

---

## 3. 文件与模块清单

### 3.1 后端新增

```text
backend/lib/organize/
  settings.js                 默认设置、normalize、公开视图（脱敏）、签名/哈希
  category-strategy.js        YAML 子集解析、校验、MoviePilot 匹配引擎
  category-strategy-default.yaml   内置默认（内容同 docs/design/category-strategy-default.yaml）
  template.js                 Jinja2 兼容安全子集解析/渲染/校验
  recognize.js                文件名/目录解析、置信度
  tmdb.js                     TMDB 客户端、代理、独立 limiter、匹配、缓存
  planner.js                  来源扫描、分组、分类、目标路径、冲突检查、计划生成/修正重算
  executor.js                 批处理、目录准备、move/copy/rename/remove、对账、暂停/断点/重试
  store.js                    计划/历史/策略/TMDB 缓存的原子读写与清理
  manager.js                  任务生命周期、单飞、历史、自动调度、联动
  routes.js                   registerOrganizeRoutes({ctx, add, readJson, sendJson, sendError})
```

测试：`backend/tests/category-strategy.test.js`、`organize-template.test.js`、`organize-recognize.test.js`、`organize-tmdb.test.js`、`organize-planner.test.js`、`organize-executor.test.js`、`organize-manager.test.js`、`organize-routes.test.js`、`organize-settings.test.js`（名称可合并，但覆盖范围见 §11）。

### 3.2 后端修改

| 文件 | 修改 |
| --- | --- |
| `backend/server.js` | 引入 `createOrganizeManager`；构造 `ctx.organize`（在 `makeRouter` 之前）；启动时 `safeRestore('影视整理设置', () => ctx.organize.load())` + `ctx.organize.start()`；关闭时 `ctx.organize.close()`；可导出 `normalizeOrganizeSettings` 供测试（可选） |
| `backend/lib/routes.js` | `makeRouter` 调 `registerOrganizeRoutes`；导出 `readJson`；不改 `/api/limits`、不改 `/api/events` |
| `backend/lib/mediaproxy.js` | 新增 `clearCache()`：清空 `sources.emby`、`sources.fntv` 与 `linkCache`，返回清理数量；加入返回对象；补测试 |
| `backend/lib/index.js` | 基本不改；如需要，仅补 `node(id)` / `refreshDir` 现有入口的容错，不改默认行为 |
| `backend/lib/strm.js` | 不改；整理完成后由 manager 调用现有 `scan` |
| `backend/lib/routes.js`（媒体反代相关） | 不改；Emby 302 仍由 `mediaproxy` 处理 |

### 3.3 前端修改

| 文件 | 修改 |
| --- | --- |
| `web/index.html` | 左侧导航新增「影视整理」（`data-view="organize"`，图标 `🗂️`），建议放在「302 播放」/「目录同步」附近 |
| `web/app.js` | `views` 增加 `'organize'`；`gotoView` 增加分支并启停轮询；`refreshView` 自动支持；`render()` 增加 `renderOrganize()`；`state.organize`；来源多选选择器、设置/策略/预览/执行/历史/流控条；复用 `openModal/closeModal/api/esc` |
| `web/style.css` | `.org-*` 样式：状态条、来源 chips、分栏、策略编辑器、计划表、进度条、流控条、响应式；遵循现有主题变量 |

### 3.4 测试/工具/文档

- `tools/screenshots/mock-server.js`：增加 `/api/organize`、`/api/organize/plan/...`、`/api/organize/category-strategy`、`/api/organize/history` 的 mock，供截图与布局检查；
- `tools/screenshots/capture.js`：增加 `SHOT_ORGANIZE`（设置、预览、流控暂停态、策略错误态）；
- `README.md`：新增「影视整理」章节、配置/数据/接口/测试数/联动说明；更新测试总数；
- `docs/STRM方案.md`：增加「整理与 STRM/302 联动」小节；
- `docs/design/media-organize.md` 顶部/末尾链接本开发方案；`docs/design/115-file-ops-findings.md`（阶段 0 产出，可合并进本文件「阶段 0 结论」）；
- `backend/lib/changelog.js`、`packaging/115drive/i18n/zh-CN`、`i18n/en`、`packaging/115drive/115drive.fpk` manifest（由 `bump.js` 生成）；
- `dist/release-2.4.0.md`。

---

## 4. 数据模型与存储

### 4.1 设置（`config.json` → `organize`）

```js
organize: {
  sourceFolders: [{ cid: '...', name: '待整理', path: '/待整理' }],
  mode: 'move',                         // move | copy
  mediaTypes: 'all',                    // all | movie | tv
  categoryEnabled: true,
  movieTemplate: '{{title}}{% if year %} ({{year}}){% endif %}/{{title}}{% if year %} ({{year}}){% endif %}{% if part %}-{{part}}{% endif %}{% if videoFormat %} - {{videoFormat}}{% endif %}{{fileExt}}',
  tvTemplate: '{{title}}{% if year %} ({{year}}){% endif %}/Season {{season}}/{{title}} - {{season_episode}}{% if part %}-{{part}}{% endif %}{% if episode %} - 第 {{episode}} 集{% endif %}{{fileExt}}',
  overwrite: false,
  extensions: ['.mkv', '.mp4', '.ts', '.m2ts', '.avi', '.mov', '.wmv', '.flv', '.rmvb', '.webm', '.mpg', '.mpeg', '.m4v'],
  excludeWords: ['sample', 'trailer'],
  minSizeMB: 50,
  maxDepth: 10,
  maxItems: 2000,
  metadata: {
    tmdbEnabled: true,
    tmdbKey: '',                        // 敏感；只在服务端明文保存，不回显
    tmdbBase: 'https://api.themoviedb.org/3',
    tmdbProxy: '',                      // 敏感（可含账号密码）；仅用于 TMDB
    language: 'zh-CN',
  },
  auto: {
    enabled: false,                     // 自动整理总开关
    mode: 'preview',                    // preview | execute-high-confidence
    schedule: { mode: 'daily', time: '03:00', hours: 24, enabled: true },
  },
}
```

- `sourceFolders` 以 `cid` 为准；保存时由 `manager.saveSettings` 调 `getDirInfo` 解析/校验，写回规范的 `{cid,name,path}`；目录被移动/改名后，扫描前重新解析；
- 自动调度以 `auto.enabled` 为准；`schedule.enabled` 仅为设置兼容字段，保存时与 `auto.enabled` 同步（`schedule.enabled = auto.enabled`），调度器读取 `auto.enabled`；
- `maxItems` 只统计视频项；`minSizeMB` 对 `size=0`/未知不单独拦截（未能取到大小则记录警告）；扩展名统一小写带点；
- `settings.js` 提供：
  - `defaultOrganizeSettings()`；
  - `normalizeOrganizeSettings(raw)`：合并默认值、裁剪范围（`maxItems` 1–10000、`minSizeMB` 0–100000、`maxDepth` 1–30、`concurrency` 不在本设置中）、清洗 `extensions/excludeWords`、只保留已知字段；**不做网络校验**；
  - `publicOrganizeSettings(settings)`：去掉 `tmdbKey`、`tmdbProxy` 明文，输出 `tmdbKeyConfigured/tmdbKeyMasked/tmdbProxyConfigured/tmdbProxyMasked`；
  - `settingsSignature(settings)`：SHA-256 摘要，用于计划失效判断；包含来源、mode、mediaTypes、分类开关、模板、过滤参数、maxItems、metadata 的启用/地址/语言/Key 摘要；**不包含** `overwrite`、`auto`（这些不影响识别/目标路径，不影响计划有效性）；`overwrite` 变化只影响执行前判断；
  - `maskSecret(value)` / `maskProxy(proxy)`：保留 `http://***@host:port` 形式，不返回密码；
- 保存时 `tmdbKey`/`tmdbProxy` 为空 = 保持原值；`clearTmdbKey: true` / `clearTmdbProxy: true` 明确清空；保存成功后不返回明文；
- 设置写入：`store.set('organize', settings); store.save()`；保存成功后 `manager.settings = settings`，重新计算策略/签名；若签名变化则使当前计划失效（见 §5.7）；
- 运行中（`scanning`/`running`/`paused`/`paused-by-throttle`）禁止修改设置本身（返回 409 `job_busy`）；`auto` 开关/调度可在无运行时修改；`overwrite` 在运行中也不允许改（避免半途变化）。

### 4.2 计划/任务文件

`data/organize/plans/<jobId>.json`：

```js
{
  jobId: '20261214-214500-ab12',
  createdAt, updatedAt, version: 1,
  auto: false,                       // 是否自动任务
  signature: '<settingsSignature>',
  strategyHash: '<sha256(custom yaml or builtin)>',
  accountUid: '123456',
  state: 'preview',                  // queued|scanning|preview|executing|running|paused|paused-by-throttle|completed|failed|cancelled|interrupted|rate-limited
  phase: 'scan',                     // scan|execute
  pauseReason: '',                   // user|throttle|...
  lastThrottleError: null,           // {code,message,at}
  items: [...],                      // 见 4.3
  batches: [...],                    // 执行时生成；扫描阶段为空
  counts: { videos, ready, needsConfirm, conflicts, excluded, done, partial, failed, skipped, unknown },
  estimated: { batches, requests, seconds },
  linkage: { index: 'skipped|ok|partial|failed', strm: 'skipped|ok|failed', mediaProxy: 'skipped|ok', details: [] },
  error: null,                       // 扫描/任务级错误
  cancelRequested: false,
  pauseRequested: false,
}
```

- `jobId` 由 `YYYYMMDD-HHmmss-xxxx` 生成；写入原子（临时文件 + rename，0600）；扫描/每次批次/人工修正/状态变化后落盘；
- 计划文件不保存 TMDB Key、代理密码、YAML 全文（只保存 hash 与分类结果）；
- 历史 `data/organize/history.json`：最近 100 条摘要（`jobId, auto, state, createdAt, finishedAt, counts, mode, mediaTypes, sources, error`）；终态任务追加；历史详情直接读 `plans/<jobId>.json`；淘汰历史时同时删对应计划（保留最近 100 个计划；`plans` 目录另清理超过 30 天且不在历史中的孤儿文件）；只保留最近 30 天？**约定：历史 100 条、计划最多 100 个（与历史一一对应）；先删旧历史再删旧计划**；
- 恢复：启动时读取 `history.json` 与最新（或正在执行的）计划；`scanning`/`executing`/`running` → `interrupted`（记录 `interruptedAt`、`error` 提示）；`paused`/`paused-by-throttle` 保持；`queued` → `interrupted`；终端状态不变；恢复时 `start()` 只启动自动调度，不自动续跑。

### 4.3 条目（item）与附件

```js
item = {
  id: 'it_0001',                    // 计划内稳定 id（scan 顺序）
  fileId: '...', sourceCid: '...', sourcePid: '...',
  sourceName: '流浪地球.2019.2160p.mkv',
  sourceRelPath: '电影/流浪地球.2019.2160p.mkv',  // 来源文件夹下相对路径
  size: 123456789, fileExt: '.mkv',
  mediaType: 'movie',               // movie | tv
  title: '流浪地球', originalTitle: '',
  year: 2019, season: null, episode: null, episodeEnd: null,
  episodeTitle: '', part: 'Part1', edition: '', variant: '',
  videoFormat: '2160p', resourceType: 'WEB-DL', effect: '', videoCodec: 'H265', audioCodec: 'DDP5.1', releaseGroup: 'GROUP',
  tmdbId: '...', imdbId: '',
  confidence: 'high',               // high | medium | low
  category: '华语电影', categoryOverridden: false,
  targetDirPath: '/电影/华语电影/流浪地球 (2019)',  // 绝对路径（不含首尾多余 /）；类型一级目录已包含
  targetDirCid: '',                 // 扫描/执行时解析；null/'' 表示尚未解析
  targetName: '流浪地球 (2019) - 2160p.mkv',
  targetOverridden: false,          // 手工改 targetDirPath/targetName
  action: 'move',                   // move | copy | rename
  overwrite: false,                 // 该视频（或附件）是否会覆盖已有文件；仅 overwrite 设置开启时为 true
  conflict: null,                   // {type:'target-exists'|'source-name-exists'|'target-is-file'|'same-file'|'invalid-path'|'check-failed', path?, detail?}
  status: 'ready',                  // ready | needs-confirm | conflict | excluded | pending | in_flight | done | partial | failed | skipped | unknown | cancelled
  selected: true,                   // ready 默认 true；needs-confirm/conflict/overwrite 默认 false
  overridden: false,
  extra: false,
  groupKey: 'movie|tmdb:...|2019',  // 人工修正/批次/展示用
  attachments: [
    { fileId, sourceName: '流浪地球.2019.zh.srt', fileExt: '.srt', targetName: '流浪地球 (2019) - 2160p.zh.srt',
      action: 'move', overwrite: false, status: 'ready', error: null },
  ],
  error: null,
  result: { moved: 0, failed: 0, at: 0, note: '' },
}
```

- `confidence` 只影响初始 `status/selected`，不决定是否允许执行：`low` → `needs-confirm`；TMDB 多候选/歧义、多集合集（如 `S01E01-E02`）、特殊变体（Extra/OVA/花絮）→ `needs-confirm`；`high` 且无冲突 → `ready`；`conflict` 覆盖为冲突状态；
- 初始默认勾选：`ready` 且 `!overwrite` → `selected: true`；`needs-confirm` → `false`；`conflict` → `false`；`overwrite` 项即使 `ready` 也默认 `false`（必须用户主动勾选并在执行时二次确认）；
- 冲突类型：
  - `target-exists`：目标目录已有同名目标文件（视频或附件）；`overwrite=false` → `status:'conflict'`，`selected:false`；`overwrite=true` → 视频 `status:'ready'` + `overwrite:true`（附件同理）且默认不勾选；
  - `source-name-exists`：批量移动/复制**保留源文件名**阶段会在目标目录撞名（目标目录已有同名 sourceName，或与本批/其他项的 sourceName 冲突）；v1 标记为 `conflict` 不自动覆盖（阶段 0 若确认可安全改名/覆盖，再扩展）；用户可手工改目标或排除；
  - `target-is-file`：路径中应存在的目录段实际是文件（例如 `/电影` 是文件）→ 计划级错误或该项 conflict；
  - `same-file`：目标就是源文件（同 fileId）→ `skipped`（不执行）；
  - `invalid-path`：清洗后为空/非法；
  - `check-failed`：冲突检查列目录失败 → `needs-confirm` 或 conflict（不可执行）；
- 执行时只处理 `selected` / 请求 `itemIds` 对应的可执行项（`ready`、`needs-confirm`，且 `conflict` 为空）。`conflict`、`excluded`、`skipped` 不可执行；
- 执行冻结：一次计划只执行一批选中项；未选中的可执行项在执行开始后置 `skipped`（不自动再执行；要整理其余项需重新扫描，幂等跳过已完成）；执行过的计划不再接受 override/execute（可 retry 未完成项）；
- 附件：`srt/ass/ssa/sup` 与同名 `nfo`；与视频同目标目录；字幕目标名 = 视频目标主名 + 语言后缀（`.zh.srt`、`.chs.srt` 等）；不同名附件保留原名（若撞名则跳过并记录）；视频成功、附件失败 → 视频项 `partial`；
- 计划 `counts` 按视频项统计；`estimated` 由 planner/executor 依据批分组与全局参数估算（批次、请求数、秒数），仅展示。

### 4.4 批次（batch）

```js
batch = {
  id: 'b_0001', index: 1,
  action: 'move',                    // move | copy | rename
  targetDirPath: '/电影/...',
  targetDirCid: '...',               // 执行前解析/创建；创建前可为空
  ops: [                             // 按动作展开的原子操作，见 §5.6
    { opId:'o_0001', itemId:'it_0001', kind:'video', fileId:'...', sourcePid:'...', sourceName:'...',
      targetName:'...', action:'move', overwrite:false, needsRename:true, status:'pending', error:null },
  ],
  state: 'pending',                  // pending | running | done | partial | failed | skipped
  attempts: 0,
  startedAt: 0, finishedAt: 0,
}
```

- 批次在 execute 启动时由 planner 的 `buildOps(items)` 生成（也可扫描时预生成估算；执行前以最新冲突/目录状态重建）；批大小常量 `BATCH_SIZE = 20`（含视频+附件操作，见 §5.6）；按 `(action, targetDirCid)` 分组；不同目标/动作不混批；
- `rename` 批（同目录只改名/字幕）逐项 `rename`，不批量；
- 批次拆批规则见 §5.6（源名冲突、目标名冲突、覆盖、附件）。

### 4.5 原子写与目录

- `data/organize/` 由 `store.js` 创建（0700/0755 同现有 data 目录策略）；文件 0600；
- 原子写：写 `<file>.tmp-<pid>-<rand>` → fsync/close → rename（Windows 上 rename 覆盖已存在文件需先 unlink 或使用现有 store 的写模式；沿用 `store.js` 的写法）；写失败不影响内存状态，记录日志；
- 计划/历史写入串行（`this.writeChain`），避免并发覆盖；策略写入同；
- 读取损坏文件：计划损坏 → 移到 `.bad` 并忽略；历史损坏 → 重建为空；策略损坏 → 回退内置默认并在页面提示（保留坏文件供编辑）。

---

## 5. 模块设计与函数契约

> 以下签名为实现约定，允许在不破坏行为的前提下调整参数名；测试按这些行为断言。

### 5.1 `category-strategy.js`

```js
const DEFAULT_YAML = fs.readFileSync(path.join(__dirname, 'category-strategy-default.yaml'), 'utf8');

parseStrategyYaml(text) -> {
  categories: { movie: [Category], tv: [Category] },
  errors: [{ line, message }],
  warnings: [{ line, message }],
}
// Category: { name, line, conditions: [{ field, line, values: [{ negate:boolean, range:boolean, items:[string|number] }] }], unconditional:boolean }
// 注意：values 按逗号拆分后逐项解析；区间可展开或保存为 {min,max}；数值/字符串均保留原文本用于比较
validateStrategy(text) -> { ok, errors, warnings, categories }
matchCategory(categories, mediaType, metadata) -> { category: string, matched: boolean, index: number }
resolveCategory({ strategy, mediaType, metadata, categoryEnabled }) -> { category: string, reason: string }
```

**YAML 子集解析（自实现，约 150–200 行）**

- 支持：缩进映射（2 空格或任意一致缩进）、`key: value` / `key:`、`#` 注释、空行、单/双引号字符串、数字、空值；顶层键 `movie`/`tv`；分类名作为二层键；条件字段作为三层键；
- 不支持并报错（带行号）：列表 `- item`、锚点/别名 `&`/`*`、多行块 `|`/`>`、内联映射 `{}` / 内联列表 `[]`、tab 缩进、重复键；行内 `#` 只有在引号外且前面有空白时才算注释；`#` 出现在值中（如分类名/字典注释）按现有文件兼容处理——解析前对 `#` 做“引号外且前有空白”判断；默认文件里的 `#` 字典行全部是整行或尾随注释，测试覆盖；
- 错误信息含行号（1-based）与原因；遇到错误尽量继续收集，不抛异常到接口层；
- 结构：顶层只允许 `movie`/`tv`，至少一个；分类名非空、`≤80` 字符、禁止 `/ \ : * ? " < > |`、不能是 `.`/`..`；同一类型内不能重名；字段名 `[a-z_][a-z0-9_]*`（允许一层点路径 `a.b`，每段规则相同）；值必须字符串/数字；无条件分类（无有效条件）允许；空值条件视为无该条件；
- 校验：`release_year` 为 `YYYY` 或 `YYYY-YYYY`（起止合法）；`genre_ids` 每项为数字或数字范围（`16-18`）；语言/国家代码为字母/数字组合（允许范围）；`!` 后必须有值；无条件分类不在最后 → warning；无条件分类多于一个 → warning；某类型无分类 → warning；警告不阻止保存；
- 默认策略必须通过校验；`category-strategy-default.yaml` 需与 `docs/design/category-strategy-default.yaml` 内容一致（测试比对或由构建脚本复制；实现时**直接放一份在 backend/lib/organize/**，测试断言内容一致）。

**匹配语义（MoviePilot 对齐，必须按主方案 4.4.2）**

- 顺序：`movie`/`tv` 各自从上到下，命中第一条即停止；无条件分类直接命中；
- 条件：同分类多条件 AND；单条件多值 OR；`!` 排除；正反混合要求至少一个正向命中且无任何排除命中；只有排除值时要求字段存在且不等于所有排除值；字段缺失/空 → 该分类不命中（即使 `!`）；
- 归一化：
  - `release_year`：从 `release_date`（movie）或 `first_air_date`（tv）取前 4 位；与单年/范围做数值比较；缺失 → 不命中；
  - `genre_ids`：数组 → 字符串/数字集合；值 `16` 与 `'16'` 等价；范围按数值区间；
  - `original_language`、`origin_country`、`production_countries`：大小写不敏感；`production_countries` 归一化为国家代码数组（来自 TMDB 对象 `iso_3166_1`）；标量按单元素数组；`origin_country` 数组；范围（`CN-TW`? 语言/国家范围规则：按首尾字符串匹配，通常不用，但兼容）；`!` 同；
  - 其他字段：从 `metadata.raw` 取点路径（最多 2 层），标量/数组；对象取 `name`/`iso_3166_1` 等？不猜测——如果是数组对象，先用 `metadata` 归一化已知字段；未知字段为对象时按缺失处理（校验可 warning）；`status`、`vote_average`、`type` 等标量/数字比较：数字字符串按数值比较（`vote_average` 等范围/值）；其他按字符串不区分大小写；
- 无 TMDB 元数据（未启用/失败/无匹配）：不执行条件；若策略存在 `未分类` → `未分类`，否则 `''`（不建分类目录）；
- 有元数据但无任何分类命中：若存在 `未分类` → `未分类`；否则 `''`；
- `categoryEnabled=false` → 返回 `''`，不建分类目录；策略仍保留；
- 手动改分类由 planner 处理（`categoryOverridden`），调用引擎时带 `forceCategory`；`不分类` 用 `''` 表示。

### 5.2 `template.js`

```js
compileTemplate(text) -> { ast, errors: [{line, message}], variables:Set<string> }
validateTemplate(text, mediaType, sampleData) -> { ok, errors, warnings, preview: {segments:[], fileName:''} }
renderTemplate(astOrText, context) -> { segments: string[], fileName: string, warnings: [] }
```

- 词法：文本、`{{ expr }}`、`{% tag %}`、`{# comment #}`；支持 `{{-`/`-}}`/`{%-`/`-%}` 空白裁剪；识别未闭合/未知标签并报行号；
- 标签：`if`/`elif`/`else`/`endif`（嵌套）、`for x in expr`/`endfor`、`set x = expr`；`for` 仅支持一级/嵌套；`loop` 不提供；`if` 条件为真值判断；
- 表达式（Pratt/递归下降）：字面量（字符串单/双引号、数字、`true/false`/`none`）、变量、列表字面量 `[a,b]`（用于 `for`/`in`，可选但建议支持）、括号、属性/索引（限制为上下文对象字段，不允许方法调用）、一元 `not`/`-`、`and`/`or`、比较 `== != < <= > >= in`、`+` 字符串/数字拼接、过滤器 `|`；不支持函数调用、算术除/乘（除主方案未要求；`+` 仅要求）、宏/import/include/`extends`；
- 过滤器：`default(arg)`、`lower`、`upper`、`trim`、`replace(old,new)`、`int`、`string`；可链式；参数为表达式（字面量或变量）；未知过滤器/函数调用 → 校验错误；
- 上下文与安全：
  - 变量来自 `buildTemplateContext(item)`；所有**字符串变量值在传入渲染前做段安全清理**（`/ \ : * ? " < > |`、控制字符 → 空格；保留扩展名），模板字面量 `/` 才作为目录分隔符；`+` 拼接结果同样使用已清理的变量值；`replace` 若引入路径分隔符，由后续分段清理处理（分段后替换 `/` 不参与分隔；实现应在渲染器最终按模板字面量 `/` 分段，或对每个输出再清理 `/`；**推荐实现**：渲染器输出原始字符串后，先将变量值清理，再按 `/` 分段）；
  - 渲染后每段：替换非法字符 `\ / : * ? " < > |` 与控制字符为空格、合并空白、trim、去尾部 `.`、空段跳过/报错；段长 >120 字符截断（保留最后一段扩展名）；不能生成 `..`/`.`；`fileExt` 保留；
  - 未知变量：空字符串并收集 warning（每变量一次）；不报错（`default` 可用）；`{{fileExt}}` 必须出现在最后一段（以模板源/示例校验；缺失 → 错误提示可能无法被媒体服务器识别）；
  - 示例校验：`sampleData.movie`/`sampleData.tv` 覆盖标题、年份、季集、文件扩展名；校验输出必须至少两段（目录+文件），最后一段不含 `/`；空标题等错误提示；
  - `validateTemplate` 保存时执行；`renderTemplate` 只读取 AST，不执行任意代码。
- 默认模板（主方案 4.2）必须通过校验；`season`/`episode` 两位补零、`season_episode`、`season_fmt` 由 `buildTemplateContext` 预生成，模板只做展示。

### 5.3 `recognize.js`

```js
recognize({ name, relDirParts, isDirPath? }) -> {
  mediaType: 'movie'|'tv'|'unknown', title, year, season, episode, episodeEnd,
  episodeTitle: '', part, edition, variant, videoFormat, resourceType, effect,
  videoCodec, audioCodec, releaseGroup, ext, seasonFromDir, yearFromDir, confidence, reasons:[]
}
```

- 纯函数；不访问网络/文件；输入 `name` + 各级目录名（来源相对路径），按主方案第 5 章规则；输出供 TMDB/planner 使用；
- 规则细节（实现时测试驱动）：
  - 扩展名从 `name` 末尾取，小写；视频扩展名列表由 planner 过滤；
  - 年份：`(2019)`、`[2019]`、`.2019.`、`_2019_`、` 2019 ` 等；排除 `1080/2160/720/480`、`S01`、`E01`、`第01集` 等；优先标题后/括号内；多候选时取第一个合理 1900–2100；
  - 季集：`S01E01`、`S1E1`、`S01E01-E02`、`S01E01E02`、`第01季`/`第1季`（目录/文件名）、`第01集`、`EP01`、`E01`、`- 01`（动漫）、`01`（仅在 `Season XX`/`第X季` 目录或明确剧集上下文）；父目录 `Season 01`/`S01`/`第一季` 提供季；
  - 标题：优先清理发布组/站点前缀/`[...]` 标签/年份/季集/分辨率之后的文本；父目录名（如 `三体 第一季`、`流浪地球 (2019)`）用于补全标题/年份；不要用来源文件夹名或 `电影`/`电视剧`/`下载` 等通用目录作标题；
  - 版本信息：分辨率（`2160p/4K/1080p/720p/480p`）、来源（`WEB-DL/WEBRip/BluRay/REMUX/HDTV`）、编码（`x265/HEVC/H265/x264/H264/AV1`）、音频（`DDP5.1/Atmos/AAC/FLAC`）、`HDR/DV/10bit`、`edition`（`Director's Cut`、`加长版`、`Unrated` 等）、`part`（`Part1/CD1/Disc1`）、`variant`（`S00`、`特别篇`、`OVA`、`花絮`、`Extra`、`预告`）；
  - 类型判断：有季集/季目录 → tv；否则 movie；只在 `mediaTypes` 允许时保留（planner 过滤）；无法确定标题 → `mediaType: 'unknown'`/low；
  - 多集范围：`episodeStart`/`episodeEnd`；`episode` 展示范围 `01-02`；`season_episode` `S01E01-E02`；
  - 置信度：按主方案 5.1；额外规则：`low` → needs-confirm；多集合集/变体 → needs-confirm；标题 + 年份（电影）/标题 + 季 + 单集（剧集）→ high；缺年份/缺季但可确认 → medium（可执行，默认勾选）；标题/集数不可信 → low；
  - `reasons` 记录判定依据（测试/UI 调试用）；
  - `episodeTitle` 识别阶段为空；由 TMDB 集信息补全（可选）。

### 5.4 `tmdb.js`

```js
createTmdb({ getSettings, getLimits, logger, dataDir, now = () => Date.now(), request = defaultRequest }) -> {
  configure(settings),             // 设置变化时更新内部配置/limiter 参数
  testConnection(override) -> { ok, latencyMs, message, error?:{code,message} },
  search({ mediaType, query, year }) -> { results: [{id, mediaType, title, originalTitle, year, popularity}] },
  match({ mediaType, title, year, season, episode, allowNetwork=true }) -> { matched, metadata, candidates, reason },
  details({ mediaType, id, season? }) -> metadata,
  clearCache(),
  status(),
}
```

- **配置/密钥**：从 `manager.settings.metadata` 读取；`testConnection` 可用表单覆盖（`tmdbKey/tmdbBase/tmdbProxy/clear*`）但不落盘；Key 不写日志/错误文本；错误对象只传脱敏信息；
- **URL**：`tmdbBase` 规范化（去尾部 `/`；必须 `http://` 或 `https://`；默认 `https://api.themoviedb.org/3`）；请求路径 `search/movie`、`search/tv`、`movie/{id}`、`tv/{id}`、`tv/{id}/season/{n}`、`configuration`；查询参数带 `api_key`、`language`、`query`、`year`/`first_air_date_year`、`append_to_response`（仅需要的）；日志只记录 `method path`，不记录 query/key；
- **专用代理**：`tmdbProxy` 支持 `http://[user:pass@]host:port` 与 `https://...`：
  - 目标 `http://`：向代理发绝对 URI 请求（`http.request` 到代理 host:port，path 为完整 URL），带 `Proxy-Authorization: Basic`（如有）；
  - 目标 `https://`：先向代理发 `CONNECT host:443`，非 200 → 映射代理错误（407 代理认证失败等）；200 后 `tls.connect({socket, servername: host})` 再走 TLS HTTP 请求；
  - 直连：不使用代理时按目标协议直连；`http`/`https` 模块；超时 15s（可配置常量），响应上限 5MB；代理不用于 115/STRM/Emby；
  - 代理 URL 校验：scheme http/https、host 非空、port 1–65535；用户名/密码 decode 后用于 Basic；**不接受 SOCKS**，校验失败返回明确错误；
- **限流**：独立 `new RateLimiter(limits)`；每次请求前 `limiter.configure(getLimits())`（参数取全局 `config.limits` 的 `concurrency`/`minIntervalMs`/`maxPerMinute`/`cooldownMs`；不新增字段）；请求经 `limiter.run`；429 读 `Retry-After`（秒/HTTP 日期）→ `limiter.penalize(ms, 'tmdb 429')`，最多重试 2 次；5xx/超时退避重试 1–2 次；不调用 115 limiter；TMDB 冷却不影响 115；
- **搜索与匹配**：
  - 先按 `title`（来自识别）搜索；`movie`: `year` 传年份；`tv`: `first_air_date_year`；`language=zh-CN`；
  - 候选评分：规范化标题（全半角/大小写/去空格标点/中文数字？基础即可）与 `title`/`original_title`/`name`/`original_name` 的精确/包含匹配，年份匹配加分；取最高分；阈值（如精确/包含 + 年份相同），最高分与第二接近且无法区分 → `matched:false, ambiguous:true` → planner 置 needs-confirm；
  - 匹配后取详情：`movie/{id}` 或 `tv/{id}`（`append_to_response` 不需额外）；`tv/{id}/season/{season}` 取 `episode_title`（仅当有 season/episode 且需要时；失败不阻塞）；
  - 归一化 `metadata`：`title`, `original_title`, `year`（release_date/first_air_date 前 4 位）, `release_date`, `first_air_date`, `genre_ids`（由详情 `genres[].id` 得到；search 结果的 `genre_ids` 也可用）, `original_language`, `origin_country`, `production_countries`（`iso_3166_1` 数组）, `status`, `vote_average`, `type`, `tmdbid`, `imdbid`（movie `imdb_id`）, `episode_title`, `season_year`, `raw: details`（供分类点路径字段）；缺失字段不补空字符串（或空值由匹配忽略）；
  - 无 Key/关闭/请求失败：返回 `{matched:false, metadata:null, reason}`，不抛到扫描主流程；planner 走离线分类规则；
  - 缓存：`data/organize/tmdb-cache.json`，条目 `{key, value, expiresAt}`；搜索 7 天，空结果 2 小时，详情 7 天；key 含 `apiBase|language|type|query|year`（不含 Key/代理）；最多 5000 条，启动/写入时清理过期；原子写；缓存不存 key；
  - `search` 接口用于人工修正：返回精简候选（id/title/original_title/year/overview?），不返回整个 raw；
  - `testConnection`: 用 `GET configuration`（无 key 时直接返回配置错误；不请求）；记录延迟；错误分类：`invalid_key`（401/403）、`proxy_auth`（407）、`proxy_unreachable`、`timeout`、`dns`、`tls`、`api`（HTTP 状态/业务 error）、`bad_config`；消息不含 Key/代理密码；
- **依赖注入**：测试用 `request` 注入假函数或本地假 HTTP/代理服务器（不联网）；`now` 供缓存/限流测试。

### 5.5 `planner.js`

```js
const BATCH_SIZE = 20;
createPlanner({ api, index, tmdb, getSettings, getStrategy, logger, accountUid,
                now, listDirCached, resolveDir, ... }) -> {
  validateSourceFolders(cids) -> { ok, folders, errors },
  collectCandidates({ sourceFolders, settings, refreshSources, onProgress }) -> { candidates, stats, warnings },
  buildPlan({ candidates, settings, strategy, refreshSources, onProgress }) -> plan,
  recomputeItems(plan, itemIds, { settings, strategy, tmdb, ... }) -> plan,
  buildBatches(plan) -> batches,
  recomputeConflicts(plan, ...) -> plan,
}
```

- **来源校验**（保存/扫描前）：
  - `getDirInfo(cid)`（`cid==='0'` 直接拒绝：不能是根目录）；必须 `isDir`；路径段 = `paths` 过滤根名称（复用/实现 `ROOT_NAMES` 过滤，与 `transfer.js` 一致）+ `name`；绝对路径 `'/' + segments.join('/')`；
  - 拒绝路径首段为 `电影` 或 `电视剧`（等于或位于其内）；拒绝来源间相同 cid、路径相同或前缀包含（用一个路径是另一个的前缀，按段比较；注意 `/电影` 已经在前面拒绝）；
  - 允许根下任意其他文件夹（如 `/待整理`、`/下载`）；来源可嵌套在别的非保留目录；不要求来源互不包含以外的限制；
  - 返回规范 `{cid,name,path}`；错误 `{code:'source_root'|'source_media_dir'|'source_overlap'|'source_missing'|'source_not_dir', cid, path, message}`；
- **候选收集**：
  - 优先本地索引：`index.ready` 且每个来源 `index.node(sourceCid)` 存在且 `index.childrenOf` 已加载（`collectFiles` 能返回）；`collectFiles({cids})` 返回节点，计算相对路径 = `segments` 去掉来源绝对路径段；若索引部分缺失/来源未加载 → 该来源回退 API；
  - API 回退（及 `refreshSources=true`）：对每个来源递归 `api.listAll(cid)`（每目录调用；`refresh:true` 也用于刷新缓存；深度 `maxDepth`；按名称跳过 `#recycle`、`@eaDir`、`.Trash`、隐藏目录；文件用扩展名过滤；`size` 可用；`relParts` 明确）；注意根下`电影`/`电视剧` 不会出现在来源（来源不可能是根）；跳过其他保留目录？来源内如果含 `#recycle` 等跳过；目标固定根目录不相关；
  - 统计 `scanned`, `skipped` 原因；调用可取消（`AbortSignal`/`cancelRequested`）；
  - 视频扩展名：`settings.extensions`（小写）；`minSizeMB`；`excludeWords` 在 `name` / 相对路径上匹配（不区分大小写）；`sample/trailer` 按识别的 variant 规则跳过（若同一目录只有这些文件，保留为 needs-confirm? 主方案 5.1 "跳过：sample、trailer（除非无正片）"——实现：先跳过；若最终某组/来源无正片，保留为 needs-confirm 并记录；简化 v1：跳过 sample/trailer，记录 warning；测试覆盖）；
  - 去重：同一 fileId 只处理一次；多来源重叠已被禁止；
  - 上限：视频数量 > `maxItems` 且不是预览？主方案 says 超出拒绝生成执行计划并提示；v1：扫描阶段若超过 `maxItems`，不生成可执行计划，返回明确错误/plan state error（建议 400 或 plan error；见 §6）；为了允许预览，可截断? 主方案 "超出时拒绝生成执行计划并提示"；定义为：`scan` 完成时若视频数 > maxItems → 计划 `state:'failed'`，`error:{code:'too_many_items', message}`，不生成 batches/不可执行；用户调小来源或提高 maxItems；UI 显示错误。测试覆盖；
- **识别与 TMDB**：
  - 每个候选调用 `recognize`；按 `mediaTypes` 过滤（`all`/`movie`/`tv`）；unknown → low/needs-confirm；
  - TMDB 启用且 Key 存在：并发匹配（受 `tmdb` limiter 控制；实现可用 `Promise.all` 但每个请求经 limiter；限制未完成数量避免 2000 个 Promise 内存；建议 worker 池 `concurrency = global concurrency` 或固定 4）；失败记录 warning，继续离线；
  - 匹配成功：用 TMDB 标题/年份/季集/集标题覆盖识别值；分类由 `matchCategory/resolveCategory` 计算（categoryEnabled 时；无 metadata 走 `未分类` 规则）；匹配歧义/失败 → needs-confirm；TMDB 请求错误不使扫描失败；
- **目标路径**：
  - 类型一级目录：`mediaType==='movie' ? '电影' : '电视剧'`；分类目录：`category`（如果有；分类名已校验）；模板渲染：`renderTemplate(template, ctx)` 得相对段（目录/文件）；完整 `targetDirPath = '/' + [typeDir, category?, ...relativeDirSegments].filter(Boolean).join('/')`；`targetName = fileName`；模板输出不应含类型一级目录（校验提示）；
  - 手工覆盖：`targetOverridden` 时直接使用 `targetDirPath`/`targetName`（校验绝对路径必须以 `/电影/` 或 `/电视剧/` 开头，或为 `/电影`/`/电视剧` 本身？文件必须有目录；路径段清洗；不允许 `..`；`targetName` 若缺扩展名则补原 `fileExt`）；`category` 手动覆盖但未覆盖 target 时，重算 targetDirPath；`restoreAuto` 清除所有 overrides 并按策略重算；
  - 分组 `groupKey`：电影 `movie|<tmdbId>|<year>|<titleNorm>`；剧集 `tv|<tmdbId>|<year>|<season>`；同集多版本同 group；不要求 v1 按 group 批量执行（批次按目标目录/动作）；
  - 冲突检查（扫描时）：
    - 先解析根目录下 `电影`/`电视剧`：`api.listDir('0')` 一次（经全局限流）；若同名非目录存在 → 计划级阻塞错误（`error:{code:'target-root-file'}`；不生成可执行计划）；记录根目录缓存；
    - 目标路径逐级解析，只读、不建目录：`resolveTargetDir(pathSegments, {create:false})` 从根缓存查找；每遇到存在的目录，按需 `listDir` 并缓存（一次）；缺失则返回 `{cid:null, existingNames: parent list}`；若路径某段是文件 → `target-is-file`；
    - 对完整存在的目标目录，拿 `listAll` 名称集合；检查 `targetName`（视频/附件）：存在 → `target-exists`（overwrite 开启则 `overwrite:true`；否则 conflict）；检查 `sourceName`（视频/附件）在目标目录存在且与 targetName 不同 → `source-name-exists`（不自动覆盖；若阶段 0 证明自动改名安全可放开）；目标目录不存在 → 无现有冲突；但 batch 内 `sourceName` 重复/与同批 targetName 重复 → `source-name-exists`（per item; 见 §5.6）；
    - 同文件 `same-file`：目标路径对应 fileId 即源 fileId → skip；通常只可能同目录同源名；
    - 检查所需目录列表全部经 `api.listDir`/`listAll`，自动计全局限流；扫描/预览不 `mkdir`；
  - 计划状态：`ready/needs-confirm/conflict/selected` 按 §4.3；`counts`；`estimated`（批数/请求数/耗时，按 §5.6 分组与全局参数静态估算）；`batch` 可预生成用于估算但不执行；计划落盘；
- **override 重算**：
  - 校验 job 可编辑（`preview` 或 `failed`? 仅 preview；`executing` 后 409）；
  - 应用 patch：`tmdb` 选择时取详情（api 网络）覆盖 metadata/title/year/season/episode/episodeTitle/tmdbId；手动 title/year/season/episode/episodeTitle 覆盖；批量集数按 `itemIds` 顺序/`episodeRange`/`episodeOffset`；`category` 覆盖（'' 不分类）；`targetDirPath`/`targetName` 覆盖；`excluded`/`extra`/`variant`/`part`/`edition`/`videoFormat`；`restoreAuto` 重置 overrides 并按自动流程重算（可用缓存 TMDB 或重新请求）；
  - 重算该组/项的目标、分类（手动分类不重算）、模板（非手工目标）；同步 `attachments` 的 targetName（字幕按新视频主名+语言后缀；`nfo` 同名）；重新检查冲突（目标目录缓存；若新目标目录未缓存 → 列目录；可能触发 API）；更新 counts/status/selected（仅对未手动选过的项重置? 人工改后：保留已手动选择？简化：重算项默认 selected 按新状态规则；用户修改后 UI 重新勾选）；
  - `plan.version++`、`updatedAt`；保存；返回更新后的 plan（可只返回 items/counts + 完整 plan 供 UI 刷新）；
  - 重算失败（TMDB 错误）→ 400 或保持原值并返回警告？定义：TMDB 选择无效 → 400 `tmdb_item_not_found`；网络错误 → 502 `tmdb_unavailable`；不修改计划；手动文本字段仍可通过（不依赖网络）；
- **`buildBatches(plan, {now})`**（**执行时**由 executor 调用；planner 提供 helper）：
  - 先做最终冲突重检（重新列目标目录/源校验；见 executor preflight），再展开 ops（视频 + 附件）、分组、拆批（§5.6）；
  - 批次顺序：按目标目录/类型/分类/目标路径排序，保持稳定；`rename` 批与 move/copy 批分开；同目标目录 `move`/`copy` 分开；覆盖项按批内顺序；字幕 ops 跟随同目录（可同批）；
  - 估算：`batches` 数量、每个 batch 请求数（mkdir 数按缺失目录 + 1 move/copy + rename 数 + 对账等）、总请求数、按全局参数估算耗时（近似：`requests * avgInterval` 与并发；仅展示，不承诺精确）。

### 5.6 `executor.js`

```js
createExecutor({ api, index, strm, mediaProxy, getSettings, getLimits, logger, now, sleep,
                 onProgress, isPauseRequested, isCancelRequested, checkAccount }) -> {
  run(plan, { itemIds, confirmOverwrite, auto=false, onUpdate }) -> Promise<plan>,
  retry(plan, { itemIds, confirm, confirmOverwrite, onUpdate }) -> Promise<plan>,
  buildOps(plan, { itemIds }) -> { ops, batches },
}
```

**执行流程（一次 run）**

1. **冻结与校验**：`plan.state` 必须为 `preview`（或 retry 允许的终态）；`itemIds` 子集校验（存在、可执行；`conflict`/`excluded` 拒绝 400）；`overwrite` 项必须 `confirmOverwrite===true`；将 itemIds 标记 `selected=true`，其余可执行项标 `skipped`（并持久化），选中项 `status='pending'`；`state='executing'`、`phase='execute'`；`plan.version++`；写计划；若 `auto` 只选 `ready && !overwrite && !conflict`（由 manager 传 itemIds 或 executor 计算；自动不允许 needs-confirm/冲突/覆盖）；
2. **源/目标预检（对账）**：
   - 账号 `checkAccount()`：`api.userId` 与计划 `accountUid` 一致；为 0/不一致 → `error`，暂停/失败（不跨账号）；
   - 重新校验来源目录存在（`getDirInfo`/根列表缓存）；源文件仍存在：对每个选中项/附件，列源目录（`listDir` 或索引）；若源文件消失/移动 → `failed`（或 `skipped`；记录 `source-missing`，不猜）；若源父目录变化 → 同上；
   - 重新执行冲突检查（目标目录、sourceName、targetName、附件、覆盖）；若计划有效性变化（新冲突、目标已出现、覆盖被关闭）：
     - 对新增冲突：`overwrite` 关闭 → 该项 `conflict`/`skipped`，不执行；覆盖开启但未 `confirmOverwrite` → 拒绝整个执行（409/400）不执行；已确认覆盖的旧文件 ID 重新获取；
     - 计划 `signature`/`strategyHash` 与当前设置/策略不一致 → 409 `plan_stale`（不执行任何项）；
   - 生成目录清单：按 `targetDirPath` 去重，逐级排序；确保根下 `/电影`/`/电视剧` 是目录；若存在同名文件 → 失败（不覆盖）；缺失目录逐级 `mkdir`，缓存 `cid`，成功后 `index.insertDir`（如 ready）；`mkdir` 冲突（已存在）→ 重新列父目录复用；失败 → 相关项 failed；
   - 重新生成 batches（`buildBatches` 使用最新 cid/冲突）；`plan.batches` 落盘；
3. **批次循环**：
   - 每个 batch：检查 `cancelRequested` → 当前/后续 `skipped`，state `cancelled`；检查 `pauseRequested` → 持久化断点，state `paused`，停止；
   - 对 `move`/`copy` 批：先处理覆盖项：逐项 `api.remove([oldTargetId])`（回收站；`serial` 全局）；失败 → 该项 failed，不移动；记录 `oldFileId` 到结果/历史（供排查）；旧文件被回收后，后续 move 失败 → 项 failed 且 `note: old file in recycle`；
   - 批前对账：源文件仍存在、目标目录 cid 仍存在、目标目录中无新出现的 sourceName/targetName 冲突（`listDir` 一次；缓存；若发现新增冲突 → 拆批/降级逐项或标失败；参见下）；
   - 执行：
     - `move`/`copy`：调 `api.move(fileIds, targetDirCid)` 或 `api.copy(...)`，`fileIds` 为 batch 内**视频+附件** ops 的 fileId（顺序对应）；`serial` 由 API 保证；记录调用次数/耗时；
     - 阶段 0 若确认 115 批量接口有逐文件结果，按结果映射；否则（当前实现：无返回）先按成功处理，随后**对账**：列目标目录（`listAll`，必要时轮询 copy 异步，超时如 15–30s 可配置常量），对每个 op 按 `sourceName` 找目标节点；找到 → 成功；未找到 → 再去源目录查 fileId 是否仍在：仍在则未执行；不在则 `unknown`；目标目录出现多个同名？按 fileId/顺序谨慎映射，无法判定 → `unknown`；
     - 对账后：成功 op 若 `needsRename`（sourceName != targetName）→ `api.rename(targetFileId, targetName)`（逐项，`serial`）；rename 失败：若目标仍是 sourceName，标 `failed`/`partial`，记录；`rename` 后的 fileId 是否保持：阶段 0；若变化，重新列目标找 targetName；
     - `rename` 批（同目录只改名/字幕）：逐项 `api.rename(fileId, targetName)`；对账：列目标目录/源目录验证；批量 rename 不可用（`batch_rename` 仅单文件）；
     - 如果批量调用抛错（限流/超时/其它）：不盲目重试；先对账（列源/目标，确认哪些已生效）；对未生效项，若错误是限流且重试耗尽（由 `api` 内 `withRetry` 抛出）→ 任务手动 `paused-by-throttle` / 自动 `rate-limited`（记录 `lastThrottleError`，停止后续批次，保留断点；该项/批状态按对账结果）；非限流批量错误 → 降级为逐项执行（先对账确认未执行；逐项走同样逻辑，仍经全局限流）；逐项失败仅该项失败；全部失败/部分成功按结果；
     - 对账/rename 后更新结果：item 状态 `done`（视频+附件全部成功）、`partial`（视频成功，附件失败/未完成）、`failed`（视频失败）、`unknown`（无法判定）；附件失败记录；每个 op 记录 `targetFileId`（如可得）、`error`；
   - 每批后（及必要时每项后）：更新 `plan.batches/items/counts`、`updatedAt`；落盘；`onProgress`；更新索引/STRM 可延迟到终态；若 `pauseRequested`/`cancelRequested` 在批中到达：当前批完成后停止（不中断在途请求）；取消则不执行后续批；暂停保存断点（`paused`）；自动任务不自动续跑；
   - 冷却/暂停等待：批开始前/每个请求前检查 `api.limiter.snapshot().cooldownMs`；如 >0，等待（可注入 `sleep`；每 250ms 检查取消/暂停；不绕过冷却）；但实际 `api` 请求自身也会在 limiter 队列等待，因此执行器主要检查以更新 `waitingReason`；需要避免无限占用？在冷却期间暂停/取消可及时响应；继续时同样等待；
   - 限流错误分类：捕获 `isThrottleError(err)`（import 自 ratelimit）；若 `api` 的 `withRetry` 已耗尽（重试 3 次 + 冷却）→ 手动任务 `paused-by-throttle`；自动任务 `rate-limited`；保存 `lastThrottleError`（脱敏消息：不含 key；`code/message/at`）；不自动继续；其它错误（4xx/文件不存在/权限）→ 项失败，不触发冷却/不暂停整个任务；
   - 每批后可选清空目标目录缓存/重新列目录（保证对账真实）；目录创建缓存 cid 持久化；
4. **终态**：
   - 所有批完成 → 计算 counts；`state='completed'`（即使有 failed/partial？定义：`completed` 表示流程结束；`failed` 仅在任务级失败如预检/目录失败；有失败项时 `completed` + 失败计数；UI 显示失败项可重试）；无任何成功且全部失败 → `failed`；取消请求 → `cancelled`（已成功部分保留）；无法继续的限流 → `paused-by-throttle`；自动限流 → `rate-limited`；用户暂停 → `paused`；
   - 联动（§5.7/§7.4）：索引更新（逐批或终态），STRM 增量（终态异步），`mediaProxy.clearCache()`（有任何写成功时，终态）；结果写入 `linkage`；失败不改变任务终态，只记录；
   - 写历史（manager 负责或 executor 回调）；释放锁（manager）；`onUpdate` 通知；
5. **幂等/重试**：重试只处理 `failed/partial/unknown/pending`（按请求 itemIds 或全部）；对每个重试项重新预检/对账；已 `done` 的项永不重放；`partial` 中已成功视频但附件失败 → 只重试附件，不能再移动视频（若视频已 done，跳过视频 op）；需要保留附件已经成功的标记；重试时若目标已出现同名文件 → 冲突处理；覆盖旧文件不能重复删除（记录已回收的 `oldFileId`，不重复 remove；若旧文件已不存在则跳过）；
6. **自动执行**：由 manager 调 `run(plan, {auto:true, itemIds: readyNonOverwrite})`；executor 不覆盖、不处理 needs-confirm/conflict；遇到限流 → `rate-limited`；任何异常终止不自动恢复。

**批处理安全与拆批（`buildBatches` 关键规则）**

- ops = 选中视频的 video op + 其 `attachments` ops（附件按视频顺序）；`BATCH_SIZE = 20`（文件数，含附件；阶段 0 验证后可下调；不提供 UI 配置）；
- 分组键 `(action, targetDirCid)`；`rename` 单独组（逐项）；`move`/`copy` 不混批；`overwrite` 项不能与普通项混批（先覆盖批或单独；同一批允许覆盖项，但要求已 `confirmOverwrite`；v1 建议覆盖项：先单独 remove 旧文件，**逐项**执行 move/copy（batch 1），最安全；阶段 0 验证批量覆盖后再合并）；简化：**覆盖项一律单文件批（batch size 1）**；
- 批内 `sourceName` 必须唯一；且不能等于目标目录已有名称（已由冲突检查拦截）；同一批的 `sourceName` 不能等于批内任一 op 的 `targetName`（否则先 move 后 rename 前可能撞名；拆开/单文件处理）；不同批之间，后批的 `sourceName` 不能等于先批的 `targetName`（按目标目录维护“执行后名称”模拟集合；发现冲突 → 调整顺序或单文件批；仍无法解决 → 标 conflict/skip）；
- 同目标目录中，若某视频 sourceName 与同目录另一视频 targetName 冲突，或目标目录已有 sourceName（且不等于 targetName）→ 该项 `conflict`（`source-name-exists`），不进入批；用户可通过 override 改 targetName/排除；阶段 0 若确认 115 自动改名安全，可改为临时名方案，但需保持对账；
- 附件：`sourceName` 同样检查；附件目标存在 → `overwrite` 模式下可覆盖（需 confirmOverwrite），否则跳过附件 op（视频仍执行，结果 `partial`）；字幕 targetName 由视频 target 主名 + 语言后缀生成；
- 批内顺序：视频先于其附件？若同批移动，顺序无关；但 rename 在 move 后按视频/附件顺序；v1 可将附件 ops 放在同批末尾；对账按 fileId/sourceName 映射；
- 估算与实际批数可能有差异（冲突/拆批/降级），预览估算仅参考。

**目录准备**

- `ensureTargetDirs(paths)`：按绝对路径段排序（短路径先）；从根缓存/`listDir` 解析；缺失逐级 `mkdir`；遇到文件 → 报错；`mkdir` 返回 `{id,name}`；成功后更新 `targetDirCid`、缓存、`index.insertDir`（ready 时；父 cid 用实际）；并发串行（`serial` 全局）；同一执行内去重；失败记录并跳过相关项；
- 不清理空源目录、不删除源目录。

**对账/判定函数**（建议独立、可测试）：

```js
findTargetNode(api, targetDirCid, sourceName, {expectedFileId?}) -> node|null
// 列目标目录（可缓存/refresh）；按 name 匹配；若多个同名，用 fileId/顺序谨慎判定；无法判定 → ambiguous
verifyMove(api, op, targetDirCtx) -> 'moved'|'not-moved'|'unknown'
verifyCopy(api, op, targetDirCtx, {asyncPoll}) -> 'copied'|'not-copied'|'unknown'
```

- `copy` 异步：阶段 0 验证；若异步，轮询目标目录直到出现（间隔 1–2s，总超时 30s 常量）；超时 → `unknown`（不重试写入）；源仍在。
- `move` 后源 fileId 仍存在但目标出现？115 可能复制/异常；判定需谨慎；若既在源又在目标 → `unknown`（记录，不自动重复）；若目标有且源无 → 成功。
- `remove`（覆盖）：回收站删除成功与否：删除后再列目标确认旧目标消失；失败/仍在 → 不移动，项 failed；不自动重试 remove（重试需人工/重新扫描；`retry` 时若旧文件仍存在且 still overwrite 确认，可再次 remove；记录 old id）。
- 所有对账调用均经 `api`（`listDir/listAll`）→ 全局限流，计入请求数。

### 5.7 `manager.js`

```js
createOrganizeManager({ store, getApi, getLimits, getStrmConfig, getStrmBaseUrl, index, strm, mediaProxy, logger, dataDir, now, sleep, timers }) -> {
  load(), start(), close(),
  getStatus(), getPublicSettings(), getStrategy(), getPlan(jobId),
  saveSettings(patch), validateAndSaveStrategy(yaml), validateStrategy(yaml), resetStrategy(),
  scan({refreshSources}), override(jobId, patch), execute(jobId, opts), retry(jobId, opts),
  pause(jobId), resume(jobId), cancel(jobId), history(), historyDetail(id),
  testTmdb(body), searchTmdb(body), dirs(cid), nextAutoRunAt(), runAutoNow?(测试用),
  invalidatePlan(reason),
}
```

- **load()**：读 settings（`store.get('organize')` → normalize）；读自定义策略文件（不存在 → 内置默认；存在但校验失败 → 保留原文、`effective` 内置、`strategyErrors`）；读 history；读 plans（至少最新/活跃计划）；恢复状态（§4.2）；初始化 tmdb；恢复 `plan` 内存引用；不启动自动执行；`this.loaded=true`；
- **start()**：计划自动调度（`setTimeout` 到 `nextAutoRun`）；可选恢复 `paused` 计划不自动运行；登录状态检查延迟到触发时；`close()` 清 timer、标记 cancel、等待当前任务停止/abort 请求（限时，避免挂起）；由 `server.js` 的 shutdown 调用；
- **状态与公开**：`status()` 不触发 115 请求：
  - `{loaded, busy, activeJob: {jobId,state,phase,auto,counts,progress,updatedAt,pauseReason,lastThrottleError} | null, lastJob: ... | null, auto: {enabled, mode, nextRunAt, lastRunAt, lastResult}, strategy: {source, ok, effective, errors}, dependencies: {loggedIn, index: {ready,...}, strm: {configured, dir}, limits: {snapshot}}}`
  - `getPublicSettings()` 脱敏 + 是否配置；`getStrategy()` 原始 yaml + 解析 + errors（`effective` 标记）；`getPlan(jobId)` 返回计划（当前或历史 plan；限制 jobId 合法字符，防路径穿越）；
  - `dirs(cid)`：`api.listDir(cid, {limit:1150, refresh:true?})` 只返回目录 `{id,name}`；带 `cid` 校验；失败透传；不建目录；
- **saveSettings(patch)**：
  - 若存在未终态任务且 patch 含不可变字段（除 `auto` 外全部视为不可变；`overwrite` 也不可变）→ 409；
  - 合并：`sourceFolders` 若提供，调用 `planner.validateSourceFolders`（`getDirInfo` 经全局限流；空数组允许但扫描会报无来源）；`tmdbKey`/`tmdbProxy` 空保持；`clear*` 清空；`metadata` 合并；数值裁剪；`auto` 合并并同步 `schedule.enabled`；
  - 校验模板（`validateTemplate` 两个）、URL（base/proxy）、来源冲突；失败 400 `{error, details}`，不落盘；
  - 保存 `store.set('organize', settings); store.save()`；更新内存；`tmdb.configure`；比较签名 → 若计划存在且签名变化：`invalidatePlan('settings-changed')`（计划标记 `stale:true`，不允许 execute；保留预览但 UI 提示重新扫描；扫描时覆盖；override 可触发重算？简化：失效计划只读，需重新扫描；`GET /plan` 带 `stale`）；
  - 返回 `{settings: public, strategy?}`；
- **strategy**：
  - `validateAndSaveStrategy(yaml)`：长度限制（如 256KB）；`validateStrategy`；有错误 → 400 `{error:'invalid_strategy', errors}`，不覆盖旧文件；通过 → 原子写 `data/organize/category-strategy.yaml`；`effective` 更新；`strategyHash` 更新；若计划存在 → 失效；返回 `{source:'custom', effective:'custom', yaml, categories, errors:[], warnings}`；
  - `resetStrategy`：删除自定义文件（或写默认？主方案：来源标记 builtin；删除自定义，保留内置）；失效计划；返回内置；
  - `GET`：返回 `{source:'builtin'|'custom', effective:'builtin'|'custom', yaml, categories, errors, warnings}`；若自定义校验失败，`source:'custom', effective:'builtin', errors`，`categories` 为内置有效分类（或自定义解析结果？返回内置分类作为实际使用；UI 显示错误并保留原文）；
  - 启动时策略错误记录 `strategyErrors`；页面展示；
- **scan**：
  - 若有 activeJob（任何 non-terminal，含 paused）→ 409 `{error:'job_busy', jobId}`；
  - 若已有 `pending` 计划预览未执行？允许新扫描（替换预览计划？旧 plan 保留在历史?）— 为简化：新扫描前若当前计划处于 `preview`，将其标记 `superseded` 并写历史？或直接保留旧计划文件、不写历史（无执行）。主方案历史记录整理任务；v1 只把执行/自动结果写历史；新扫描覆盖 `this.currentPlan`（旧 plan 不删，prune 会清）。UI 只显示最新；定义 `scan` 创建新 jobId，旧 preview 计划留在 plans 目录，不写 history；`prune` 清理；
  - 校验设置来源（重新解析）、策略 effective、登录（`api.status`）；失败直接 400/错误；创建 plan `{state:'queued',...}`，写盘；`activeJob`；后台 `setImmediate` 执行扫描（async），不阻塞响应；返回 `{jobId}`（202）；
  - 扫描完成后：无视频/超 maxItems/根目录文件/来源无效 → `failed` + error（不执行）；否则 `preview`；`plan.stale=false`；写盘；`activeJob` 若 preview 是否释放锁？单任务互斥：preview 计划可以保留，但允许新扫描/执行？主方案 "同一时间只允许一个整理任务（扫描或执行）"；preview 不是运行中？如果 preview 占锁，用户不能重新扫描；但可执行；要重新扫描需先？定义：**preview 不占执行锁**（只保留 currentPlan；新扫描替换）；activeJob 只有 queued/scanning/executing/running/paused/paused-by-throttle 才锁；preview 不在 activeJob（`currentPlan` 单独），允许重新扫描/执行；执行时锁。这样可以重新扫描。主方案 "扫描或执行" 算任务；但扫描结束即释放；preview 是结果，不占锁。`paused` 占锁；`interrupted` 释放；`completed` 释放；`rate-limited` 释放。符合“暂停期间占用锁”。
  - 自动扫描：触发时若 activeJob/currentPlan? 自动任务应可替换旧 preview？`auto` 扫描前若存在未执行的 preview，是否覆盖？可替换（记录）；若现有活跃任务/暂停则跳过并记录 `skipped`（不写历史? 自动历史 `skipped` 可选）；若用户正在预览手动计划，自动任务是否覆盖？为避免打断用户，自动任务若存在 `currentPlan` 且非 auto/preview 未执行 → 跳过并记录 `auto-skipped`。定义简单：自动任务只在无 activeJob 且无未执行的 `currentPlan` 时执行；否则跳过并记录 `lastAutoResult:'skipped-busy'`；用户手动扫描可替换旧 preview。Dev plan mention.
  - 自动执行：scan 完成后若 `auto.mode==='execute-high-confidence'`：选择 `status==='ready' && !overwrite && !conflict` 项；无则写历史 `completed`（0 executed）；有则自动调 execute（confirm=true，confirmOverwrite=false，auto=true）；注意 `needs-confirm` 不自动执行；自动任务不覆盖；遇限流 `rate-limited`；结果写 history；`currentPlan` 保持/最新。
  - `activeJob`/`currentPlan` 简化模型：
    - `this.currentPlan`：最近一次计划（任何状态；`getPlan(jobId)` 可查计划文件/history）。
    - `this.activeJob`：运行中/暂停任务 `{jobId, state,...}`；`preview`/终态不占锁；`paused` 占锁；`interrupted` 不占（可重试/新扫描）。
    - 执行/检索状态：`getStatus` 用 `activeJob || currentPlan` 给 "最近任务" 信息；UI。
  - `execute`: 锁获取（若 activeJob 存在 → 409）；plan 从 `currentPlan`/文件读取；必须 `preview`/`stale===false`；`itemIds` 等校验；设置 `activeJob`；后台 run；返回 202；执行中 `currentPlan` 更新；终态释放 activeJob（但保留 `currentPlan`）并写 history；
  - `pause/resume/cancel`: 委托 executor/manager flags；`pause`: activeJob 必须 running/executing；设置 `pauseRequested`/返回；状态更新由 executor 在批边界写（API 返回 "pause requested" 还是等待？异步：API 立即返回 `{ok:true,state:'pausing'}`? 主方案状态没有 pausing；简单：API 返回 200 `{ok:true,state}`；executor 将在当前批后转 `paused`；UI 轮询；`pause` 若状态 scanning：不支持（409）? 允许 cancel；定义 `pause` 仅 `executing/running`；若 `paused-by-throttle` 返回 200 no-op；`resume` 仅 `paused`/`paused-by-throttle`，设置 resume 标志，后台 loop 继续（不新建 run）；注意 executor 的 run promise 在暂停时 resolve 还是保持？实现选择：executor.run 内部在暂停时保存断点并 **保持 Promise pending**？API 停在那里？更好：executor.run 在 paused-by-throttle 时 resolve（结束本次 run），resume 时 manager 调 executor.run 从断点继续（`resume` 模式）。这简化：run 返回终态或暂停态；resume 调 executor.run(plan,{resume:true,...})，从 `pending` 项/批继续，重新预检/对账；已 done 项不重放。执行次数多，但可恢复。`paused` 同样 run 返回；`resume` 获取锁并启动新 run。`pause` API 设置标志并等待 run 返回（后台），返回 200；若 run 正在进行，响应立即；轮询显示 paused。`cancel` 设置 cancel 标志；run 在批后结束 `cancelled`；若在暂停中 cancel → 直接置 cancelled，写 history，释放锁（无 run）。`resume` 恢复：若状态 paused-by-throttle/paused，获取锁；executor.run(plan,{resume:true, ...})；重新预检；不重置 selected/pending；`plan.state='executing'`；返回 202；若限流冷却未结束，run 等待。用户在暂停状态可以 cancel；`retry` 类似：仅终态/中断且无可疑 in_flight；重置失败项为 pending；获取锁；run(plan,{resume:true})；返回 202。
  - 简化执行器契约：**每次 `run` 处理从 pending 项/批次开始，遇暂停/限流/取消/终态返回**；`resume`/`retry` 都是再次 `run`。执行批次状态 `done/partial/failed/skipped`；未完成保持 `pending`；`resume` 用 `pending` 批次/项重建。这样代码更清晰；计划 `batches` 需设计成支持 resume（未执行 pending；已 done 不重放；部分完成的批：对账后重算剩余）。Dev plan state this. Ensure `run` on pause sets `paused`; `resume` calls new run. Good.
  - `retry`: allowed states `completed|failed|cancelled|interrupted|rate-limited`? For `completed` with failed/partial/unknown; reset statuses `failed|partial|unknown|pending` to `pending`; for `partial`, video already done; only attachments failed; executor retry should only process failed ops, not re-move video. Need per-op status persisted. `ops` in batches; retry builds ops for selected retryable items; for partial item, video status done, only failed attachments; for failed video, retry video and any not-done attachments. `pending` items (never executed, e.g. cancelled/rate-limited) can retry; requires `confirm`? Retry of pending unexecuted items isn't dangerous; but overwrite may be required; require `confirm:true` and `confirmOverwrite` if any overwrite; auto? `retry` manual only? API has no auto; auto never auto-retry. Define.
  - History: write summary when terminal state reached (`completed/failed/cancelled/interrupted/rate-limited`), including auto; preview no. `paused` not history yet. On `scanning` interrupted at startup: write? Could be history entry `interrupted`; yes maybe. `interrupted` recovery: write history `interrupted` (if not already), keep plan retryable. `currentPlan` uses latest; `getPlan` find file; `history` sorted desc limit.
  - `auto` scheduler:
    - `nextAutoRunAt(now)`: if !auto.enabled or no sources? return null; schedule mode:
      - daily: next occurrence of `HH:MM` local (parse `time`; validate; if now past today → tomorrow); `hours` ignored for daily.
      - interval: lastAutoRunAt? Persist `autoState`? Simpler compute from `lastAutoRunAt || load time` + `hours*3600s`; store `lastAutoRunAt` in manager? Persist in `data/organize/auto-state.json` or config? Main settings no lastRun; add `data/organize/state.json`? Could keep in memory; after restart, first run at `now + hours`? "每日默认 03:00" implies absolute; interval can be since last (persist). Add `data/organize/auto.json` `{lastRunAt,lastResult}`; dev plan add to files. Or store in history? Simpler `auto-state.json` (not in main plan 8.3; adding implementation file okay; or include in `history.json` meta). Let's specify `data/organize/auto-state.json` or derive `lastRunAt` from history latest auto job; use history for last run; no extra file. `nextRunAt`: interval = (last auto job createdAt || now) + hours; daily = next HH:MM; if `auto.enabled` and now >= due, run; after run, next computed by history updated. Use timer reschedule after each run/completion; on load compute from history; good. `hours` clamp 0.5–168? `schedule.hours` 1–168; default 24; min 30 min (0.5) per main; UI; allow 1–168 (min 0.5? integer hours; main says 间隔下限 30 分钟; use hours 0.5 step; settings default 24). Validation.
      - `schedule.time` `HH:MM` 00:00–23:59; `mode` daily/interval.
      - `start()` schedules timer `setTimeout` to next due (cap 24h? Node setTimeout max; if longer, schedule min(next, 1h) loop); on tick if auto enabled and no active/current preview? Run scan; then reschedule; avoid overlapping.
      - `runAuto()`: if activeJob or currentPlan not executed? skip; if no sources skip; create auto plan; if mode preview → scan only, state preview (currentPlan auto flag; `autoPreview`); if execute-high-confidence → after scan complete, if ready items >0 → execute with `itemIds` = ready non-overwrite; auto=true; else finish history; any limit → rate-limited; auto never overwrite/needs-confirm/conflict; error handling.
      - If auto scan produces preview, does it hold lock? no; auto preview currentPlan can be executed by user? It's a plan; user can review and execute? Yes `preview` plan from auto can be executed manually (with confirm), maybe should; fine. But auto preview won't be auto-executed later; user decides.
      - Timer in tests: inject `scheduleTimer`; or call `tickAuto(now)` directly; dev plan mention `_tickAuto(now)` for tests; avoid actual long timer tests.
- **invalidatePlan(reason)**: if current plan state `preview` maybe mark `stale: true`, `staleReason`; write; if active execution → not allowed settings change; if plan `preview` with override? invalid; UI shows. Strategy change resets; settings change; `tmdb` changes affect. `scan` creates new plan; `execute`/`override` reject stale with 409.
- **close()**: stop timer; if active run, set cancel; wait up to 5s? async; avoid unhandled rejections; `server.js` shutdown await or call; logger.

### 5.8 `store.js`

```js
createOrganizeStore({ dataDir, logger, now }) -> {
  paths..., ensure(),
  readJson(file, fallback), writeJsonAtomic(file, value), readText/writeTextAtomic,
  loadHistory(), saveHistory(list), readPlan(jobId), writePlan(plan), listPlanIds(), deletePlan(id),
  readStrategy(), writeStrategy(yaml), deleteStrategy(),
  readTmdbCache(), writeTmdbCache(obj),
  prune({keepHistory:100, keepPlans:100, maxAgeDays:30}),
}
```

- 路径固定 `data/organize`（`dataDir` 从 server 注入 `path.join(process.env.DATA_DIR || ..., 'organize')` or `dataDir` config? Existing server DATA_DIR; inspect server `dataDir` variable; summary says `process.env.DATA_DIR || path.join(__dirname,'..','data')`. Dev plan: `server.js` passes `dataDir` = existing data dir; organize store uses `<dataDir>/organize`); tests use temp dir;
- Atomic write; serialize; read errors fallback; no secrets in plans.

---

## 6. 接口契约

### 6.1 注册、权限与通用

- `backend/lib/organize/routes.js` 导出 `registerOrganizeRoutes({ ctx, add, readJson, sendJson, sendError })`；`makeRouter(ctx)` 在创建 `add` 后调用；所有路径前缀 `/api/organize`；路由匹配使用现有 `:param` 语义；
- 全部接口需登录（现有 `LOGIN_FREE` 不包含 `/api/organize`）；POST/PUT 使用现有 CSRF 检查（`createHandler` 的 `wrap`）；请求体 JSON 上限沿用 `readJson` 2MB（策略文本 256KB；计划文件响应可能 >2MB？响应无限制；计划最多 2000 项，JSON 可能数 MB；可接受；如需可压缩/分页后续；v1 完整返回）；
- 错误响应约定：`{ error: 'code', message: '中文说明', details? }`；常见 HTTP 状态：400 参数/校验、401 未登录、403 CSRF、404 不存在、409 状态冲突/任务忙/计划失效/需要确认、429? 不主动限流（由 115 层），502 TMDB 上游错误；不返回 Key/代理密码/内部堆栈；
- `ctx.organize` 未加载/不可用（如 115 未登录）：GET 仍返回状态；POST scan/execute 返回 409/400 明确提示；`api` 调用异常按 `ApiError` 信息脱敏；
- 不新增 SSE 事件；页面用 `GET /api/organize` + `GET /plan` 轮询；现有 `/api/events` 不受影响。

### 6.2 接口表

| 方法 | 路径 | 作用 | 关键入参 | 成功响应 |
| --- | --- | --- | --- | --- |
| GET | `/api/organize` | 设置/状态/流控/策略摘要 | — | `{settings, status, throttle, strategy, dependencies}` |
| POST | `/api/organize/settings` | 保存设置 | 部分 settings + `tmdbKey/tmdbProxy/clear*` | `{settings}` |
| POST | `/api/organize/tmdb/test` | 测试 TMDB 连接 | `{tmdbKey?, tmdbBase?, tmdbProxy?, clear*?}` | `{ok, latencyMs, message, error?}` |
| POST | `/api/organize/tmdb/search` | 人工搜索候选 | `{mediaType, query, year?}` | `{results:[...]}` |
| GET | `/api/organize/category-strategy` | 读取当前策略 | — | `{source, effective, yaml, categories, errors, warnings}` |
| POST | `/api/organize/category-strategy` | 保存自定义策略 | `{yaml}` | `{source:'custom', effective, yaml, categories, errors:[], warnings}` |
| POST | `/api/organize/category-strategy/validate` | 仅校验 | `{yaml}` | `{ok, errors, warnings}` |
| POST | `/api/organize/category-strategy/reset` | 恢复内置默认 | — | 同 GET（builtin） |
| GET | `/api/organize/dirs?cid=` | 云目录选择器（仅目录） | `cid`（默认 `0`） | `{cid, dirs:[{id,name}], total}` |
| POST | `/api/organize/scan` | 扫描并生成计划（异步） | `{refreshSources?:boolean}` | 202 `{jobId}` |
| GET | `/api/organize/plan/:jobId` | 计划详情 | — | `{plan, stale?, staleReason?}` |
| POST | `/api/organize/plan/:jobId/override` | 人工修正 | 见 6.3 | `{plan}` |
| POST | `/api/organize/execute` | 执行选中项（异步） | `{jobId,itemIds,confirm:true,confirmOverwrite?}` | 202 `{jobId,state}` |
| POST | `/api/organize/jobs/:id/pause` | 请求暂停（当前批后生效） | — | 200 `{ok,state}` |
| POST | `/api/organize/jobs/:id/resume` | 继续（断点/冷却） | — | 202 `{ok,state}` |
| POST | `/api/organize/jobs/:id/cancel` | 取消 | — | 200 `{ok,state}` |
| POST | `/api/organize/jobs/:id/retry` | 重试失败/未完成项 | `{itemIds?, confirm:true, confirmOverwrite?}` | 202 `{jobId,state}` |
| GET | `/api/organize/history` | 历史列表 | `limit?` | `{items:[summary]}` |
| GET | `/api/organize/history/:id` | 历史详情 | — | `{plan}`（或摘要+items） |

说明：主方案中的 `GET /api/organize` 返回设置+状态+最近任务+依赖检查，本表落实为 `settings/status/throttle/strategy/dependencies`；`history` 独立。

### 6.3 关键请求/响应

**`GET /api/organize`**

```json
{
  "settings": {
    "sourceFolders": [{"cid":"...","name":"待整理","path":"/待整理"}],
    "mode": "move", "mediaTypes": "all", "categoryEnabled": true,
    "movieTemplate": "...", "tvTemplate": "...", "overwrite": false,
    "extensions": [".mkv"], "excludeWords": ["sample"], "minSizeMB": 50, "maxDepth": 10, "maxItems": 2000,
    "metadata": {
      "tmdbEnabled": true, "tmdbKeyConfigured": true, "tmdbKeyMasked": "••••••••",
      "tmdbBase": "https://api.themoviedb.org/3",
      "tmdbProxyConfigured": false, "tmdbProxyMasked": "", "language": "zh-CN"
    },
    "auto": {"enabled": false, "mode": "preview", "schedule": {"mode":"daily","time":"03:00","hours":24,"enabled":false}}
  },
  "status": {
    "loaded": true, "busy": false,
    "activeJob": null,
    "lastJob": {"jobId":"...","state":"preview","phase":"scan","auto":false,"counts":{...},"updatedAt":0,"stale":false},
    "auto": {"enabled": false, "mode":"preview","nextRunAt":null,"lastRunAt":null,"lastResult":""},
  },
  "throttle": {
    "global": {"options":{"concurrency":2,"minIntervalMs":400,"maxPerMinute":60,"cooldownMs":30000},
               "stats":{"requests":0,"retries":0,"throttled":0,"errors":0,"cacheHits":0},
               "pending":0,"running":0,"cooldownMs":0,"windowCount":0},
    "task": {"jobId":null,"state":"preview","phase":"scan","batch":{"index":0,"total":0},
             "items":{"done":0,"total":0},"paused":false,"pauseReason":"","waitingReason":"","lastThrottleError":null,"cooldownRemainingMs":0}
  },
  "strategy": {"source":"builtin","effective":"builtin","ok":true,"errors":[]},
  "dependencies": {"loggedIn":true,"index":{"ready":false},"strm":{"configured":true},"tmdb":{"enabled":true,"keyConfigured":true}}
}
```

**`POST /api/organize/settings`**：可只传需要改的字段；`sourceFolders` 传 `[{cid}]` 或规范对象；`metadata` 可只传部分；`tmdbKey`/`tmdbProxy` 省略/`''` 保持；`clearTmdbKey:true`/`clearTmdbProxy:true` 清除；`auto` 可只传部分。示例：

```json
{
  "sourceFolders": [{"cid":"123"},{"cid":"456"}],
  "mode": "move", "overwrite": false,
  "metadata": {"tmdbEnabled": true, "tmdbKey": "xxx", "tmdbBase":"https://api.themoviedb.org/3", "tmdbProxy": "http://user:pass@192.168.1.2:7890"},
  "auto": {"enabled": true, "mode": "preview", "schedule": {"mode":"daily","time":"03:00","hours":24}}
}
```

响应 `{settings: public}`；错误：来源校验 400 `{error:'invalid_sources', details:[{code,cid,path,message}]}`；模板 400 `{error:'invalid_template', details:[{template:'movie'|'tv', errors:[{line,message}]}]}`；URL 400；任务运行中 409 `{error:'job_busy', jobId}`。

**`POST /api/organize/plan/:jobId/override`**

```json
{
  "itemIds": ["it_0001", "it_0002"],
  "patch": {
    "mediaType": "tv",
    "tmdb": {"type": "tv", "id": 12345},
    "title": "三体", "year": 2023,
    "season": 1, "episodeRange": "1-2", "episodeOffset": 0,
    "episodeTitle": "科学边界",
    "category": "国产剧",
    "targetDirPath": "/电视剧/国产剧/三体 (2023)",
    "targetName": "三体 - S01E01 - 第 01 集.mkv",
    "excluded": false, "extra": false
  },
  "restoreAuto": false
}
```

- `itemIds` 支持分组/多选；`episodeRange` 格式 `1-12` / `1,3` / `1-12,15`；也可给 `episodeStart`/`episodeStep`；按 `itemIds` 顺序分配；与显式 `episode` 冲突时 400；只对剧集有效；
- `tmdb: null` 清除 TMDB 覆盖（重算离线识别/分类）；`category: ""` 或 `null` = 不分类；字段省略 = 保持/按自动；`restoreAuto:true` 清除本题所有 override 后重算；
- 服务端重新校验路径（必须在 `/电影`/`/电视剧` 下）、文件名/分类名；重新分类/目标/冲突；更新 `attachments` 目标名；`plan.version++`；返回 `{plan, warnings?}`；错误：409 任务已开始/计划失效；400 参数；404 项不存在；502 TMDB 不可用（选择 TMDB 时）；不修改计划（原子）。

**`POST /api/organize/execute`**

```json
{ "jobId": "20261214-214500-ab12", "itemIds": ["it_0001","it_0003"], "confirm": true, "confirmOverwrite": false }
```

- `confirm` 必须 `true`；`itemIds` 非空且均为可执行项；若选中项含 `overwrite` 且 `confirmOverwrite !== true` → 400 `overwrite_not_confirmed`，不执行；若 `overwrite` 设置关闭但计划中因旧状态有 overwrite 项 → 409/400；`itemIds` 中 `conflict/excluded` → 400 `not_executable`（列出）；计划 stale → 409；任务忙 → 409；成功 202 `{jobId,state:'executing'}`，后台执行；重复 execute 进行中 → 409。

**暂停/继续/取消/重试**

- `pause`: 仅 activeJob 存在且 `state` 为 `executing`/`running`；成功 200 `{ok:true,state:'executing',pauseRequested:true}`（实际转 `paused` 在批后，轮询可见）；其他状态 409（`paused-by-throttle` 可返回 200 幂等；`paused` 幂等 200）；`scanning` 不支持 pause（409；可 cancel）。
- `resume`: 仅 `paused`/`paused-by-throttle`；获取锁；`plan.state='executing'`；启动新 run（从 pending）；202 `{ok:true,state:'executing'}`；若正在冷却，仍返回 202，执行器等待；其他 409。
- `cancel`: `activeJob` 状态 `scanning/executing/running/paused/paused-by-throttle` 可取消；设置标志；`scanning` 可在下一个目录请求后停止（或立即标记 cancelling，后台结束）；`paused` 直接转 `cancelled` 并释放锁/写历史；返回 200 `{ok:true,state}`；终端 409。
- `retry`: 仅 `state` 为 `completed/failed/cancelled/interrupted/rate-limited` 且无 activeJob；`itemIds` 省略=全部可重试项（`failed/partial/unknown/pending`；`partial` 仅失败附件）；重置对应项/附件为 `pending`，保留已完成；需 `confirm:true`；若含覆盖项且未 `confirmOverwrite` → 400；获取锁；202；若无可重试项 → 409 `nothing_to_retry`；自动任务也可手动 retry（但不会自动）；`interrupted` 先对账（executor 预检）。

### 6.4 错误码/状态码摘要

| code | HTTP | 说明 |
| --- | --- | --- |
| `invalid_sources` | 400 | 来源非法/互包含/不存在；`details` |
| `invalid_template` | 400 | 模板语法/校验失败 |
| `invalid_strategy` | 400 | YAML 校验失败；`errors[]` |
| `invalid_url` | 400 | TMDB base/proxy URL 非法 |
| `tmdb_not_configured` | 400 | 未填 Key 时调用 TMDB 测试/搜索 |
| `tmdb_unavailable` | 502 | 测试/搜索/选择 TMDB 时上游/代理错误（脱敏） |
| `job_busy` | 409 | 已有扫描/执行/暂停任务 |
| `plan_stale` | 409 | 设置/策略/模板变化，需重新扫描 |
| `invalid_state` | 409 | pause/resume/cancel 状态不允许 |
| `not_executable` | 400 | itemIds 含冲突/排除项 |
| `overwrite_not_confirmed` | 400 | 需 `confirmOverwrite:true` |
| `bad_request` | 400 | 参数缺失/格式错 |
| `not_found` | 404 | job/item 不存在 |
| `account_changed` | 409 | 执行时账号与计划不一致（暂停/失败，不跨账号） |
| `too_many_items` | 计划 error（scan 响应 200/202，plan state failed） | 视频数 > maxItems |
| `target_root_file` | 计划 error | 根目录 `电影`/`电视剧` 为文件 |
| `no_sources` | 400/计划 error | 未选来源/无视频 |

（实现时对 scan 的校验失败全部在 `POST /scan` 同步返回 400，后台扫描阶段的失败写进 plan `state:'failed'` + `error`；避免 HTTP 已返回后无法报错。）

---

## 7. 关键流程与边界

### 7.1 扫描流程（时序）

1. `POST /scan` → manager 获取锁/校验来源/`api.userId` → 创建 plan `queued` → 响应 202；
2. 后台 `planner.collectCandidates`（索引或 API，可 cancel）→ `recognize` → `mediaTypes` 过滤 → `maxItems` 检查；
3. TMDB（可选，并发受独立 limiter）→ metadata/分类/模板/目标路径；
4. 根目录/目标目录只读解析 → 冲突检查（含 `source-name-exists`）→ 状态/selected/counts/estimated；
5. 落盘 plan；`state: preview`；释放扫描锁；`currentPlan`；自动模式下按 §5.7 决定自动执行/仅预览；
6. 失败：`state: failed`、`error`；不生成可执行计划；写历史（自动任务）；手动扫描失败 plan 可显示错误；允许重新扫描。

### 7.2 执行/暂停/恢复/取消（时序）

```text
POST /execute → 校验/加锁/冻结选择 → state executing → 后台 executor.run
run: 预检对账 → ensure dirs → build batches → for each batch:
      pause? cancel? → cooldown? → 覆盖 remove → move/copy → 对账 → rename → 更新/落盘
      pauseRequested → state paused（保留 pending）→ return
      throttle exhausted → manual: paused-by-throttle / auto: rate-limited → return
      cancelRequested → 后续 skipped；state cancelled → return
   全部完成 → 联动 → terminal → history → 释放锁
POST /resume → 获取锁 → state executing → executor.run(plan,{resume:true})（仅 pending/未完成）
POST /cancel → 设置 cancel；运行中批后终止；暂停中立即 cancelled
```

- `run` 每次从 `pending` 项/批次继续；`resume`/`retry` 都启动新的 `run`；已 `done` 不重放；`partial` 只重试失败附件；`paused-by-throttle` 的 `resume` 不绕过冷却。
- 页面轮询 `GET /api/organize` + `GET /plan`；`paused` 后无后台请求。

### 7.3 覆盖/冲突/源名碰撞

- 扫描阶段默认 `overwrite=false`：目标同名 → `conflict`（不可执行）；用户开启覆盖后**重新扫描**才生成 `overwrite` 项；执行前弹二次确认（UI 列出目标路径），后端要求 `confirmOverwrite:true`；执行时**覆盖项单独成批**（v1 单文件批）：先 `api.remove([oldTargetId])`（回收站）→ 列目标确认旧文件消失 → move/copy → 对账 → rename；任何一步失败保留现场并标 failed/partial；同集其他版本不删；
- 批量 move/copy 保留源文件名：目标目录已有同名 sourceName → `source-name-exists` 冲突；阶段 0 若验证 115 自动改名可安全，再考虑放开，但必须保证对账与不误覆盖；v1 宁可标冲突让用户处理；
- 批内/批间 sourceName 与 targetName 冲突按 §5.6 模拟拆批；无法解决 → conflict；
- `overwrite` 自动任务禁用（自动只选 `!overwrite`）；手动覆盖确认是唯一入口。

### 7.4 联动

- 执行过程中/终态更新索引（按 op）：
  - move：`index.moveNodes([fileId], targetDirCid)`（若 index ready 且 node 存在），再 `index.renameNode(fileId, targetName)`（若有改名）；失败记录 `linkage.index='partial'`；
  - copy：`index.refreshDir(targetDirCid)` 后查找新节点（按 sourceName/targetName）再 `renameNode`；若索引未 ready 或刷新失败 → `linkage.index='skipped'/'failed'`，记录待刷新目录；页面提示重新同步索引；
  - 新建目录：`index.insertDir({id,name,pid,updatedAt})`；
  - rename-only：`index.renameNode`；
  - 源目录：move 后 `refreshDir(sourcePid)`/`moveNodes` 的异步刷新可能已在做；执行后对受影响源/目标目录标记；若 index 未 ready，跳过并提示；
- 终态：有任何写成功时 `mediaProxy.clearCache()`（清 sources/linkCache）；`strm.scan({baseUrl, mode:'incremental'})` 若 STRM 已配置（`config.strm.dir` / 启用）；异步执行、失败只记录 `linkage.strm='failed'` 并在页面提示；不阻塞释放锁/历史；
- Emby/Jellyfin 不自动调用；页面/历史提示重新扫描媒体库；飞牛影音刷新 STRM 即可；
- 复制模式：提醒源若在 STRM 范围会出现双份；不自动把源移出 STRM。

### 7.5 重启/中断恢复

- 启动 `load()`：恢复计划状态（§4.2）；`interrupted` 释放锁；`paused`/`paused-by-throttle` 占锁保持（用户可 resume/cancel）；`auto` 不自动恢复/重试；调度按 `auto.enabled` 重新计算下一次；
- 全局冷却不持久化（新进程从零开始）；计划中 `pending`/`in_flight`：`in_flight` 在启动恢复时转 `pending` 并标记 `needsReconcile=true`；`retry`/`resume` 前先对账（executor 预检）；已 done 不重放；
- 不自动回滚/不自动删除已完成项。

---

## 8. 全局流控落地细节（对应主方案第 9 章）

1. **唯一入口**：`planner`/`executor`/`manager` 只调用 `api` 对象的方法；不直接发 115 请求；`api.call` 内部入全局 `RateLimiter`；`serial` 写操作由现有 API 保持；
2. **请求清单**（全部自动计数）：`getDirInfo`（来源校验/重新解析）、`listDir/listAll`（扫描回源、目标解析、冲突检查、执行对账）、`mkdir`、`remove`（覆盖）、`move`、`copy`、`rename`；`getUser`/登录状态也可能触发（`api.status`）；UI 的 `GET /api/organize` 不触发 115 请求；
3. **批次**：`BATCH_SIZE=20` 文件（含附件）内部常量；覆盖项、`rename`、不安全项单独成批；批间不 sleep；速度由全局 `concurrency/minIntervalMs/maxPerMinute` 决定；无任务级令牌桶/并发池/优先级；
4. **批前冷却**：每批开始前读 `api.limiter.snapshot()`；`cooldownMs>0` → 等待（`sleep` 250ms 检查取消/暂停，不主动绕过）；但请求本身也会在 limiter 队列等待；`waitingReason='cooldown'`；
5. **限流错误**：`api` 方法内 `withRetry` 已重试 3 次并 `penalize`；exhausted 后 executor 捕获 `isThrottleError(err)`：手动任务 → `paused-by-throttle`（记录 `lastThrottleError` 脱敏、当前位置、未完成项）；自动任务 → `rate-limited`（停止、写历史、不自动恢复）；`resume` 不绕过冷却；不自动无限重试；
6. **非限流错误**：单文件 404/权限/目标冲突 → 项失败/跳过，不暂停整个任务、不触发冷却；任务继续其它项；
7. **TMDB**：独立 `RateLimiter`（`tmdb.js` 内），参数每次取 `config.limits`；不调用 `api.limiter`；429 `Retry-After` → 自己的 `penalize`；不影响 115 冷却；`test/search` 也经该 limiter（连接测试是否经 limiter？为避免用户频繁测试触发 TMDB 限流，可经；请求次数少；实现：所有 TMDB 请求统一走 limiter，包括测试；超时/5xx 退避；不重试 401/403）；
8. **资源**：扫描/执行中不并发多个批量请求（每个批一次 API 调用；move/copy 批量请求内部的请求数由 API 计数为 1？`Api115.call` 一次方法调用计 1 次；批量操作仍 1 次 HTTP，`serial`；符合全局限流；若 115 服务端按文件计风控，阶段 0 观察；批大小可降）；
9. **暂停/取消响应**：在批边界/对账/等待循环检查；不强制中断在途 HTTP（避免不确定状态）；取消后不执行后续批；暂停保留 pending；
10. **可观察**：`GET /api/organize` 的 `throttle` 字段（§6.3）；日志记录 batch 开始/结束、请求数、限流错误、暂停/继续/取消、覆盖旧文件 ID；不记录 Key/代理密码/文件内容。

---

## 9. 前端实现

### 9.1 路由与状态

- `web/app.js`：`views` 增加 `'organize'`；`gotoView('organize')` 调 `loadOrganize()`、`startOrganizePolling()`；离开时 `stopOrganizePolling()`（在 `gotoView` 顶部统一停止其它轮询前检查）；`render()` 增加 `if (state.view==='organize') return renderOrganize();`；`refreshView()` 已通过 `gotoView(state.view)` 支持；
- `state.organize` 建议：
```js
organize: {
  loaded:false, data:null, plan:null, planJobId:'', planVersion:0,
  tab:'settings',          // settings | preview | history
  picker:null,             // 来源选择器状态
  strategy:null, strategyDirty:false, strategyErrors:[],
  editingItem:null, tmdbResults:null, tmdbSearching:false,
  pollTimer:null, saving:false, busy:false, errors:{},
  strategyCollapsed:true,
}
```
- 页面顶部不依赖计划：显示「影视整理」标题、当前状态/流控条/自动任务提示；tabs：**设置 / 扫描预览 / 历史**（策略编辑器放在设置 tab 内，可折叠/独立卡片）；
- 默认进入 `settings`；扫描完成（有 `lastJob` preview 或 auto preview）时提示/切到 `preview`；用户手动点击扫描后切 preview。

### 9.2 页面区块

1. **全局限流条（所有 tab 可见）**：来自 `status/throttle.global` + `throttle.task`：
   - 在途/排队、本分钟已用（`windowCount`）/上限、冷却倒计时（`cooldownMs`，倒计时显示）；当前任务 `phase`、`batch.index/total`、`items.done/total`、`updatedAt`；暂停/继续/取消按钮；
   - `paused-by-throttle` 横幅：原因/`lastThrottleError`、冷却剩余、继续按钮（冷却结束前可点但注明会等待；或 `disabled` 直到冷却结束；主方案允许禁用或点击等待；实现：按钮可点，点击后由后端等待；显示「仍在冷却，继续后会等待」）；`rate-limited`（自动）状态提示；「去风控与限流」链接（现有 view `settings`? 现有「风控与限流」页面入口；用现有导航/滚动；可加链接到该设置区块）；不新增字段；
   - 无任务时仍显示全局快照（页面打开/轮询时）。
2. **设置 tab**：
   - 来源文件夹：chips（path/name）+「选择文件夹」按钮 + 移除；打开多选目录选择器（`GET /api/organize/dirs?cid=`；当前目录可选中为来源、点击进入子目录、面包屑/上一级；已选标记；确认回填）；提示来源限制（根/电影/电视剧/互包含；保存时校验并显示具体错误）；
   - 目标（只读）：显示“网盘根目录 / 电影、/电视剧（固定，执行时按需创建）”，无输入/选择器；
   - 整理方式：移动（默认）/复制（复制提示双份空间，若源在 STRM 范围会双份）；媒体类型 all/movie/tv；分类开关；覆盖开关（默认关；开启时弹确认说明旧文件进回收站；保存后预览仍不覆盖）；
   - 模板：电影/剧集 textarea（等宽、行数），「恢复默认」；保存时模板校验错误按行显示；变量说明折叠；
   - 过滤：扩展名（逗号分隔）、排除词、最小大小、最大深度、最大视频数；
   - TMDB：启用开关、Key（password；已配置时 placeholder 显示脱敏；输入新值覆盖；「清除 Key」按钮/勾选，保存时 `clearTmdbKey`）、API 地址、TMDB 代理（password/URL；已配置脱敏；清除）、语言（默认 zh-CN）；「测试连接」按钮（使用当前表单值；显示延迟/成功/错误；不自动保存）；
   - 自动整理：总开关、模式（仅预览 / 自动执行高置信度）、调度（每日 time / 间隔 hours）；说明自动任务不覆盖、遇限流停止、重启不恢复；`schedule.enabled` 不需要单独 UI（随总开关）；
   - 保存设置按钮（`POST /settings`；保存成功 toast + reload；错误显示）。
3. **二级分类策略卡（设置在设置 tab 内，或独立子 tab）**：
   - 源标记（内置/自定义/自定义有错误回退内置）；YAML textarea（等宽、约 15–20 行高）；导入文件（`<input type=file accept=".yaml,.yml,.txt">` FileReader 读文本填入，不自动保存）；导出（Blob 下载 `category.yaml`）；校验（`POST /validate`，显示 errors/warnings 行号）；保存（`POST`，成功更新，失败保留旧策略并显示错误）；恢复默认（确认后 POST reset）；提示匹配规则/字典说明；任务运行中只读；
   - 可折叠显示当前解析分类列表（movie/tv 顺序）。
4. **扫描预览 tab**：
   - 工具条：刷新来源扫描（`POST /scan {refreshSources:true}`）、重新扫描（false/默认）、自动预览状态；扫描中进度（阶段/来源/文件数、取消）；失败显示错误；
   - 计划摘要：来源、模式、媒体类型、视频数、就绪/待确认/冲突/排除、批次/请求/耗时估算；warnings（TMDB 失败、无正片、索引未就绪等）；stale 提示（设置/策略已变，需重新扫描）；
   - 计划列表：按目标目录/分组排序；列：勾选、源文件（相对路径/大小）、识别（媒体/标题/年份/季集/置信度）、分类（下拉/标签）、目标路径/文件名（可点修正）、冲突/状态、操作（修正/排除/恢复自动）；待确认/冲突/overwrite 默认不勾选并显著标记；支持只显示待确认/冲突筛选（可选）；“全选就绪”（只选 ready && !overwrite）、“全不选”；
   - 修正弹窗：媒体类型、TMDB 搜索（输入关键词，结果列表选择/清除 TMDB 选择）、标题/年份/季/集（单集）/集标题、批量集数（起始/范围/偏移，针对多选剧集）、分类（下拉：策略分类+不分类）、目标目录路径、目标文件名、排除/Extra、恢复自动分类/恢复自动；保存调用 override；显示错误（TMDB 不可用等）；
   - 执行按钮：`执行选中项`；弹出确认（数量/模式/源→目标/覆盖数量）；若选中项含 overwrite → 第二个确认弹窗（列出将进回收站的目标数量/路径，必须再次点击「覆盖并执行」，发送 `confirmOverwrite:true`）；取消不发请求；
   - 执行中/暂停中：显示进度、当前批、已完成/失败/部分；按钮 暂停/继续/取消；`paused-by-throttle` 横幅；完成显示结果（完成/部分/失败/跳过/未知）与联动状态；「重试失败项」（调用 retry）；「去历史」；「重新扫描」；
5. **历史 tab**：列表（时间、jobId、模式、自动/手动、状态、计数、来源、耗时）；点击查看详情（计划条目/结果/错误/联动）；「重试失败项」按钮（适用时）；分页/限制 100；空态；
6. **错误/加载/空态**：统一 toast + 内联错误；未登录提示（现有）；115 未登录/索引未就绪提示；
7. **无阻塞轮询**：轮询只更新状态/流控条和（版本变化时）计划区，不重绘设置表单/策略 textarea（避免输入丢失）；扫描/执行中设置/策略只读；`document.hidden` 时暂停轮询；`state.view!=='organize'` 停止。

### 9.3 交互细节

- 来源选择器复用 `pickSyncCloud` 风格（`/api/index/tree` 改为 `/api/organize/dirs`）；支持多选与已选集合；目录路径显示 trail；选择来源不允许 `/电影`/`/电视剧` 可在 UI 置灰/提示，最终以后端校验为准；
- 所有人工文本/路径提交前做前端轻校验（非空、非法字符），但以服务端为准；
- 覆盖二次确认只在前端弹窗 + 后端 `confirmOverwrite` 双保险；
- `esc()` 渲染所有服务端文本；错误消息避免泄露 Key；策略文本 textarea 不通过 HTML 注入；
- 移动端：设置表单单列，计划表横向滚动/卡片化；流控条/按钮纵向排列；最小宽度检查。

### 9.4 轮询与渲染

- 新增 `startOrganizePolling()`：`setInterval` 1s（有 active job 且 `state` 为 queued/scanning/executing/running/paused 时）或 5s（idle 时刷新全局流控/自动状态）；页面不可见时跳过；`stopOrganizePolling()` 清理；
- `fetchOrganize()`：`GET /api/organize`，更新 `state.organize.data`；`activeJob`/`lastJob` 的 `jobId/version/state/updatedAt` 变化 → 若需要获取计划：
  - `preview` 或 `activeJob` 时 `GET /plan/:jobId`，更新 `state.organize.plan`；
  - 扫描中可先只显示进度；完成时拉计划；
- 更新 DOM：`renderOrganizeStatus()`（流控条/状态）＋`renderOrganizePlan()`（plan 区）；设置/策略区域只在 `loadOrganize`/保存/切换 tab 时渲染；简化实现允许整页重绘**仅在不在输入焦点/非 dirty 时**；建议按分区更新；
- 计划 JSON 较大（2000 项）时渲染性能：分页/虚拟化不作为 v1 硬要求，但计划列表默认折叠分组/限制一次渲染数量（例如按组折叠/仅显示前 N 组），提供「显示全部」；测试 500/2000 项不卡死；如实现成本高，v1 先按目标目录折叠分组。

---

## 10. 开发阶段与任务拆分

> 估算按 1 名熟悉现有代码的开发者；阶段 0 与阶段 1 可部分并行（纯函数模块不依赖 115 真机）。

### 阶段 0：115 文件操作行为验证（0.5 天，最先做）

**目标**：用真实账号在临时目录验证主方案 10.1 的 9 项，产出结论并调整执行器。

任务：

- [ ] 建临时根目录（如 `/__organize_test__`）与测试文件（小视频/字幕/文本，复制/生成少量）；
- [ ] 验证 `files/move` 目标已存在同名文件：覆盖/自动改名/报错；对账可见性；
- [ ] 验证 `files/copy` 同步/异步、返回内容、同名行为、新文件 ID 获取方式；
- [ ] 验证移动/重命名后 `fileId`/`pickcode` 是否保持、旧 `/p/<fileId>` 是否可播放；
- [ ] 验证批量 `move`/`copy` 的 fileIds 上限、返回/部分成功/超时语义、耗时；批量 vs 逐项对风控的影响；
- [ ] 验证 `mkdir` 重名/已存在、`rb/delete` 批量/回收站、删除后目标消失延迟；
- [ ] 验证 429/911/990013/990023/990030 返回形态、冷却、默认全局参数 + 批大小 20 下的触发概率；
- [ ] 验证超时/返回不明确时的对账方法（源/目标 fileId 存在性）；
- [ ] 清理测试目录/文件（走回收站或删除测试目录）；
- [ ] 把结论写到本文件「阶段 0 结论」或 `docs/design/115-file-ops-findings.md`；据此更新 `BATCH_SIZE`、copy 异步轮询、冲突/降级策略。

### 阶段 1：纯后端识别与计划（2–3 天，可并行）

- [ ] `settings.js`：默认值/normalize/公开脱敏/签名 + 测试；
- [ ] `category-strategy.js` + 默认 YAML：解析/校验/匹配/边界（默认文件全部分支、错误行号）+ 测试；
- [ ] `template.js`：词法/语法/渲染/过滤/校验/安全清理 + 测试（默认模板、Jinja 子集、错误/未知变量）；
- [ ] `recognize.js`：中英文电影/剧集/动漫/版本/字幕/额外文件识别 + 置信度 + 测试；
- [ ] `tmdb.js`：直连/HTTP(S) 代理、错误分类、脱敏、缓存、独立 limiter、匹配/歧义 + 假代理/假服务器测试；
- [ ] `store.js`：原子读写/计划/历史/策略/缓存 + 测试；
- [ ] `planner.js`：来源校验/索引与 API 收集/根目录与目标解析/冲突（含 source-name-exists）/分类模板/计划生成/override 重算/估算 + 假 API 测试；
- [ ] 阶段 1 结束评审：模块接口冻结（供阶段 2/3 使用）。

### 阶段 2：执行器、管理器与接线（2–3 天）

- [ ] `executor.js`：ops/batches/目录准备/批量 move/copy/rename/对账/覆盖/降级/暂停/取消/重试/中断恢复/限流分类 + 假 API 集成测试；
- [ ] `mediaproxy.clearCache()` + 测试；
- [ ] `manager.js`：load/start/close、设置/策略、扫描/执行/任务状态、历史、自动调度、失效、单飞、联动 + 测试；
- [ ] `routes.js` 新接口 + `routes.js` 注册/导出 `readJson`；`server.js` 接线/启动恢复/关停；接口/权限/CSRF 测试；
- [ ] 假 API 集成：并发/限流/暂停/断点/重启恢复/无重复写入/覆盖回收站；
- [ ] 与现有 `index`/`strm`/`mediaproxy` 联动测试。

### 阶段 3：前端页面、调度与截图（2–3 天）

- [ ] `index.html` 导航 + `app.js` view/state/load/polling/离开清理；
- [ ] 设置卡 + 来源多选选择器 + TMDB 测试 + 覆盖开关/二次确认 + 自动调度；
- [ ] 策略编辑器（导入/导出/校验/恢复默认/错误行号）；
- [ ] 预览/计划/修正弹窗/批量集数/执行确认/流控条/暂停/继续/取消/重试/历史；
- [ ] CSS 响应式；静态检查 `node --check web/app.js`；
- [ ] mock server 数据 + Edge headless 截图（设置、预览、流控暂停/冷却、历史、策略错误）；移动端截图；
- [ ] 交互走查：表单输入不被轮询覆盖、长计划渲染、禁用态。

### 阶段 4：测试、文档、打包与真机（1 天）

- [ ] 全量 `node --test` 通过；新增测试覆盖 §11；无 flaky/临时文件残留；
- [ ] README/STRM 方案/设计文档链接/`docs/design/115-file-ops-findings.md`；changelog/i18n 2.4.0；
- [ ] `node scripts/bump.js 2.4.0 "..."`；
- [ ] `node scripts/build-fpk.js` + `verify-fpk` 9 项（确认 `backend/lib/organize/**`、默认 YAML 进包）；
- [ ] `fnpack.exe build` → `115drive_2.4.0_signed.fpk`；记录大小/MD5/SHA256；写 `dist/release-2.4.0.md`；
- [ ] 真机验收（先小样本：1 电影 + 1 剧 2 集；再批量/覆盖/暂停/限流）；反馈后决定是否推 GitHub。

**总工期估算**：约 8–10 个工作日（含阶段 0 与真机验证；不含用户等待）。

---

## 11. 测试计划

### 11.1 自动化测试（`node:test`，零依赖）

| 文件 | 覆盖重点 | 关键断言/用例 |
| --- | --- | --- |
| `organize-settings.test.js` | 默认值/normalize/脱敏/签名 | 默认关闭；sourceFolders 清洗；空 Key 保持/clear 清空；公开视图不含明文；签名变化字段；`overwrite/auto` 不影响签名；非法值裁剪 |
| `category-strategy.test.js` | YAML 解析/校验/匹配 | 用户默认文件通过；全部分类分支（动画/华语/外语；国漫/日番/纪录片/儿童/综艺/国产剧/欧美剧/日韩剧/未分类）；AND/OR/`!`/范围/缺失字段/大小写/对象归一化/点路径；无条件兜底顺序 warning；错误行号（非法结构/重复名/非法字段/范围）；空条件；无 TMDB→未分类/不建分类；关闭分类；不支持和内联报错 |
| `organize-template.test.js` | 模板 | 默认电影/剧集完整路径（`电影/华语电影/流浪地球 (2019)/...`、`电视剧/国产剧/三体 (2023)/Season 01/...`）；if/elif/else/嵌套、for/set、and/or/not/比较/in、+、过滤器链、空白控制、注释；缺失变量/未知变量 warning；非法字符/`/` 在变量中不产生越级；段长/尾点；无 fileExt 报错；未知语法/函数调用报错行号 |
| `organize-recognize.test.js` | 识别 | 电影中文/英文/年份/多版本；剧集 S01E01/第01集/EP01/动漫 - 01/季目录；S01E01-E02 合集 low→needs-confirm；版本/Part/edition/variant；剧集标题+年份；无标题/无季 low；sample/trailer/非视频；reasons/置信度 |
| `organize-tmdb.test.js` | TMDB | 假 HTTP 服务器：search/match/details/集标题；假代理：HTTP 目标经代理、HTTPS 目标 CONNECT（可用本地 TLS 或注入 request 断言 CONNECT 流程）；Key 无效 401、代理 407、超时、DNS、API 错误；错误/日志不含 Key/密码；独立 limiter 参数取 limits/429 Retry-After 冷却不影响 115；缓存 7d/空 2h、缓存键不含 Key；匹配歧义→needs-confirm；未配置/关闭→离线；脱敏 |
| `organize-planner.test.js` | 计划 | 来源校验：根/电影/电视剧/子目录/互相包含/不存在/非目录/允许 `/待整理`；索引 vs API 收集；相对路径；扩展/大小/排除/深度；根下 `/电影` 文件报错；目标路径/分类/模板整合；冲突：目标存在（默认 conflict；overwrite → overwrite ready 未选）、source-name-exists、same-file、附件冲突；`maxItems`；空视频/失败；override（TMDB/手改/批量集数/分类/目标/排除/恢复自动）重算与附件同步；估算 |
| `organize-executor.test.js` | 执行 | 假 API 内存树：move/copy/rename、mkdir 复用/新建、字幕跟随/重命名、覆盖（remove→move）、批量部分失败/无结果→对账降级、copy 异步轮询、源/目标消失/冲突、同名源名拆分/拒绝、暂停（批后）/继续（不重放）/取消、限流（911/429）→ paused-by-throttle/rate-limited、非限流失败项继续、重启 interrupted 对账重试、幂等无重复、附件失败→partial、旧文件回收失败不移动、账号变化中止；请求均经假 `api`（无直接 115） |
| `organize-manager.test.js` | 管理/调度 | 单任务互斥（扫描/执行/暂停占锁）；设置保存/校验/失效；策略保存/校验失败不覆盖/回退内置；自动预览/自动执行只选 ready 非覆盖；自动限流 rate-limited 不恢复；自动任务遇 busy 跳过；重启恢复 interrupted/paused；历史 100 淘汰；tmdb 测试/搜索；`getPublicSettings` 脱敏；任务状态/流控字段 |
| `organize-routes.test.js` | 接口 | fake ctx（organize/manager stub）：登录守卫、CSRF、各接口参数/状态码、confirm/confirmOverwrite、409 互斥/失效、策略 400、来源 400、plan 404、history 404、tmdb 400/502、dirs；响应不含 Key；`/api/limits` 白名单不变 |
| `mediaproxy` 测试（扩展） | clearCache | 缓存前/后 `_sources`/`linkCache`；返回数量；不影响 handle |
| `server`/`packaging` 测试 | 接线/打包 | server 启动/关闭调用 organize（可用 fake manager / 现有 startServer 模式）；打包包含 `backend/lib/organize/**` + 默认 YAML；manifest 版本 2.4.0（bump 后）；现有测试不回归 |

- 测试注入：planner/executor/manager 接受 `api`/`index`/`strm`/`mediaProxy`/`logger`/`now`/`sleep` 等依赖，便于假对象与确定性；假 API 实现 `listDir/listAll/getDirInfo/mkdir/rename/move/copy/remove` 与 `limiter.snapshot`，记录调用序列；假 limiter 可配置；`ApiError`/`isThrottleError` 用真实导出。
- 时间/定时器：自动调度用注入 `timers` 或 `_tickAuto(now)` 单元测试；不创建真实 24h 定时器；executor 的 `sleep` 注入。
- 临时目录：`fs.mkdtemp(os.tmpdir())`，测试后清理（Windows 文件占用重试/`test-force-exit`既有模式）；不触碰真实 `data/`。
- 回归：全量测试通过（当前 307 → 新增预计 60+）；打包测试/verify-fpk；`node --check` 前端；Edge headless 截图检查。

### 11.2 真机验收（对应主方案 12.2 的 13 项）

必须逐项执行并在交付说明记录结果：

1. 来源选择/保存（允许/拒绝边界）；
2. 小样本扫描预览（2 电影 + 1 剧 2 集 + 无法识别 + 冲突），预览不建目录；
3. 人工修正（TMDB 搜索/手改标题/集数/分类/目标路径）；
4. TMDB Key/API 地址/代理测试连接成功与失败（错误 Key、错误代理、不可达代理）；扫描失败可离线；
5. 策略导入/修改/校验/错误行号/不覆盖旧策略/恢复默认；分类随策略变化；
6. 移动执行（源消失/目标正确/一级目录创建）；复制执行（源保留/空间提示）；
7. 字幕跟随/同名/语言后缀；
8. 同名跳过；显式开启覆盖 + 二次确认 + 旧文件进回收站；取消确认不执行；同集其它版本不删；
9. 索引更新、STRM 增量（旧 `.strm` 删除/新生成）、`/p/` 302、Emby 重扫播放；
10. 重启历史/失败重试/重复扫描幂等/暂停重启保持或中断/继续不重放/全局限流新进程；
11. 自动整理仅预览 / 自动执行高置信度、不覆盖、限流停止不恢复；
12. 流控真机：整理期间播放/页面共用队列；调低全局参数速度下降；触发限流冷却/重试耗尽 `paused-by-throttle`；暂停/继续/取消；TMDB 与 115 互不影响；
13. 大目录/限流下可取消、错误可定位文件+步骤、批量部分失败/超时对账后不重复。

---

## 12. 验收与完成定义（DoD）

- 主方案 §12.1 的自动化项全部有测试覆盖并通过；§12.2 真机清单逐项有记录；
- 所有 115 请求可追溯经 `Api115`（代码审查 + 假 API 调用断言）；`ratelimit.js`/`/api/limits`/`LIMIT_FIELDS` 零改动；`/api/limits` 仍只有 7 个字段；
- 暂停/继续/取消/断点/限流/覆盖/对账/幂等在假 API 集成测试中通过；无重复移动/复制/删除；
- `mediaproxy.clearCache` 生效；STRM 增量与索引联动测试通过；Emby 302 回归不破坏；
- 配置/策略/计划/历史/缓存落盘原子、敏感信息不回显、不写日志；
- 前端设置/策略/预览/流控/历史可用；截图检查通过；长计划不卡死；
- 全量测试通过；`build-fpk` + `verify-fpk` + `fnpack` 签名成功；签名包含 `flag`/`os_min_version` 等既有校验通过；
- 文档更新（README/STRM 方案/设计/dev plan/changelog/i18n/release notes）；2.4.0 签名包交付，真机小样本验收通过；
- 未实现项明确列入后续版本，不隐性承诺。

---

## 13. 风险与未决项

| 风险 | 影响 | 对策/验证 |
| --- | --- | --- |
| 115 批量 move/copy 语义未知（异步/覆盖/部分失败/上限） | 执行器逻辑可能需调整 | 阶段 0 先验证；`BATCH_SIZE` 可下调/改逐项；`buildBatches`/对账独立可改；不盲目重试写操作 |
| 目标目录已有同名源文件（批量保留源名） | 覆盖/改名风险 | v1 标记 `source-name-exists` 冲突，不自动覆盖；阶段 0 确认安全后再放开；override 可改目标/排除 |
| 复制异步/新 fileId 获取 | 对账/索引/STRM 漏文件 | 目标目录轮询 + 对账；未确认不重试；索引 `refreshDir`；STRM 延后到终态/确认后 |
| 115 风控/限流不可预测 | 任务中断/失败 | 统一全局流控 + 批处理 + 对账；`paused-by-throttle`/`rate-limited`；不无限重试；可调全局参数；阶段 0 测默认速率与批大小 |
| 目标路径/文档与 115 实际行为不一致 | 移动后找不到/索引错 | 阶段 0 真机验证；执行后对账；失败标记可重试；不自动清理 |
| TMDB 代理/Key 配置错误、代理认证/HTTPS 隧道 | 扫描无元数据 | 测试连接分类错误；扫描降级离线；错误脱敏；独立 limiter；v1 不支持 SOCKS5 |
| 分类策略解析严格/导入失败 | 用户无法保存/误分类 | 默认文件覆盖测试；错误行号；校验失败不覆盖旧策略；回退内置并提示 |
| 模板安全/非法路径 | 越界/路径注入 | 变量清理 + 分段清理 + 固定前缀 `/电影`/`/电视剧`；禁用 `..`/绝对路径；沙箱解释器；测试 |
| 来源/目标被移动改名、账号切换 | 错放/跨账号 | 保存/扫描/执行前重新解析；`accountUid` 校验；中止并提示；计划失效 |
| 覆盖失败/旧文件进回收站 | 旧文件暂时不可见 | 明确确认/二次确认；记录旧 fileId；失败不移动；提示可网页恢复；不自动清回收站 |
| 大计划性能/UI 卡顿 | 体验 | `maxItems=2000`；后端计划 JSON 落盘；前端分组折叠/分页/限量渲染；接口压力测试；必要时后续分页 |
| 自动任务与手动任务冲突 | 互相打断 | 单任务锁；自动遇到 busy/预览跳过；不自动恢复；状态可见 |
| 重启/崩溃时 in_flight | 不确定状态 | 标 `interrupted`/`pending` + 对账后再重试；已 done 不重放；不自动恢复 |
| 配置/数据耦合 | 旧版本升级 | 新字段默认；无旧数据；`config.json` 0600；策略/计划独立目录；不迁移旧数据 |
| 测试 mock 与真实差异 | 测试通过但真机失败 | 阶段 0/真机验收清单；假 API 对 115 语义尽量模拟；真机小样本先行 |
| 依赖零新增 | 自实现 YAML/模板/代理成本 | 范围限定子集；测试驱动；阶段 0/1 先完成；不做完整 YAML/Jinja |

**未决项（阶段 0 输出决定）**：copy 异步/新 ID 获取、move 覆盖/自动改名、批量上限与部分成功语义、fileId 稳定性、回收站删除延迟、限流阈值与冷却表现；`BATCH_SIZE` 与是否允许批量覆盖项；`source-name-exists` 是否可安全放开。其余设计已定，不需要用户再次确认。

---

## 14. 交付与发布

1. 阶段 0–4 完成、全量测试通过；
2. 文档：README「影视整理」、`docs/STRM方案.md` 联动、`docs/design/media-organize.md` 链接、本文件、`docs/design/115-file-ops-findings.md`、changelog/i18n；
3. `node scripts/bump.js 2.4.0 "影视整理：...";`
4. `node scripts/build-fpk.js` → `dist/115drive_2.4.0_all.fpk`；`verify-fpk` 9 项 PASS；
5. `cd packaging/115drive; fnpack.exe build` → 复制 `115drive_2.4.0_signed.fpk`；校验 META-INF（signature/checksums/developer.crt）、manifest 2.4.0、包内含 organize 模块与默认 YAML；记录大小/MD5/SHA256；
6. 写 `dist/release-2.4.0.md`（功能、已知限制、安装验证步骤、哈希）；先交付签名包做真机小样本验收；是否推 GitHub 等用户确认；
7. 回滚：卸载/降级到 2.3.0 不影响现有配置；`data/organize/` 可保留或手动删除；无既有数据迁移。

---

## 附：开发启动顺序（建议第一周）

1. 阶段 0 真机验证（半天）→ 记录结论；
2. 阶段 1 纯模块：`category-strategy` → `template` → `recognize` → `settings/store` → `tmdb` → `planner`（测试先行/同步写）；
3. 阶段 2：`executor`（假 API）→ `manager` → `routes` → `server` 接线 → 联动；接口冻结；
4. 阶段 3：前端页面 + mock/截图；
5. 阶段 4：文档/打包/真机。

> 下一步：用户确认本开发方案后，从阶段 0 开始；阶段 0 结论会回填本文件并据此微调执行器参数（不改变整体架构与接口）。
