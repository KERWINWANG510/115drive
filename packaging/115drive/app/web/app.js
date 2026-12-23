(function () {
  'use strict';

  // 网关会 302 到带尾斜杠的地址，但也允许直接打开 /app/115drive 这种无斜杠路径。
  function detectRoot() {
    const p = location.pathname;
    if (p.endsWith('/')) return p;
    const last = p.slice(p.lastIndexOf('/') + 1);
    return last.includes('.') ? p.replace(/\/[^/]*$/, '/') : `${p}/`;
  }

  const ROOT = detectRoot();

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const enc = (value) => encodeURIComponent(String(value == null ? '' : value));

  // 全站统一的线性 SVG 图标库（Lucide 风格，线宽 1.85）
  const ICON_PATHS = {
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    folderPlus: '<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    film: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
    fileText: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    disc: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="2"/>',
    file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    play: '<polygon points="7 4 20 12 7 20 7 4"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    arrowUp: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
    arrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    hardDrive: '<line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/>',
    list: '<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/>',
    grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4Z"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    magnet: '<path d="m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15"/><path d="m5 8 4 4"/><path d="m12 15 4 4"/>',
    move: '<polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="22"/>',
    copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    bolt: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    folderOpen: '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
    pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  };

  function icon(name, cls = '') {
    const body = ICON_PATHS[name] || '';
    return `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  const state = {
    loggedIn: false,
    user: null,
    space: null,
    view: 'home',
    cid: '0',
    crumbs: [{ id: '0', name: '全部文件' }],
    files: [],
    total: 0,
    hasMore: false,
    pageSize: 100,
    selection: new Set(),
    search: '',
    searchResults: null,
    order: 'file_name',
    asc: true,
    filesView: (function () { try { return localStorage.getItem('driveFilesView') === 'grid' ? 'grid' : 'list'; } catch { return 'list'; } })(),
    offlineFilter: 'all',
    offlineData: null,
    offlineDirCid: '0',
    offlineDirPath: '全部文件',
    settingsTab: 'general',
    hostTheme: '',
    themeHostTimer: null,
    loading: false,
    version: '',
    about: null,
    shellBound: false,
    local: false,
    searchSource: '',
    junkRules: [],
    junkResult: null,
    junkSelected: new Set(),
    junkSearch: '',
    junkRuleFilter: '',
    junkScopeCids: [],
    junkScopeNames: [],
    junkRulesOpen: true,
    junkSignature: '',
    junkScannedSignature: '',
    junkScannedAt: 0,
    index: { ready: false, state: 'idle', total: 0, files: 0, dirs: 0 },
    downloads: [],
    dlFilter: 'all',
    dlSort: 'default',
    downloadStatus: null,
    // 并行下载开关刚被手动切换、还没从服务端确认回来时，轮询刷新不要覆盖它。
    multiSourceDirty: false,
    // 1.6.0：文件列表实时更新 + 当前目录自动核对。
    // indexWatch = 自动核对间隔（秒，0 = 关闭，默认 15）；watchNextAt 控制下一次核对时间。
    indexWatch: 15,
    watchNextAt: 0,
    watchBusy: false,
    watchTimer: null,
    events: null,
    sseReady: false,
    // 断线重连退避：EventSource 自己的 3 秒重试在 401/503 时会变成长时间空转。
    eventsBackoff: 3000,
    eventsTimer: null,
    pendingReload: false,
    overview: null,
    strm: null,
    strmDraft: null,
    strmDirty: false,
    strmFiltersOpen: false,
    playDraft: null,
    playDirty: false,
    playAdvOpen: false,
    playChainOpen: false,
    mediaProxy: null,
    sync: null,
    syncCid: '0',
    syncPlan: null,
    syncPoll: null,
    strmTimer: null,
    // 2.4.0 影视整理：页面状态（表单草稿不随轮询重绘；服务端数据在 org.settings/strategy/plan）
    organize: {
      loaded: false,
      loading: false,
      error: '',
      pollError: '',
      status: null,
      settings: null,
      strategy: null,
      strategyError: '',
      strategyYaml: '',
      strategyDirty: false,
      strategyResult: null,
      strategyBusy: false,
      strategySourceOpen: false,
      tab: 'settings',
      subTab: 'basic',
      settingsDirty: false,
      filterOpen: false,
      varsOpen: false,
      lastTemplateId: 'orgMovieTemplate',
      plan: null,
      planJobId: '',
      planSig: '',
      planState: '',
      planStale: false,
      planStaleReason: '',
      selected: new Set(),
      selectionTouched: false,
      sourceDraft: [],
      targetDraft: { cid: '0', name: '网盘根目录', path: '/' },
      tmdbMeta: { tmdbKeyConfigured: false, tmdbKeyMasked: '', tmdbProxyConfigured: false, tmdbProxy: '' },
      clearTmdbKey: false,
      clearTmdbProxy: false,
      tmdbTest: null,
      editingId: '',
      history: { loaded: false, loading: false, error: '', items: [], detailId: '', detail: null, detailLoading: false, detailError: '' },
      pick: null,
      pollTimer: null,
      pollToken: 0,
      pollBusy: false,
      cooldownUntil: 0,
      refreshSources: false,
      saveBusy: false,
      settingsError: '',
      settingsNotice: '',
      busyHint: '',
      scanRequestedAt: 0,
    },
  };

  // ---------------------------------------------------------------- helpers

  async function api(path, opts = {}) {
    const res = await fetch(ROOT + path.replace(/^\//, ''), {
      method: opts.method || 'GET',
      headers: {
        'X-Requested-With': '115drive',
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    });
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json().catch(() => ({})) : await res.text();
    if (!res.ok || (data && data.error)) {
      const raw = data && typeof data === 'object' ? data : {};
      // 优先 message（/api/organize 等新接口：{ error: code, message, details }）；旧接口可能只有 error 文本
      const err = new Error(raw.message || raw.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.code = raw.code || raw.error;
      err.details = raw.details;
      err.data = raw;
      err.needLogin = Boolean(raw.needLogin);
      throw err;
    }
    return data;
  }

  function fmtDuration(sec) {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  if (total < 60) return `${total} 秒`;
  const m = Math.floor(total / 60);
  const rest = total % 60;
  if (m < 60) return rest ? `${m} 分 ${rest} 秒` : `${m} 分`;
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
}

function fmtSize(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '-';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let value = n;
    while (value >= 1024 && i < units.length - 1) {
      value /= 1024;
      i++;
    }
    return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(2)} ${units[i]}`;
  }

  function fmtTime(seconds) {
    const n = Number(seconds || 0);
    if (!n) return '-';
    const d = new Date(n * 1000);
    const pad = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function esc(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function iconFor(file) {
    if (file.isDir) return { cls: 'folder', glyph: icon('folder') };
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'ts', 'm2ts', 'mpg', 'mpeg', 'rmvb'].includes(ext)) return { cls: 'video', glyph: icon('film') };
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'heic', 'tiff', 'raw'].includes(ext)) return { cls: 'image', glyph: icon('image') };
    if (['mp3', 'flac', 'wav', 'aac', 'm4a', 'ape', 'ogg'].includes(ext)) return { cls: 'audio', glyph: icon('music') };
    if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(ext)) return { cls: 'archive', glyph: icon('archive') };
    if (['iso', 'img', 'dmg'].includes(ext)) return { cls: 'iso', glyph: icon('disc') };
    if (ext === 'pdf') return { cls: 'pdf', glyph: icon('fileText') };
    if (['txt', 'md', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'epub'].includes(ext)) return { cls: 'doc', glyph: icon('doc') };
    return { cls: 'doc', glyph: icon('file') };
  }

  /** 表头排序箭头：只有当前排序列显示方向。 */
  function sortArrow(key) {
    if (state.order !== key) return '';
    return `<span class="arrow">${state.asc ? '↑' : '↓'}</span>`;
  }

  function toast(message, type = '') {
    const box = document.createElement('div');
    box.className = `toast ${type}`;
    box.textContent = message;
    $('#toasts').appendChild(box);
    setTimeout(() => box.remove(), 4200);
  }

  function handleError(err) {
    if (err && err.needLogin) {
      showLogin();
      return;
    }
    toast(err && err.message ? err.message : String(err), 'error');
  }

  // ----------------------------------------------------------------- modals

  let modalResolve = null;
  // 弹窗关闭后的清理回调（影视整理的目录选择器/行内修正表单用来清状态并刷新预览）。
  let modalOnClose = null;

  function openModal(html) {
    modalOnClose = null;
    const mask = $('#modalMask');
    const box = $('#modalBox');
    box.innerHTML = html;
    mask.classList.add('open');
    // 统一在这里绑关闭按钮：每个弹窗都可能有自己的 [data-close]，
    // 分散绑定迟早漏一个（之前规则编辑器/目录选择器的「取消」就点不动）。
    $$('[data-close]', box).forEach((button) => {
      button.addEventListener('click', () => closeModal(null));
    });
    return box;
  }

  function closeModal(result) {
    const mask = $('#modalMask');
    if (!mask) return;
    mask.classList.remove('open');
    const box = $('#modalBox');
    if (box) {
      box.innerHTML = '';
      box.classList.remove('wide');
    }
    const fn = modalResolve;
    modalResolve = null;
    const onClose = modalOnClose;
    modalOnClose = null;
    if (fn) fn(result === undefined ? null : result);
    if (onClose) {
      try { onClose(result === undefined ? null : result); } catch (err) { /* 清理失败不影响关闭 */ }
    }
  }

  function askText({ title, label, value = '', placeholder = '', confirmText = '确定' }) {
    return new Promise((resolve) => {
      const box = openModal(`
        <header><h2>${esc(title)}</h2><button class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
        <div class="body">
          <div class="field">
            <label>${esc(label)}</label>
            <input id="askInput" value="${esc(value)}" placeholder="${esc(placeholder)}" />
          </div>
        </div>
        <footer>
          <button class="btn" data-close>取消</button>
          <button class="btn primary" id="askOk">${esc(confirmText)}</button>
        </footer>`);
      modalResolve = resolve;
      const input = $('#askInput', box);
      input.focus();
      input.select();
      $('#askOk', box).addEventListener('click', () => closeModal(input.value.trim()));
      $$('[data-close]', box).forEach((b) => b.addEventListener('click', () => closeModal(null)));
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') closeModal(input.value.trim()); });
    });
  }

  function confirmDialog(title, text) {
    return new Promise((resolve) => {
      const box = openModal(`
        <header><h2>${esc(title)}</h2></header>
        <div class="body"><p>${esc(text)}</p></div>
        <footer>
          <button class="btn" id="confirmNo">取消</button>
          <button class="btn danger" id="confirmYes">确定</button>
        </footer>`);
      modalResolve = resolve;
      $('#confirmNo', box).addEventListener('click', () => closeModal(false));
      $('#confirmYes', box).addEventListener('click', () => closeModal(true));
    });
  }

  // ------------------------------------------------------------------ login

  let qrRun = 0;

  function activeLoginTab() {
    const active = $('#loginTabs button.active');
    return active ? active.dataset.mode : 'qr';
  }

  function showLogin() {
    $('#app').hidden = true;
    $('#loginMask').classList.add('open');
    if (activeLoginTab() === 'qr') startQr();
  }

  function stopQr() {
    qrRun++;
  }

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function startQr() {
    stopQr();
    const run = qrRun;
    $('#qrStatus').textContent = '正在获取二维码…';
    let token;
    try {
      token = await api('/api/login/qrcode');
    } catch (err) {
      if (run !== qrRun) return;
      $('#qrStatus').textContent = `获取二维码失败：${err.message}，3 秒后重试`;
      await delay(3000);
      if (run === qrRun) startQr();
      return;
    }
    if (run !== qrRun) return;
    $('#qrImage').src = `${ROOT}api/login/qrcode/image?uid=${encodeURIComponent(token.uid)}&t=${Date.now()}`;
    $('#qrStatus').textContent = '请用 115 手机客户端扫码';

    (async () => {
      while (run === qrRun) {
        const url = `/api/login/qrcode/status?uid=${enc(token.uid)}&time=${enc(token.time)}&sign=${enc(token.sign)}`;
        let st;
        try {
          st = await api(url);
        } catch (err) {
          if (run !== qrRun) return;
          $('#qrStatus').textContent = err.message;
          await delay(2000);
          continue;
        }
        if (run !== qrRun) return;
        if (st.state === 2 || st.loggedIn) {
          stopQr();
          $('#loginMask').classList.remove('open');
          toast('登录成功', 'ok');
          boot();
          return;
        }
        if (st.state === -1) {
          stopQr();
          $('#qrStatus').textContent = '二维码已过期，请刷新';
          return;
        }
        if (st.state === -2) {
          stopQr();
          $('#qrStatus').textContent = '已取消登录';
          return;
        }
        if (st.state === 1) $('#qrStatus').textContent = '已扫码，请在手机上确认登录';
        else $('#qrStatus').textContent = '等待扫码…';
      }
    })();
  }

  function bindLogin() {
    $$('#loginTabs button').forEach((btn) => {
      btn.addEventListener('click', () => {
        $$('#loginTabs button').forEach((b) => b.classList.toggle('active', b === btn));
        const qr = btn.dataset.mode === 'qr';
        $('#loginQr').hidden = !qr;
        $('#loginCookie').hidden = qr;
        if (qr) startQr();
        else stopQr();
      });
    });
    $('#qrReload').addEventListener('click', startQr);
    $('#cookieLogin').addEventListener('click', async () => {
      const cookie = $('#cookieInput').value.trim();
      if (!cookie) return toast('请粘贴 Cookie', 'error');
      try {
        await api('/api/login/cookie', { method: 'POST', body: { cookie } });
        $('#loginMask').classList.remove('open');
        toast('登录成功', 'ok');
        boot();
      } catch (err) {
        handleError(err);
      }
    });
  }

  // ------------------------------------------------------------------- boot

  async function boot() {
    try {
      const status = await api('/api/status');
      state.loggedIn = status.loggedIn;
      state.version = status.version || '';
      if (!status.loggedIn) {
        showLogin();
        return;
      }
      state.user = status.user;
      state.space = status.space;
      $('#app').hidden = false;
      $('#loginMask').classList.remove('open');
      renderSidebar();
      initTheme();
      bindShell();
      await loadOverview();
      loadAbout();
      startOverviewTimer();
      // 实时文件列表 + 当前目录自动核对：登录后就开始，切到别的页面会自动暂停。
      startFileEvents();
      startIndexWatch();
      loadWatchSetting();
      // 支持 ?view=files|downloads|offline|share|settings 直接落到对应页面
      const wantedDl = new URLSearchParams(location.search).get('dl');
      if (wantedDl && DL_GROUPS[wantedDl]) state.dlFilter = wantedDl;
      const wanted = new URLSearchParams(location.search).get('view');
      const views = ['home', 'files', 'offline', 'downloads', 'junk', 'playback', 'play302', 'sync', 'share', 'settings', 'organize'];
      if (wanted && views.includes(wanted)) {
        gotoView(wanted);
        // ?view=sync&new=1 直接打开新建任务弹窗（也方便截图/给用户发链接）
        if (new URLSearchParams(location.search).get('new') === '1') setTimeout(() => openSyncEditor(null), 300);
      } else {
        state.view = 'home';
        render();
      }
    } catch (err) {
      handleError(err);
    }
  }

  /** 版本号与更新说明：设置页「关于」用；拿不到也不影响其它功能。 */
  async function loadAbout() {
    try {
      const about = await api('/api/about');
      state.about = about;
      if (about && about.version) state.version = about.version;
      const versionEl = $('#aboutVersion');
      if (versionEl) versionEl.textContent = (about && about.version) || state.version || '-';
      if (state.view === 'settings') render();
    } catch {
      // 更新说明只是展示，失败就算了
    }
  }

  // 传输量统一用 GB 显示（首页统计按需求用 G 为单位）
  function fmtGB(bytes) {    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '0.00 GB';
    const gb = n / 1024 / 1024 / 1024;
    return `${gb >= 1000 ? gb.toFixed(1) : gb.toFixed(2)} GB`;
  }

  function fmtCount(value) {
    const n = Number(value) || 0;
    return n.toLocaleString('zh-CN');
  }

  function renderHome() {
    const data = state.overview || {};
    const user = data.user || state.user || {};
    const space = data.space || state.space || null;
    const offline = data.offline || null;
    const downloads = data.downloads || null;
    const index = data.index || state.index || {};
    const transfer = data.transfer || null;
    const td = (transfer && transfer.download) || { today: 0, total: 0 };
    const tu = (transfer && transfer.upload) || { today: 0, total: 0 };

    const spacePct = space && space.total ? Math.min(100, Math.round((space.used / space.total) * 100)) : 0;
    const spaceTone = spacePct >= 95 ? 'danger' : spacePct >= 80 ? 'warn' : '';
    const usage = data.spaceUsage;
    let spaceBar = '';
    let spaceLegend = '';
    if (space && space.total) {
      if (usage && Number(usage.used) > 0) {
        const w = (v) => Math.max(0, Math.min(100, (Number(v) || 0) / Number(space.total) * 100));
        const segs = [];
        if (w(usage.video) > 0) segs.push(`<span class="seg-video" style="width:${w(usage.video)}%"></span>`);
        if (w(usage.image) > 0) segs.push(`<span class="seg-image" style="width:${w(usage.image)}%"></span>`);
        if (w(usage.other) > 0) segs.push(`<span class="seg-other" style="width:${w(usage.other)}%"></span>`);
        if (!segs.length) segs.push(`<span class="seg-other" style="width:${w(usage.used)}%"></span>`);
        spaceBar = `<div class="progress segmented">${segs.join('')}</div>`;
        spaceLegend = `<div class="kpi-legend">
          ${Number(usage.video) > 0 ? `<span class="legend-item"><i class="legend-dot video"></i>影视 ${esc(fmtSize(usage.video))}</span>` : ''}
          ${Number(usage.image) > 0 ? `<span class="legend-item"><i class="legend-dot image"></i>照片 ${esc(fmtSize(usage.image))}</span>` : ''}
          ${Number(usage.other) > 0 ? `<span class="legend-item"><i class="legend-dot other"></i>其他 ${esc(fmtSize(usage.other))}</span>` : ''}
          <span class="legend-item"><i class="legend-dot free"></i>剩余 ${esc(space.remainText || fmtSize(space.remain))}</span>
        </div>`;
      } else {
        spaceBar = `<div class="progress"><span class="${spaceTone}" style="width:${spacePct}%"></span></div>`;
        spaceLegend = `<div class="kpi-legend">
          <span class="legend-item"><i class="legend-dot other"></i>已用 ${esc(space.usedText || fmtSize(space.used))}</span>
          <span class="legend-item"><i class="legend-dot free"></i>剩余 ${esc(space.remainText || fmtSize(space.remain))}</span>
        </div>`;
      }
    }

    const quotaUsed = offline ? Number(offline.used) || 0 : 0;
    const quotaTotal = offline ? Number(offline.total) || 0 : 0;
    const quotaRemain = offline ? (offline.remain !== undefined ? Number(offline.remain) || 0 : Math.max(0, quotaTotal - quotaUsed)) : 0;
    const quotaPct = quotaTotal ? Math.min(100, Math.round((quotaUsed / quotaTotal) * 100)) : 0;
    const quotaHasData = Boolean(offline && (quotaTotal || quotaRemain));

    const vipLevel = Number(user.vip) || 0;
    const vipChip = vipLevel > 0 ? `<span class="vip-badge">${vipLevel === 1 ? 'VIP' : `VIP ${vipLevel}`}</span>` : '';

    // 近 7 天趋势：后端没有历史时退化为只显示今天的值
    let days = Array.isArray(transfer && transfer.days) ? transfer.days.slice(-7) : [];
    if (!days.length) {
      const now = new Date();
      for (let i = 6; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        days.push({ day: key, download: i === 0 ? td.today : 0, upload: i === 0 ? tu.today : 0 });
      }
    }
    const peak = Math.max(1, ...days.map((d) => Math.max(Number(d.download) || 0, Number(d.upload) || 0)));
    const todayKey = days.length ? days[days.length - 1].day : '';
    const trendHtml = days.map((d, i) => {
      const dl = Number(d.download) || 0;
      const ul = Number(d.upload) || 0;
      const label = i === days.length - 1 ? '今天' : String(d.day || '').slice(5);
      return `<div class="trend-col" title="${esc(d.day || '')} 下载 ${esc(fmtGB(dl))} · 上传 ${esc(fmtGB(ul))}">
        <div class="trend-bars">
          <i class="bar-dl" style="height:${Math.max(4, Math.round((dl / peak) * 100))}%"></i>
          <i class="bar-ul" style="height:${Math.max(4, Math.round((ul / peak) * 100))}%"></i>
        </div>
        <div class="trend-day">${esc(label)}</div>
      </div>`;
    }).join('');

    const downloadDir = (downloads && downloads.dir) || '默认目录';
    const cacheDir = (downloads && downloads.cacheDir) || '默认缓存';

    $('#content').innerHTML = `
      <div class="home">
        <section class="home-hero">
          <img class="home-avatar" id="homeAvatar" alt="" src="${user.face || avatarFallback(user.userName)}" />
          <div class="home-hero-text">
            <div class="home-greet">${esc(greeting())}，${esc(user.userName || '115 用户')}</div>
            <div class="home-sub">
              <span class="mono">UID ${esc(user.userId || '—')}</span>
              ${vipChip}
              <span><span class="online-dot${index.ready ? '' : ' off'}"></span> ${index.ready ? '本地索引已就绪' : '本地索引未建立'}</span>
            </div>
          </div>
          <div class="home-hero-actions">
            <button class="btn primary" data-home="upload">${icon('upload')}上传文件</button>
            <button class="btn" data-home="offline">${icon('cloud')}离线任务</button>
            <button class="btn" data-home="files">${icon('folder')}我的文件</button>
          </div>
        </section>

        <div class="home-bento">
          <div class="card kpi kpi-big">
            <div class="kpi-head"><span>网盘空间</span><span class="chip ${spaceTone === 'danger' ? 'warn' : 'ok'}">${spacePct}% 已用</span></div>
            <div class="kpi-value">${esc((space && (space.usedText || fmtSize(space.used))) || '—')}</div>
            ${spaceBar}
            ${spaceLegend}
            <div class="kpi-sub">总容量 ${esc((space && (space.totalText || fmtSize(space.total))) || '—')} · 剩余 ${esc((space && (space.remainText || fmtSize(space.remain))) || '—')}</div>
          </div>

          <div class="card kpi">
            <div class="kpi-head"><span>离线下载配额</span><span class="chip${offline && offline.consistent ? ' ok' : ''}">${offline && offline.consistent ? `已用 ${quotaPct}%` : '可添加任务'}</span></div>
            <div class="kpi-value">${quotaHasData ? `剩余 ${quotaRemain}` : '—'}<span class="kpi-unit">${quotaHasData ? ' 个' : ''}</span></div>
            <div class="progress"><span class="ok" style="width:${offline && offline.consistent ? quotaPct : 0}%"></span></div>
            <div class="kpi-sub">${offline && offline.consistent
              ? `共 ${quotaTotal} 个 · 本月已用 ${quotaUsed} 个`
              : offline && quotaHasData
                ? `${Number(offline.taskCount) || 0} 个进行中${quotaTotal ? ` · 本月配额 ${quotaTotal}` : ''}`
                : offline && offline.unavailable ? '配额暂不可用' : '暂未获取到配额'}</div>
            <div class="kpi-foot"><button class="kpi-link" data-home="offline">添加离线任务${icon('arrowRight')}</button></div>
          </div>

          <div class="card kpi">
            <div class="kpi-head"><span>下载任务</span><span class="chip">${downloads ? `同时 ${downloads.concurrency || '-'} 个` : '—'}</span></div>
            <div class="kpi-value">${downloads ? Number(downloads.running) || 0 : '—'}<span class="kpi-unit"> 下载中</span></div>
            <div class="progress"><span style="width:${downloads && downloads.total ? Math.min(100, Math.round(((Number(downloads.running) || 0) / Math.max(1, Number(downloads.total))) * 100)) : 0}%"></span></div>
            <div class="kpi-sub">排队 ${downloads ? Number(downloads.queued) || 0 : 0} 个 · 共 ${downloads ? Number(downloads.total) || 0 : 0} 个任务</div>
            <div class="kpi-foot"><button class="kpi-link" data-home="downloads">查看下载任务${icon('arrowRight')}</button></div>
          </div>

          <div class="card kpi">
            <div class="kpi-head"><span>本地索引</span><span class="chip ${index.ready ? 'ok' : ''}">${index.ready ? '已建立' : '未建立'}</span></div>
            <div class="kpi-value">${index.ready ? fmtCount(index.total) : '—'}<span class="kpi-unit"> 项</span></div>
            <div class="progress"><span class="${index.ready ? 'ok' : ''}" style="width:${index.ready ? 100 : 0}%"></span></div>
            <div class="kpi-sub">${index.ready
              ? `上次采集 ${index.scannedAt ? new Date(index.scannedAt).toLocaleString('zh-CN') : '—'}`
              : '建立索引后浏览与搜索不再每次请求 115'}</div>
            <div class="kpi-foot"><button class="kpi-link" data-home="index">${index.ready ? '管理索引' : '建立索引'}${icon('arrowRight')}</button></div>
          </div>
        </div>

        <section class="card transfer-card">
          <div>
            <div class="trend-head"><div class="trend-title">传输流量</div><span class="chip">${esc(todayKey || '')}</span></div>
            <div class="transfer-stats">
              <div class="transfer-stat"><div class="tk"><i class="tk-dot dl"></i>今日下载</div><div class="tv">${esc(fmtGB(td.today))}</div></div>
              <div class="transfer-stat"><div class="tk"><i class="tk-dot dl"></i>累计下载</div><div class="tv">${esc(fmtGB(td.total))}</div></div>
              <div class="transfer-stat"><div class="tk"><i class="tk-dot ul"></i>今日上传</div><div class="tv">${esc(fmtGB(tu.today))}</div></div>
              <div class="transfer-stat"><div class="tk"><i class="tk-dot ul"></i>累计上传</div><div class="tv">${esc(fmtGB(tu.total))}</div></div>
            </div>
          </div>
          <div>
            <div class="trend-head"><div class="trend-title">近 7 天趋势</div><div class="trend-legend"><span>下载</span><span>上传</span></div></div>
            <div class="trend">${trendHtml}</div>
          </div>
        </section>

        <div class="quick-grid">
          <div class="card quick-card">
            <div class="quick-head">
              <div class="quick-ico violet">${icon('cloud')}</div>
              <div class="quick-title">离线下载</div>
            </div>
            <div class="quick-desc">支持 http / 磁力 / ed2k，添加后由 115 云端离线完成，再下载到 NAS。</div>
            <button class="quick-link" data-home="offline">添加离线任务${icon('arrowRight')}</button>
          </div>
          <div class="card quick-card">
            <div class="quick-head">
              <div class="quick-ico blue">${icon('hardDrive')}</div>
              <div class="quick-title">下载到 NAS</div>
            </div>
            <div class="quick-desc">
              <span class="quick-path" title="保存目录：${esc(downloadDir)}">保存：${esc(downloadDir)}</span>
              <span class="quick-path" title="缓存目录：${esc(cacheDir)}">缓存：${esc(cacheDir)}</span>
            </div>
            <button class="quick-link" data-home="settings">修改目录${icon('arrowRight')}</button>
          </div>
          <div class="card quick-card">
            <div class="quick-head">
              <div class="quick-ico amber">${icon('link')}</div>
              <div class="quick-title">分享链接</div>
            </div>
            <div class="quick-desc">浏览分享内容；登录后可把单个文件下载到本地。需要提取码时按提示填写。</div>
            <button class="quick-link" data-home="share">打开分享${icon('arrowRight')}</button>
          </div>
          <div class="card quick-card">
            <div class="quick-head">
              <div class="quick-ico green">${icon('shield')}</div>
              <div class="quick-title">风控保护</div>
            </div>
            <div class="quick-desc">默认并发 2、间隔 400ms、每分钟 60 次，索引扫描再套一层更慢的限流。</div>
            <button class="quick-link" data-home="settings">调整限流${icon('arrowRight')}</button>
          </div>
        </div>
      </div>`;
  }

  function greeting() {
    const hour = new Date().getHours();
    if (hour < 6) return '夜深了';
    if (hour < 11) return '早上好';
    if (hour < 13) return '中午好';
    if (hour < 18) return '下午好';
    return '晚上好';
  }

  function gotoView(view) {
    if (view !== 'organize') stopOrganizePolling();
    if (state.view === 'playback' && view !== 'playback') {
      state.strmDirty = false;
      state.strmDraft = null;
    }
    if (view === 'play302') {
      state.playDirty = false;
      state.playDraft = null;
    }
    state.selection.clear();
    state.search = '';
    state.searchResults = null;
    if (view === 'home') {
      stopDownloadPolling();
      state.view = 'home';
      render();
      loadOverview();
      return;
    }
    if (view === 'files') {
      stopDownloadPolling();
      loadFiles(state.cid);
      return;
    }
    state.view = view;
    if (view === 'downloads') {
      render();
      loadDownloads();
      startDownloadPolling();
      return;
    }
    stopDownloadPolling();
    stopSyncPolling();
    render();
    if (view === 'playback' || view === 'play302') {
      loadStrm();
      return;
    }
    if (view === 'sync') {
      stopDownloadPolling();
      stopSyncPolling();
      loadSync().then(() => {
        refreshSyncView();
        startSyncPolling();
      });
      return;
    }
    if (view === 'settings' && typeof loadLimits === 'function') loadLimits();
    if (view === 'junk') {
      // 先等规则加载完：scanJunk 依赖 state.junkRules，否则会提示“至少启用一条规则”
      loadJunkRules().then(() => {
        if (new URLSearchParams(location.search).get('scan') === '1') scanJunk();
      });
    }
    if (view === 'organize') {
      loadOrganize();
      startOrganizePolling();
    }
  }


  // ------------------------------------------------------------- 首页状态栏

  let overviewTimer = null;

  // 115 不一定会返回头像：用首字做一个占位，避免状态栏出现空白圆圈。
  function avatarFallback(name) {
    const ch = String(name || '?').trim().slice(0, 1) || '?';
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60">` +
      `<rect width="60" height="60" rx="30" fill="#eef1f5"/>` +
      `<text x="30" y="39" font-size="26" font-family="sans-serif" fill="#5b6470" text-anchor="middle">${esc(ch)}</text>` +
      `</svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  // ------------------------------------------------------------ 外壳 / 主题

  const THEME_PREF_KEY = 'driveThemePref';

  function themePref() {
    try {
      const value = localStorage.getItem(THEME_PREF_KEY);
      return value === 'dark' || value === 'light' ? value : 'auto';
    } catch {
      return 'auto';
    }
  }

  function resolvedTheme() {
    const pref = themePref();
    if (pref === 'dark' || pref === 'light') return pref;
    if (state.hostTheme === 'dark' || state.hostTheme === 'light') return state.hostTheme;
    try {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  }

  function applyTheme() {
    const next = resolvedTheme();
    document.documentElement.dataset.theme = next;
    const btn = $('#themeBtn');
    if (btn) {
      const pref = themePref();
      const prefText = pref === 'auto' ? '跟随系统' : pref === 'dark' ? '暗模式' : '亮模式';
      btn.title = `主题：${prefText}（当前${next === 'dark' ? '暗色' : '亮色'}）`;
      btn.setAttribute('aria-label', btn.title);
    }
    syncThemeOptions();
  }

  function themeOptionHtml(value, label) {
    const pref = themePref();
    const active = pref === value;
    const cells = '<i></i>'.repeat(18);
    return `<button type="button" class="theme-option${active ? ' active' : ''}" data-theme-choice="${value}" role="radio" aria-checked="${active ? 'true' : 'false'}">
      <div class="theme-thumb ${value}" aria-hidden="true">
        <div class="tt-side tt-light"><div class="tt-bar"></div><div class="tt-grid">${cells}</div></div>
        <div class="tt-side tt-dark"><div class="tt-bar"></div><div class="tt-grid">${cells}</div></div>
      </div>
      <div class="theme-option-label">${label}</div>
      <span class="theme-radio" aria-hidden="true"></span>
    </button>`;
  }

  function themeOptionsHtml() {
    return `${themeOptionHtml('auto', '跟随系统')}${themeOptionHtml('light', '亮模式')}${themeOptionHtml('dark', '暗模式')}`;
  }

  function ensureThemePopOptions() {
    const box = $('#themePopOptions');
    if (box && !box.childElementCount) box.innerHTML = themeOptionsHtml();
  }

  function syncThemeOptions() {
    const pref = themePref();
    $$('[data-theme-choice]').forEach((btn) => {
      const active = btn.dataset.themeChoice === pref;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }

  function closeThemePop() {
    const pop = $('#themePop');
    if (pop && !pop.hidden) pop.hidden = true;
    const btn = $('#themeBtn');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function setThemePref(pref) {
    const next = pref === 'light' || pref === 'dark' ? pref : 'auto';
    try {
      if (next === 'auto') localStorage.removeItem(THEME_PREF_KEY);
      else localStorage.setItem(THEME_PREF_KEY, next);
    } catch {}
    applyTheme();
    toast(next === 'auto' ? '主题：跟随系统' : next === 'dark' ? '主题：暗模式' : '主题：亮模式', 'info');
  }

  function toggleTheme() {
    const pop = $('#themePop');
    if (!pop) return;
    ensureThemePopOptions();
    const open = pop.hidden;
    pop.hidden = !open;
    const btn = $('#themeBtn');
    if (btn) btn.setAttribute('aria-expanded', String(open));
    syncThemeOptions();
  }

  function normalizeHostTheme(cfg) {
    if (!cfg || typeof cfg !== 'object') return '';
    const raw = cfg.theme ?? cfg.nightMode ?? (cfg.os && cfg.os.theme) ?? (cfg.host && cfg.host.theme);
    if (raw === true || raw === 1) return 'dark';
    if (raw === false || raw === 0) return 'light';
    const text = String(raw || '').toLowerCase();
    if (['dark', 'night', 'black', 'dim'].includes(text)) return 'dark';
    if (['light', 'day', 'white'].includes(text)) return 'light';
    return '';
  }

  /** 读取飞牛宿主（桌面/应用中心窗口）的当前主题；独立浏览器返回空字符串。 */
  async function detectHostTheme() {
    if (typeof window === 'undefined' || window.parent === window) return '';
    try {
      const sdk = await loadHostSdk();
      if (!sdk) return '';
      let cfg = null;
      if (typeof sdk.getPlatformConfig === 'function') {
        cfg = await Promise.race([
          sdk.getPlatformConfig().catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
      }
      if (!cfg && typeof sdk.getHostSnapshot === 'function') {
        cfg = await Promise.race([
          sdk.getHostSnapshot().then((snap) => (snap && (snap.host || snap)) || null).catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
      }
      return normalizeHostTheme(cfg);
    } catch {
      return '';
    }
  }

  function initTheme() {
    state.hostTheme = state.hostTheme === 'dark' || state.hostTheme === 'light' ? state.hostTheme : '';
    applyTheme();
    try {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => { if (themePref() === 'auto') applyTheme(); };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
      else if (mq.addListener) mq.addListener(onChange);
    } catch {}
    const syncHost = async () => {
      const hostTheme = await detectHostTheme();
      if (!hostTheme) return;
      if (state.hostTheme !== hostTheme) {
        state.hostTheme = hostTheme;
        if (themePref() === 'auto') applyTheme();
      }
    };
    syncHost();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) syncHost(); });
    window.addEventListener('focus', () => syncHost());
    if (!state.themeHostTimer) {
      state.themeHostTimer = setInterval(() => { if (!document.hidden) syncHost(); }, 8000);
    }
  }

  function openDrawer() {
    const sidebar = $('#sidebar');
    const mask = $('#navMask');
    if (sidebar) sidebar.classList.add('open');
    if (mask) mask.classList.add('open');
  }

  function closeDrawer() {
    const sidebar = $('#sidebar');
    const mask = $('#navMask');
    if (sidebar) sidebar.classList.remove('open');
    if (mask) mask.classList.remove('open');
  }

  function renderSidebar() {
    const data = state.overview || {};
    const user = data.user || state.user || {};
    const space = data.space || state.space || null;
    const name = user.userName || '115 用户';
    const label = $('#userLabel');
    if (label) label.textContent = name;
    const uname = $('#sideUserName');
    if (uname) uname.textContent = name;
    const uid = $('#sideUserUid');
    if (uid) uid.textContent = `UID ${user.userId || '—'}`;
    const avatar = $('#sideAvatar');
    if (avatar) avatar.src = user.face || avatarFallback(name);
    const vip = $('#sideVip');
    if (vip) {
      const level = Number(user.vip) || 0;
      vip.hidden = level <= 0;
      vip.textContent = level === 1 ? 'VIP' : `VIP ${level}`;
    }
    const pct = space && space.total ? Math.min(100, Math.round((space.used / space.total) * 100)) : 0;
    const pctEl = $('#sideStoragePct');
    if (pctEl) pctEl.textContent = space && space.total ? `${pct}%` : '—';
    const bar = $('#sideStorageBar');
    if (bar) {
      bar.style.width = `${pct}%`;
      bar.className = pct >= 95 ? 'danger' : pct >= 80 ? 'warn' : '';
    }
    const text = $('#sideStorageText');
    if (text) {
      text.textContent = space && space.total
        ? `已用 ${space.usedText || fmtSize(space.used)} / ${space.totalText || fmtSize(space.total)}`
        : '容量信息暂不可用';
    }
  }

  async function loadOverview() {
    try {
      const data = await api('/api/overview');
      state.overview = data;
      if (data && data.user) state.user = Object.assign({}, state.user || {}, data.user);
      if (data && data.space) state.space = data.space;
      renderSidebar();
      if (state.view === 'home') renderHome();
    } catch (err) {
      if (err && err.needLogin) return;
      // 状态栏是辅助信息，网络抖动不打扰用户。
      console.warn('overview failed', err && err.message);
    }
  }


  function startOverviewTimer() {
    stopOverviewTimer();
    overviewTimer = setInterval(() => {
      if (document.hidden) return;
      loadOverview();
    }, 60000);
  }

  function stopOverviewTimer() {
    if (overviewTimer) clearInterval(overviewTimer);
    overviewTimer = null;
  }

  // ------------------------------------------------------------------ files

  let filesSeq = 0;

  async function loadFiles(cid, { append = false, preserve = false } = {}) {
    const seq = ++filesSeq;
    state.view = 'files';
    // preserve：后台自动刷新（SSE / 自动核对）用，别把用户正在勾选的多选清掉。
    if (!append && !preserve) {
      state.search = '';
      state.searchResults = null;
      state.selection.clear();
    }
    state.loading = true;
    render();
    const offset = append ? state.files.length : 0;
    try {
      const page = await api(
        `/api/index/tree?cid=${enc(cid)}&order=${enc(state.order)}&asc=${state.asc ? 1 : 0}&offset=${offset}&limit=${state.pageSize}`
      );
      if (seq !== filesSeq) return;
      state.local = page.source === 'index';
      state.cid = page.cid || cid;
      state.files = append ? state.files.concat(page.files) : page.files;
      state.total = Number(page.total) || state.files.length;
      state.hasMore = state.files.length < state.total;
      if (preserve && !append) {
        // 文件被删/移走后，勾选集合里可能留下已经不在列表里的 id。
        const alive = new Set(state.files.map((file) => String(file.id)));
        for (const id of [...state.selection]) if (!alive.has(String(id))) state.selection.delete(id);
      }
      if (!append) {
        // 索引里有完整路径（含根节点），直接用；否则回源查一次目录信息。
        if (Array.isArray(page.path) && page.path.length) {
          state.crumbs = page.path.map((p) => ({ id: String(p.id), name: p.name }));
        } else if (cid !== '0') {
          const info = await api(`/api/dir/${enc(cid)}`).catch(() => null);
          if (seq !== filesSeq) return;
          state.crumbs = info && info.paths && info.paths.length
            ? [{ id: '0', name: '全部文件' }, ...info.paths]
            : [{ id: '0', name: '全部文件' }];
          if (state.crumbs[state.crumbs.length - 1].id !== String(cid)) {
            state.crumbs.push({ id: String(cid), name: info ? info.name : cid });
          }
        } else {
          state.crumbs = [{ id: '0', name: '全部文件' }];
        }
      }
    } catch (err) {
      if (seq === filesSeq) handleError(err);
    } finally {
      if (seq === filesSeq) {
        state.loading = false;
        render();
        // 加载期间又收到推送：等这次渲染完再补一次，避免错过变化。
        // 但用户可能已经切到别的页面了：只在还停在文件页时补，别把人拉回来。
        if (state.pendingReload) {
          state.pendingReload = false;
          if (state.view === 'files' && !state.search) loadFiles(state.cid, { preserve: true });
        }
      }
    }
  }

  function loadMore() {
    if (!state.hasMore || state.loading) return;
    loadFiles(state.cid, { append: true });
  }

  /** 对比当前目录：本地索引有几项、云端有几项；缺了就先回源补齐再刷新页面。 */
  async function verifyDir() {
    const cid = state.cid;
    try {
      const data = await api(`/api/index/check?cid=${enc(cid)}`);
      const local = Number(data.local) || 0;
      const cloud = Number(data.cloud) || 0;
      if (!cloud && !local) return toast('本地和云端都是 0 项（空目录）', 'info');
      if (cloud > local) {
        toast(`本地 ${local} 项 / 云端 ${cloud} 项，正在补齐这个目录…`, 'info');
        await api('/api/index/refresh', { method: 'POST', body: { cid } }).catch(() => null);
        return loadFiles(cid);
      }
      if (local > cloud) {
        toast(`本地 ${local} 项比云端 ${cloud} 项多（云端有文件被删了），点「刷新」可对齐`, 'info');
        return undefined;
      }
      return toast(`一致：本地和云端都是 ${cloud} 项`, 'ok');
    } catch (err) {
      return handleError(err);
    }
  }

  /**
   * 顶部刷新按钮：刷新当前页面，不切回文件页。
   * 以前这里直接调 refreshCurrent()，在首页/下载/同步等页面点刷新会被 loadFiles
   * 带回文件页，看起来像“刷新回到首页”。
   */
  function refreshView() {
    if (!state.loggedIn) return;
    if (state.view === 'files') return refreshCurrent();
    if (state.view === 'home') return loadOverview();
    if (state.view === 'organize') {
      loadOrganize({ forceStrategy: true });
      startOrganizePolling();
      return;
    }
    // 其它页面重新进入当前 view：各页自己的 loader 会重新拉数据。
    return gotoView(state.view);
  }

  // ==================================================================
  // 2.4.0 影视整理（media organize）
  // 页面职责：设置（设置/分类策略/自动整理）、扫描预览（人工修正/执行）、
  // 历史记录；轮询只更新状态条与计划区，不重绘正在编辑的设置表单。
  // ==================================================================

  const ORG_TABS = [
    { id: 'settings', label: '设置' },
    { id: 'preview', label: '扫描预览' },
    { id: 'history', label: '历史' },
  ];

  const ORG_SUBTABS = [
    { id: 'basic', label: '基础与过滤' },
    { id: 'tmdb', label: 'TMDB 与自动整理' },
    { id: 'templates', label: '命名模板' },
    { id: 'strategy', label: '二级分类策略' },
  ];

  // 模板可用变量（与 backend/lib/organize/template.js buildTemplateContext 对应）。
  const ORG_TEMPLATE_VARS = [
    ['{{title}}', '片名（电影 / 剧集名）'],
    ['{{original_title}}', '原始标题'],
    ['{{year}}', '年份'],
    ['{{title_year}}', '片名 (年份)'],
    ['{{type}}', '类型（电影 / 电视剧）'],
    ['{{category}}', '分类名'],
    ['{{season}}', '季号（两位，如 01）'],
    ['{{season_fmt}}', '季号（如 S01）'],
    ['{{season_episode}}', '季集编号（如 S01E02）'],
    ['{{episode}}', '集号（两位，如 02）'],
    ['{{episode_title}}', '分集标题'],
    ['{{part}}', '分段（Part1 等）'],
    ['{{edition}}', '版本（导演剪辑版等）'],
    ['{{variant}}', '版本变体'],
    ['{{videoFormat}}', '分辨率（2160p / 1080p）'],
    ['{{resourceType}}', '片源（BluRay / WEB-DL）'],
    ['{{effect}}', '特效标记（HDR / DV）'],
    ['{{videoCodec}}', '视频编码（x265 / H.264）'],
    ['{{audioCodec}}', '音频编码'],
    ['{{releaseGroup}}', '发布组'],
    ['{{tmdbid}}', 'TMDB ID'],
    ['{{imdbid}}', 'IMDb ID'],
    ['{{fileExt}}', '扩展名（含点，如 .mkv）'],
  ];
  const ORG_COMMON_VARS = ['{{title}}', '{{year}}', '{{season_episode}}', '{{episode}}', '{{videoFormat}}', '{{fileExt}}'];

  const ORG_STATE_TEXT = {
    queued: '排队中',
    scanning: '扫描中',
    preview: '待执行',
    executing: '执行中',
    running: '执行中',
    paused: '已暂停',
    'paused-by-throttle': '限流暂停',
    completed: '已完成',
    failed: '失败',
    cancelled: '已取消',
    interrupted: '已中断',
    'rate-limited': '限流中断',
  };

  const ORG_PHASE_TEXT = {
    scan: '扫描来源',
    recognize: '识别与分类',
    classify: '识别与分类',
    execute: '执行整理',
    batch: '执行整理',
  };

  const ORG_STALE_TEXT = {
    'settings-changed': '整理设置已变化',
    'strategy-changed': '分类策略已变化',
    'strategy-reset': '分类策略已恢复默认',
  };

  const ORG_ITEM_STATUS = {
    ready: { text: '就绪', tone: 'ok' },
    'needs-confirm': { text: '待确认', tone: 'warn' },
    conflict: { text: '冲突', tone: 'danger' },
    excluded: { text: '已排除', tone: 'plain' },
    pending: { text: '待执行', tone: 'warn' },
    in_flight: { text: '执行中', tone: 'warn' },
    done: { text: '已完成', tone: 'ok' },
    partial: { text: '部分完成', tone: 'warn' },
    failed: { text: '失败', tone: 'danger' },
    skipped: { text: '已跳过', tone: 'plain' },
    unknown: { text: '结果未知', tone: 'warn' },
  };

  const ORG_CONFIDENCE_TEXT = { high: '高', medium: '中', low: '低' };

  // ---------------------------------------------------------- 基础小工具

  function orgTime(ms) {
    if (!ms) return '—';
    try {
      return fmtDateTime(Number(ms));
    } catch (err) {
      return '—';
    }
  }

  function orgErrorText(err) {
    if (!err) return '未知错误';
    if (typeof err === 'string') return err;
    let msg = err.message || String(err);
    if (err.details && Array.isArray(err.details)) {
      const parts = [];
      for (const d of err.details) {
        if (!d) continue;
        if (typeof d === 'string') { parts.push(d); continue; }
        if (Array.isArray(d.errors)) {
          for (const e of d.errors) {
            if (e && e.message) parts.push(`${d.template ? `模板 ${d.template} ` : ''}${e.line ? `第 ${e.line} 行：` : ''}${e.message}`);
          }
          continue;
        }
        if (d.message) parts.push(`${d.field ? `${d.field}：` : ''}${d.message}`);
        else if (d.code) parts.push(String(d.code));
      }
      if (parts.length) msg += `（${parts.slice(0, 6).join('；')}${parts.length > 6 ? '…' : ''}）`;
    }
    if (err.code && !msg.includes(String(err.code))) msg += ` [${err.code}]`;
    return msg;
  }

  function orgPlanIdFromStatus(st) {
    if (!st) return '';
    if (st.activeJob && st.activeJob.jobId) return String(st.activeJob.jobId);
    if (st.lastJob && st.lastJob.jobId) return String(st.lastJob.jobId);
    return '';
  }

  function orgToneForState(stateName) {
    if (stateName === 'completed' || stateName === 'preview') return 'ok';
    if (stateName === 'failed' || stateName === 'interrupted' || stateName === 'rate-limited') return 'danger';
    if (['paused', 'paused-by-throttle', 'executing', 'running', 'scanning', 'queued', 'cancelled'].includes(stateName)) return 'warn';
    return 'plain';
  }

  function orgPauseText(reason) {
    if (reason === 'user') return '用户暂停';
    if (reason === 'throttle') return '限流暂停';
    if (reason === 'rate-limit' || reason === 'rate-limited') return '限流中断';
    return reason ? String(reason) : '';
  }

  function orgTemplateVarsHtml() {
    const common = ORG_TEMPLATE_VARS.filter(([key]) => ORG_COMMON_VARS.includes(key));
    const rest = ORG_TEMPLATE_VARS.filter(([key]) => !ORG_COMMON_VARS.includes(key));
    const chip = ([key, desc]) => `<button type="button" class="org-var" data-org-var="${esc(key)}" title="点击插入到当前模板光标处：${esc(desc)}"><code>${esc(key)}</code></button>`;
    return `<div class="org-vars-wrap">
      <div class="org-vars">${common.map(chip).join('')}<button type="button" class="org-vars-toggle" data-org-action="toggle-org-vars">${state.organize.varsOpen ? '收起变量 ▴' : `展开全部 ${ORG_TEMPLATE_VARS.length} 个变量 ▾`}</button></div>
      <div class="org-vars org-vars-all" id="orgVarsAll" ${state.organize.varsOpen ? '' : 'hidden'}>${rest.map(chip).join('')}</div>
    </div>`;
  }

  function orgTemplatePreviewText(tpl, kind) {
    const base = {
      title: '星际穿越', original_title: 'Interstellar', year: '2014', title_year: '星际穿越 (2014)',
      type: '电影', category: '科幻电影', season: '', season_fmt: '', season_episode: '', episode: '', episode_title: '',
      part: '', edition: '', variant: '', videoFormat: '2160p', resourceType: 'WEB-DL', effect: '',
      videoCodec: 'H.265', audioCodec: '', releaseGroup: '', tmdbid: '', imdbid: '', fileExt: '.mkv',
    };
    const ctx = kind === 'tv'
      ? { ...base, title: '三体', original_title: '', year: '2023', title_year: '三体 (2023)', type: '电视剧', category: '国产剧', season: '01', season_fmt: 'S01', season_episode: 'S01E01', episode: '01', episode_title: '科学边界' }
      : base;
    let out = String(tpl || '');
    if (!out.trim()) return '（模板为空）';
    for (let i = 0; i < 8; i += 1) {
      const nextOut = out.replace(/\{%\s*if\s+([a-zA-Z0-9_]+)\s*%\}([\s\S]*?)\{%\s*endif\s*%\}/g, (m, key, body) => (ctx[key] ? body : ''));
      if (nextOut === out) break;
      out = nextOut;
    }
    out = out.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (m, key) => (ctx[key] != null ? String(ctx[key]) : ''));
    out = out.replace(/\/+/g, '/').replace(/^\/+/, '').trim();
    return `示例：${out || '（无输出）'}`;
  }

  function orgFilterSummaryText() {
    const org = state.organize;
    const s = org.settings || {};
    const val = (id, fallback) => {
      const el = document.getElementById(id);
      return el ? el.value : fallback;
    };
    const extRaw = val('orgExtensions', Array.isArray(s.extensions) ? s.extensions.join(',') : '');
    const extCount = String(extRaw || '').split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean).length;
    const minRaw = Number(val('orgMinSizeMB', s.minSizeMB != null ? s.minSizeMB : 50));
    const maxRaw = Number(val('orgMaxItems', s.maxItems != null ? s.maxItems : 2000));
    const minSize = Number.isFinite(minRaw) ? minRaw : (s.minSizeMB != null ? s.minSizeMB : 50);
    const maxItems = Number.isFinite(maxRaw) ? maxRaw : (s.maxItems != null ? s.maxItems : 2000);
    return `${extCount} 种扩展名 · ≥${minSize}MB · 上限 ${maxItems}`;
  }

  function orgUpdateTemplatePreview() {
    const m = document.getElementById('orgMovieTemplate');
    const t = document.getElementById('orgTvTemplate');
    const mp = document.getElementById('orgMoviePreview');
    const tp = document.getElementById('orgTvPreview');
    if (m && mp) mp.textContent = orgTemplatePreviewText(m.value, 'movie');
    if (t && tp) tp.textContent = orgTemplatePreviewText(t.value, 'tv');
  }

  function orgInsertVar(text) {
    const org = state.organize;
    let el = document.activeElement;
    if (!el || (el.id !== 'orgMovieTemplate' && el.id !== 'orgTvTemplate')) {
      el = document.getElementById(org.lastTemplateId || 'orgMovieTemplate');
    }
    if (!el) return;
    const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
    const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
    const v = String(text || '');
    el.value = el.value.slice(0, start) + v + el.value.slice(end);
    const pos = start + v.length;
    el.focus();
    try { el.setSelectionRange(pos, pos); } catch {}
    orgUpdateTemplatePreview();
    orgMarkSettingsDirty();
  }

  function orgAutoStatusHtml() {
    const org = state.organize;
    const st = org.status || {};
    const auto = st.auto || {};
    if (!org.settings) return '';
    const bits = [];
    bits.push(`<span class="tag ${auto.enabled ? 'ok' : 'plain'}">自动整理${auto.enabled ? '已开启' : '未开启'}</span>`);
    bits.push(`<span class="small muted">模式：${auto.mode === 'execute-high-confidence' ? '自动执行高置信度' : '仅预览'}</span>`);
    const schedule = (org.settings.auto && org.settings.auto.schedule) || {};
    if (schedule.mode === 'interval') bits.push(`<span class="small muted">每 ${esc(schedule.hours || 24)} 小时</span>`);
    else bits.push(`<span class="small muted">每日 ${esc(schedule.time || '03:00')}</span>`);
    bits.push(`<span class="small muted">下次：${auto.nextRunAt ? esc(orgTime(auto.nextRunAt)) : '—'}</span>`);
    if (auto.lastRunAt) bits.push(`<span class="small muted">上次：${esc(orgTime(auto.lastRunAt))}${auto.lastResult ? `（${esc(ORG_STATE_TEXT[auto.lastResult] || auto.lastResult)}）` : ''}</span>`);
    return bits.join(' ');
  }

  function orgScanProgressInfo() {
    const org = state.organize;
    const plan = org.plan;
    if (!plan || !plan.progress || typeof plan.progress !== 'object') return null;
    const p = plan.progress;
    const active = org.status && org.status.activeJob;
    const scanningNow = (active && ['queued', 'scanning'].includes(active.state)) || ['queued', 'scanning'].includes(plan.state);
    if (!scanningNow && plan.state !== 'preview') return null;
    if (p.phase === 'recognize') {
      const done = Number(p.done) || 0;
      const total = Number(p.total) || 0;
      const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : null;
      return { pct, text: `识别与分类 ${done}/${total}${p.current ? ` · ${p.current}` : ''}` };
    }
    if (p.scanned != null || p.videos != null || p.source) {
      const scanned = Number(p.scanned) || 0;
      const videos = Number(p.videos) || 0;
      return { pct: null, text: `已扫描 ${scanned} 个文件，发现 ${videos} 个候选视频${p.source ? ` · 当前：${p.source}` : ''}${p.done ? ' · 即将完成' : ''}` };
    }
    return { pct: null, text: '正在扫描来源目录…' };
  }

  // ---------------------------------------------------------- 数据读取

  function orgMetaFromSettings(s) {
    const m = (s && s.metadata) || {};
    return {
      tmdbKeyConfigured: Boolean(m.tmdbKeyConfigured),
      tmdbKeyMasked: m.tmdbKeyMasked || '',
      tmdbProxyConfigured: Boolean(m.tmdbProxyConfigured),
      tmdbProxy: m.tmdbProxy || '',
    };
  }

  function orgDefaultTargetDraft(settings) {
    const t = (settings && settings.targetRoot) || {};
    const cid = String(t.cid != null ? t.cid : '0') || '0';
    if (cid === '0') return { cid: '0', name: '网盘根目录', path: '/' };
    return { cid, name: t.name || t.path || cid, path: t.path || '' };
  }

  function orgDefaultSourceDraft(settings) {
    const list = (settings && settings.sourceFolders) || [];
    return list.map((f) => ({
      cid: String(f.cid != null ? f.cid : ''),
      name: f.name || f.path || String(f.cid != null ? f.cid : ''),
      path: f.path || `/${f.name || f.cid}`,
    }));
  }

  async function loadOrganize(options = {}) {
    const org = state.organize;
    if (org.loading) return;
    org.loading = true;
    if (state.view === 'organize' && !org.loaded) renderOrganize();
    try {
      const data = await api('/api/organize');
      const fresh = data && data.status ? data : {};
      org.loaded = true;
      org.error = '';
      org.pollError = '';
      org.status = fresh.status || {};
      // 兼容顶层 throttle 字段：后端当前把 throttle 同时放在 status 内与顶层，缺省时回填。
      if (!org.status.throttle && fresh.throttle) org.status.throttle = fresh.throttle;
      if (fresh.settings) {
        org.settings = fresh.settings;
        org.tmdbMeta = orgMetaFromSettings(fresh.settings);
        org.sourceDraft = orgDefaultSourceDraft(fresh.settings);
        org.targetDraft = orgDefaultTargetDraft(fresh.settings);
      }
      if (fresh.strategy && (!org.strategy || typeof org.strategy.yaml !== 'string')) org.strategy = fresh.strategy;
      if (!org.strategyDirty && (!org.strategyYaml || options.forceStrategy)) {
        if (org.strategy && typeof org.strategy.yaml === 'string' && org.strategy.yaml) org.strategyYaml = org.strategy.yaml;
      }
      const jobId = orgPlanIdFromStatus(org.status);
      if (jobId) {
        const t = org.status.activeJob || org.status.lastJob || {};
        const sig = `${t.jobId || jobId}|${t.state || ''}|${t.updatedAt || 0}|${(t.progress && t.progress.done) || 0}`;
        if (jobId !== org.planJobId || sig !== org.planSig) await fetchOrganizePlan(jobId, sig);
      }
      const needStrategy = !org.strategy || typeof org.strategy.yaml !== 'string' || !org.strategyYaml || options.forceStrategy;
      if (needStrategy && (!org.strategyDirty || options.forceStrategy)) {
        await loadOrganizeStrategy();
        if (options.forceStrategy) org.strategyDirty = false;
      }
      if (state.view === 'organize') renderOrganize();
    } catch (err) {
      if (err && err.needLogin) {
        org.loading = false;
        showLogin();
        return;
      }
      org.error = orgErrorText(err);
      if (state.view === 'organize') renderOrganize();
    } finally {
      org.loading = false;
      if (state.view === 'organize') {
        if (!org.loaded && !org.error) renderOrganize();
        else orgRefreshLive();
      }
    }
  }

  async function loadOrganizeStrategy() {
    const org = state.organize;
    try {
      const st = await api('/api/organize/category-strategy');
      if (st && typeof st === 'object') {
        org.strategy = st;
        if (st.yaml != null) org.strategyYaml = st.yaml || '';
        org.strategyError = '';
      }
    } catch (err) {
      if (err && err.needLogin) {
        showLogin();
        return;
      }
      org.strategyError = orgErrorText(err);
    }
  }

  async function fetchOrganizePlan(jobId, sig) {
    const org = state.organize;
    if (!jobId) return;
    try {
      const data = await api(`/api/organize/plan/${enc(jobId)}`);
      if (state.view !== 'organize' && !data) return;
      const plan = data && data.plan ? data.plan : data;
      if (!plan || typeof plan !== 'object') return;
      if (data && data.stale && plan.stale == null) plan.stale = true;
      if (data && data.staleReason && !plan.staleReason) plan.staleReason = data.staleReason;
      orgApplyPlan(plan, sig || `${jobId}|${plan.state || ''}|${plan.updatedAt || 0}`);
      if (state.view === 'organize') orgRefreshPreview();
    } catch (err) {
      if (err && err.needLogin) {
        showLogin();
        return;
      }
      org.planError = orgErrorText(err);
      if (state.view === 'organize') orgRefreshLive();
    }
  }

  function orgApplyPlan(plan, sig) {
    const org = state.organize;
    const prevJobId = org.planJobId;
    org.plan = plan || null;
    org.planJobId = (plan && plan.jobId) || '';
    org.planState = (plan && plan.state) || '';
    if (org.scanPending && !['queued', 'scanning'].includes(org.planState)) org.scanPending = 0;
    org.planStale = Boolean(plan && plan.stale);
    org.planStaleReason = (plan && plan.staleReason) || '';
    org.planSig = sig || '';
    org.planError = '';
    if (prevJobId !== org.planJobId) {
      org.editingId = '';
      org.selectionTouched = false;
    }
    orgSyncSelection(plan, Boolean(org.selectionTouched && prevJobId === org.planJobId));
  }

  async function pollOrganizeOnce() {
    const org = state.organize;
    if (state.view !== 'organize') return;
    if (org.pollBusy) return;
    if (document.hidden) return;
    org.pollBusy = true;
    try {
      const data = await api('/api/organize');
      if (state.view !== 'organize') return;
      org.pollError = '';
      const st = (data && data.status) || {};
      org.status = st;
      if (!org.settings && data && data.settings) {
        org.settings = data.settings;
        org.tmdbMeta = orgMetaFromSettings(data.settings);
        org.sourceDraft = orgDefaultSourceDraft(data.settings);
        org.targetDraft = orgDefaultTargetDraft(data.settings);
      }
      if (!org.loaded) org.loaded = true;
      const target = st.activeJob || st.lastJob || null;
      if (target && target.jobId) {
        const sig = `${target.jobId}|${target.state || ''}|${target.updatedAt || 0}|${(target.progress && target.progress.done) || 0}`;
        if (sig !== org.planSig || String(target.jobId) !== org.planJobId) {
          await fetchOrganizePlan(target.jobId, sig);
        }
      }
      orgRefreshLive();
    } catch (err) {
      if (err && err.needLogin) {
        stopOrganizePolling();
        showLogin();
        return;
      }
      org.pollError = orgErrorText(err);
      orgRefreshLive();
    } finally {
      org.pollBusy = false;
    }
  }

  function orgPollDelay() {
    const org = state.organize;
    const st = org.status || {};
    const g = (st.throttle && st.throttle.global) || {};
    const remaining = orgCooldownRemaining(g);
    if (st.activeJob || remaining > 0) return 1000;
    return 5000;
  }

  function scheduleOrganizePoll(token, delay) {
    const org = state.organize;
    if (token !== org.pollToken || state.view !== 'organize') return;
    if (org.pollTimer) clearTimeout(org.pollTimer);
    org.pollTimer = setTimeout(() => {
      org.pollTimer = null;
      if (token !== org.pollToken || state.view !== 'organize') return;
      pollOrganizeOnce().catch(() => {}).then(() => {
        if (token !== org.pollToken || state.view !== 'organize') return;
        scheduleOrganizePoll(token, orgPollDelay());
      });
    }, delay);
  }

  function startOrganizePolling() {
    const org = state.organize;
    if (state.view !== 'organize') return;
    if (org.pollTimer) return;
    org.pollToken += 1;
    org.pollBusy = false;
    scheduleOrganizePoll(org.pollToken, 300);
  }

  function stopOrganizePolling() {
    const org = state.organize;
    org.pollToken += 1;
    if (org.pollTimer) {
      clearTimeout(org.pollTimer);
      org.pollTimer = null;
    }
    org.pollBusy = false;
  }

  // ---------------------------------------------------------- 选择与状态

  function orgSelectable(it) {
    if (!it) return false;
    if (it.conflict) return false;
    return it.status === 'ready' || it.status === 'needs-confirm';
  }

  function orgDefaultSelected(it) {
    if (!orgSelectable(it) || it.status !== 'ready') return false;
    if (it.overwrite) return false;
    if ((it.attachments || []).some((a) => a && a.overwrite)) return false;
    return true;
  }

  function orgItemHasOverwrite(it) {
    if (!it) return false;
    return Boolean(it.overwrite || (it.attachments || []).some((a) => a && a.overwrite));
  }

  function orgSyncSelection(plan, keepTouched) {
    const org = state.organize;
    const items = plan && Array.isArray(plan.items) ? plan.items : [];
    const next = new Set();
    if (!keepTouched) {
      for (const it of items) if (orgDefaultSelected(it)) next.add(String(it.id));
      org.selected = next;
      org.selectionTouched = false;
      return;
    }
    const prev = org.selected;
    for (const it of items) {
      const id = String(it.id);
      if (prev.has(id) && orgSelectable(it)) next.add(id);
    }
    org.selected = next;
  }

  function orgSelectedItems() {
    const org = state.organize;
    const plan = org.plan;
    const items = plan && Array.isArray(plan.items) ? plan.items : [];
    return items.filter((it) => org.selected.has(String(it.id)) && orgSelectable(it));
  }

  // ---------------------------------------------------------- 顶部状态条

  function orgCooldownRemaining(g) {
    const org = state.organize;
    const now = Date.now();
    const snap = Number(g && g.cooldownMs) || 0;
    if (snap > 0) org.cooldownUntil = Math.max(org.cooldownUntil || 0, now + snap);
    else if (org.cooldownUntil && org.cooldownUntil <= now) org.cooldownUntil = 0;
    return Math.max(0, Math.ceil(((org.cooldownUntil || 0) - now) / 1000));
  }

  function orgDepsHtml() {
    const org = state.organize;
    const st = org.status || {};
    const deps = st.dependencies || {};
    if (!org.loaded || !deps || !Object.keys(deps).length) return '';
    const list = [];
    if (!state.loggedIn) list.push(`<div class="banner warn">尚未登录管理端，请先登录后再使用影视整理。</div>`);
    if (deps.loggedIn === false) {
      list.push(`<div class="banner warn">115 网盘未登录：扫描与执行前需要先登录 115。 <button class="btn small" data-org-go="settings">前往设置登录</button></div>`);
    }
    if (deps.tmdb && deps.tmdb.enabled && !deps.tmdb.keyConfigured) {
      list.push(`<div class="banner warn org-tmdb-warn"><span>TMDB 已启用但尚未配置 API Key，识别将退回文件名解析。</span><button type="button" class="btn small" data-org-action="goto-tmdb">去填写 API Key →</button></div>`);
    }
    return list.join('');
  }

  function orgLiveHtml() {
    const org = state.organize;
    const st = org.status || {};
    if (!org.loaded && !st.throttle) return '';
    const t = st.throttle || {};
    const g = t.global || {};
    const auto = st.auto || {};
    const remaining = orgCooldownRemaining(g);
    const opts = g.options || {};
    const running = g.running != null ? g.running : 0;
    const conc = opts.concurrency ? `/${opts.concurrency}` : '';
    const win = g.windowCount != null ? g.windowCount : 0;
    const maxPm = opts.maxPerMinute ? `/${opts.maxPerMinute}` : '';
    const autoBit = auto.enabled ? ` <span class="org-pill ok">· 自动整理 ${auto.nextRunAt ? esc(orgTime(auto.nextRunAt)) : '已开启'}</span>` : '';
    const throttledBit = g.stats && g.stats.throttled ? ` <span class="org-pill hot">· 累计限流 ${esc(g.stats.throttled)}</span>` : '';
    return `<button type="button" class="org-risk-pill" data-org-go="settings" title="打开风控与限流设置">在途 <b>${esc(running)}${esc(conc)}</b> · 本分 <b>${esc(win)}${esc(maxPm)}</b> · <span class="${remaining > 0 ? 'hot' : ''}" data-org-cooldown>冷却 <b>${remaining > 0 ? `${remaining}s` : '0s'}</b></span>${autoBit}${throttledBit}</button>`;
  }

  function orgTaskHtml() {
    const org = state.organize;
    const st = org.status || {};
    const t = st.throttle || {};
    const ttask = t.task || null;
    const active = st.activeJob || null;
    const lastJob = st.lastJob || null;
    const job = active || (lastJob && lastJob.state !== 'preview' ? lastJob : null) || null;
    if (!job && !ttask) return '';
    const stateName = (job && job.state) || (ttask && ttask.state) || '';
    const phase = (job && job.phase) || (ttask && ttask.phase) || '';
    const stateText = ORG_STATE_TEXT[stateName] || stateName || '—';
    const phaseText = ORG_PHASE_TEXT[phase] || '';
    const taskJobId = (job && job.jobId) || (ttask && ttask.jobId) || '';
    const progress = (job && job.progress) || {};
    const scanInfo = orgScanProgressInfo();
    const isScan = Boolean(active) && ['queued', 'scanning'].includes(stateName);
    let pct = null;
    let barText = '';
    if (isScan) {
      if (scanInfo) { pct = scanInfo.pct; barText = scanInfo.text; }
      else barText = stateName === 'queued' ? '排队等待扫描…' : '正在扫描来源目录…';
    } else {
      const done = Number(progress.done) || 0;
      const totalP = Number(progress.total) || 0;
      pct = totalP > 0 ? Math.min(100, Math.round((done / totalP) * 100)) : (['completed', 'failed', 'cancelled', 'interrupted', 'rate-limited'].includes(stateName) ? 100 : null);
      barText = `条目 ${done}/${totalP}`;
      if (progress.totalBatches) barText += ` · 批次 ${Number(progress.batches) || 0}/${progress.totalBatches}`;
    }
    const canPause = ['executing', 'running'].includes(stateName);
    const canResume = ['paused', 'paused-by-throttle'].includes(stateName);
    const buttons = [];
    if (isScan) {
      buttons.push(`<button class="btn small danger" data-org-action="cancel-job">取消扫描</button>`);
    } else {
      if (canPause) buttons.push(`<button class="btn small" data-org-action="pause-job">暂停</button>`);
      if (canResume) buttons.push(`<button class="btn small primary" data-org-action="resume-job">继续任务</button>`);
      if (['queued', 'executing', 'running', 'paused', 'paused-by-throttle'].includes(stateName)) {
        buttons.push(`<button class="btn small danger" data-org-action="cancel-job">取消任务</button>`);
      }
    }
    const throttleErr = (ttask && ttask.lastThrottleError) || (job && job.lastThrottleError) || null;
    const throttleErrText = throttleErr ? (typeof throttleErr === 'string' ? throttleErr : (throttleErr.message || throttleErr.code || '')) : '';
    const pauseReason = (job && job.pauseReason) || (ttask && ttask.pauseReason) || '';
    let banner = '';
    if (stateName === 'paused-by-throttle') {
      banner = `<div class="banner warn org-throttle-banner"><span>任务因 115 限流已自动暂停${throttleErrText ? `：${esc(throttleErrText)}` : ''}。冷却结束后点击继续恢复。</span><button class="btn small primary" data-org-action="resume-job">继续任务</button></div>`;
    } else if (stateName === 'paused') {
      banner = `<div class="banner warn"><span>任务已暂停${pauseReason ? `（${esc(orgPauseText(pauseReason))}）` : ''}。</span><button class="btn small primary" data-org-action="resume-job">继续任务</button></div>`;
    } else if (stateName === 'rate-limited') {
      banner = `<div class="banner warn">自动整理因 115 限流中断${throttleErrText ? `：${esc(throttleErrText)}` : ''}；稍后会按计划重试，也可手动重新扫描执行。</div>`;
    }
    const barHtml = barText
      ? `<div class="progress ${pct == null ? 'org-indeterminate' : ''}"><span${pct == null ? '' : ` style="width:${Math.max(0, Math.min(100, pct))}%"`}></span></div><span class="small muted org-task-bar-text">${esc(barText)}</span>`
      : '';
    return `
      <div class="card org-task-bar">
        <div class="org-task">
          <div class="org-task-head">
            <span class="org-task-title">当前任务</span>
            <span class="tag ${orgToneForState(stateName)}">${esc(stateText)}</span>
            ${job && job.auto ? '<span class="tag plain">自动</span>' : ''}
            <span class="small muted">${esc(phaseText)}${pauseReason && stateName !== 'paused' ? ` · ${esc(orgPauseText(pauseReason))}` : ''}${taskJobId ? ` · ${esc(taskJobId)}` : ''}</span>
            <span class="org-task-actions">${buttons.join('')}</span>
          </div>
          <div class="org-task-bar-line">${barHtml}</div>
          ${banner}
        </div>
      </div>`;
  }

  function orgRefreshLive() {
    const org = state.organize;
    if (state.view !== 'organize') return;
    const liveEl = $('#orgLive');
    if (liveEl) {
      const html = orgLiveHtml();
      if (liveEl.__orgHtml !== html) {
        liveEl.innerHTML = html;
        liveEl.__orgHtml = html;
      }
    }
    const taskEl = $('#orgTaskBar');
    if (taskEl) {
      const html = orgTaskHtml();
      if (taskEl.__orgHtml !== html) {
        taskEl.innerHTML = html;
        taskEl.__orgHtml = html;
      }
    }
    const depsEl = $('#orgDeps');
    if (depsEl) {
      const html = orgDepsHtml();
      if (depsEl.__orgHtml !== html) {
        depsEl.innerHTML = html;
        depsEl.__orgHtml = html;
      }
    }
    const autoEl = document.getElementById('orgAutoStatus');
    if (autoEl) {
      const html = orgAutoStatusHtml();
      if (autoEl.__orgHtml !== html) {
        autoEl.innerHTML = html;
        autoEl.__orgHtml = html;
      }
    }
    const autoBadge = document.getElementById('orgAutoBadge');
    if (autoBadge) {
      const auto = (org.status && org.status.auto) || {};
      const cb = document.getElementById('orgAutoEnabled');
      const on = cb ? cb.checked : Boolean(auto.enabled);
      if (!on) autoBadge.textContent = '未开启';
      else if (auto.nextRunAt) autoBadge.textContent = `下次 ${orgTime(auto.nextRunAt)}`;
    }
    orgRefreshSaveBar();
  }

  // ---------------------------------------------------------- 页面骨架

  function orgTabCountHtml(tabId) {
    if (tabId === 'preview') {
      const plan = state.organize.plan;
      const n = plan && plan.items ? plan.items.length : 0;
      return plan && n ? ` <span class="count">${esc(n)}</span>` : '';
    }
    if (tabId === 'history') {
      const h = state.organize.history;
      return h && h.items && h.items.length ? ` <span class="count">${esc(h.items.length)}</span>` : '';
    }
    return '';
  }

  function orgSubtabsHtml() {
    const cur = state.organize.subTab || 'basic';
    return `<div class="org-subtabs" id="orgSubTabs" role="tablist">
      ${ORG_SUBTABS.map((t) => `<button type="button" role="tab" class="org-subtab${cur === t.id ? ' active' : ''}" aria-selected="${cur === t.id ? 'true' : 'false'}" data-org-subtab="${t.id}">${esc(t.label)}</button>`).join('')}
    </div>`;
  }

  function renderOrganize() {
    const org = state.organize;
    const tab = ORG_TABS.some((t) => t.id === org.tab) ? org.tab : 'settings';
    const content = $('#content');
    if (!content) return;
    let body = '';
    if (!org.loaded && org.loading) {
      body = `<div class="loading">正在加载影视整理设置…</div>`;
    } else if (!org.loaded && org.error) {
      body = `<div class="empty"><p>${esc(org.error)}</p><button class="btn" data-org-action="reload">重试</button></div>`;
    } else if (tab === 'preview') {
      body = orgPreviewHtml();
    } else if (tab === 'history') {
      body = orgHistoryHtml();
    } else {
      body = orgSettingsHtml();
    }
    const tabsHtml = org.loaded
      ? `<div class="tabs org-tabs org-main-tabs" id="orgTabs" role="tablist">
          ${ORG_TABS.map((t) => `<button type="button" role="tab" data-org-tab="${t.id}" class="${tab === t.id ? 'active' : ''}">${esc(t.label)}${orgTabCountHtml(t.id)}</button>`).join('')}
        </div>`
      : '';
    content.innerHTML = `
      <div class="org-page${state.organize.settingsDirty && org.subTab !== 'strategy' ? ' has-savebar' : ''}" id="orgPage">
        <div class="card org-topbar">
          <div class="org-topbar-left">${tabsHtml}</div>
          <div class="org-topbar-right">
            <div class="org-live-pills" id="orgLive">${orgLiveHtml()}</div>
            <button type="button" class="icon-btn" data-org-action="reload" title="刷新影视整理" aria-label="刷新影视整理" ${org.loading ? 'disabled' : ''}>${icon('refresh')}</button>
          </div>
        </div>
        ${org.error ? `<div class="banner warn">加载失败：${esc(org.error)} <button class="btn small" data-org-action="reload">重试</button></div>` : ''}
        ${org.pollError && !org.error ? `<div class="banner warn">状态刷新失败：${esc(org.pollError)}（将继续自动重试）</div>` : ''}
        <div id="orgTaskBar">${orgTaskHtml()}</div>
        <div id="orgDeps">${orgDepsHtml()}</div>
        <div id="orgTab">${body}</div>
      </div>`;
    const liveEl = $('#orgLive');
    if (liveEl) liveEl.__orgHtml = liveEl.innerHTML;
    const taskEl = $('#orgTaskBar');
    if (taskEl) taskEl.__orgHtml = taskEl.innerHTML;
    const depsEl = $('#orgDeps');
    if (depsEl) depsEl.__orgHtml = depsEl.innerHTML;
    const autoEl = document.getElementById('orgAutoStatus');
    if (autoEl) autoEl.__orgHtml = autoEl.innerHTML;
    orgRefreshSaveBar();
  }

  function orgSwitchSubtab(sub) {
    const org = state.organize;
    if (!ORG_SUBTABS.some((t) => t.id === sub)) return;
    org.subTab = sub;
    $$('#orgSubTabs [data-org-subtab]').forEach((btn) => {
      const active = btn.dataset.orgSubtab === sub;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    $$('#orgSettings [data-org-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.orgPanel !== sub;
    });
    orgRefreshSaveBar();
  }

  function orgRefreshPreview() {
    const org = state.organize;
    if (state.view !== 'organize') return;
    if (org.editingId) return; // 行内修正表单打开时不重绘，避免丢失输入
    const tabEl = document.getElementById('orgTab');
    if (tabEl && org.tab === 'preview') {
      tabEl.innerHTML = orgPreviewHtml();
    }
    const countEl = document.querySelector('#orgTabs [data-org-tab="preview"] .count');
    const n = org.plan && org.plan.items ? org.plan.items.length : 0;
    if (countEl) countEl.textContent = n ? String(n) : '';
    orgRefreshLive();
  }

  // ============================================================ 影视整理 · 设置

  const ORG_DEFAULT_MOVIE_TEMPLATE = '{{title}}{% if year %} ({{year}}){% endif %}/{{title}}{% if year %} ({{year}}){% endif %}{% if part %}-{{part}}{% endif %}{% if videoFormat %} - {{videoFormat}}{% endif %}{{fileExt}}';
  const ORG_DEFAULT_TV_TEMPLATE = '{{title}}{% if year %} ({{year}}){% endif %}/Season {{season}}/{{title}} - {{season_episode}}{% if part %}-{{part}}{% endif %}{% if episode %} - 第 {{episode}} 集{% endif %}{{fileExt}}';

  function orgSourceLabel(s) {
    if (!s) return '';
    if (s.path) {
      const p = String(s.path).trim();
      if (!p) return s.name || String(s.cid || '');
      return p.startsWith('/') ? p : `/${p}`;
    }
    return s.name || String(s.cid || '');
  }

  function orgSourceChipsHtml() {
    const list = state.organize.sourceDraft || [];
    if (!list.length) return '<span class="small muted">尚未选择来源文件夹</span>';
    return list.map((s, i) => {
      const label = orgSourceLabel(s);
      return `<span class="tag plain org-chip" title="${esc(label)}">${icon('folder')} ${esc(label)}<button type="button" class="org-chip-x" data-org-action="remove-source" data-org-index="${i}" title="移除来源">×</button></span>`;
    }).join('');
  }

  function orgRefreshSourceChips() {
    const el = document.getElementById('orgSourceChips');
    if (el) el.innerHTML = orgSourceChipsHtml();
    const countEl = document.getElementById('orgSourceCount');
    if (countEl) {
      const n = (state.organize.sourceDraft || []).length;
      countEl.textContent = n ? `已选择 ${n} 个来源文件夹` : '尚未选择来源文件夹（保存前请至少选择一个）';
    }
  }

  function orgTargetBoxHtml() {
    const target = state.organize.targetDraft || { cid: '0', name: '网盘根目录', path: '/' };
    const label = orgSourceLabel(target) || '/';
    const current = String(target.cid) === '0' ? '网盘根目录 /' : label;
    return `
      <div class="org-target-main">
        <div class="org-field-label">整理目标根目录</div>
        <div class="org-target-line">
          <span class="org-target-current${String(target.cid) === '0' ? '' : ' custom'}">${esc(current)}</span>
          <span class="tag ok">${esc(label === '/' ? '/电影' : `${label}/电影`)}</span>
          <span class="tag ok">${esc(label === '/' ? '/电视剧' : `${label}/电视剧`)}</span>
        </div>
      </div>
      <div class="org-source-btns">
        <button type="button" class="btn" data-org-action="pick-target">选择目标...</button>
        <button type="button" class="btn ghost btn-text" data-org-action="reset-target-root" ${String(target.cid) === '0' ? 'disabled' : ''}>恢复默认</button>
      </div>`;
  }

  function orgRefreshTargetBox() {
    const el = document.getElementById('orgTargetBox');
    if (el) el.innerHTML = orgTargetBoxHtml();
  }

  // ---------------------------------------------------------- 分类策略

  function orgCategoryNames(categories) {
    const out = { movie: [], tv: [] };
    if (!categories || typeof categories !== 'object') return out;
    for (const key of ['movie', 'tv']) {
      const arr = Array.isArray(categories[key]) ? categories[key] : [];
      for (const c of arr) {
        if (c == null) continue;
        if (typeof c === 'string') { if (c.trim()) out[key].push(c.trim()); continue; }
        if (typeof c === 'object') {
          const name = String(c.name || c.title || c.category || c.id || '').trim();
          if (name) out[key].push(name);
        }
      }
    }
    return out;
  }

  function orgCategoriesHtml(categories) {
    const names = orgCategoryNames(categories);
    if (!names.movie.length && !names.tv.length) return '';
    const tones = ['tone-blue', 'tone-violet', 'tone-amber', 'tone-green'];
    const list = (arr) => (arr.length
      ? arr.map((n, i) => `<span class="tag plain org-cat-pill ${tones[i % tones.length]}">${esc(n)}</span>`).join('')
      : '<span class="small muted">（无）</span>');
    return `
      <div class="org-cat-preview" id="orgStrategyCats">
        <div class="org-cat-row"><span class="org-cat-key">电影 (${names.movie.length})</span><div class="org-chips">${list(names.movie)}</div></div>
        <div class="org-cat-row"><span class="org-cat-key">剧集 (${names.tv.length})</span><div class="org-chips">${list(names.tv)}</div></div>
      </div>`;
  }

  function orgValidationLine(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    const line = Number(v.line) > 0 ? `第 ${v.line} 行：` : '';
    return `${line}${v.message || v.code || JSON.stringify(v)}`;
  }

  function orgStrategyResultHtml() {
    const r = state.organize.strategyResult;
    if (!r) return '';
    if (r.loading) return `<div class="banner org-result">正在${esc(r.action || '处理')}…</div>`;
    const errors = Array.isArray(r.errors) ? r.errors : [];
    const warnings = Array.isArray(r.warnings) ? r.warnings : [];
    let html = '';
    if (r.ok) html += `<div class="banner ok">${esc(r.message || '校验通过')}</div>`;
    else html += `<div class="banner warn"><b>${esc(r.message || '校验未通过')}</b>${errors.length ? errors.map((e) => `<div class="org-result-line">${esc(orgValidationLine(e))}</div>`).join('') : ''}</div>`;
    if (warnings.length) html += `<div class="banner warn"><b>警告（${warnings.length}）：</b>${warnings.map((w) => `<div class="org-result-line">${esc(orgValidationLine(w))}</div>`).join('')}</div>`;
    return html;
  }

  function orgRefreshStrategyResult() {
    const el = document.getElementById('orgStrategyResult');
    if (el) el.innerHTML = orgStrategyResultHtml();
  }

  function orgRefreshStrategyDirty() {
    const org = state.organize;
    const el = document.getElementById('orgStrategyDirty');
    if (el) el.hidden = !org.strategyDirty;
  }

  function orgRefreshStrategyBadges() {
    const org = state.organize;
    const st = org.strategy || {};
    const summary = (org.status && org.status.strategy) || {};
    const source = st.source || summary.source || 'builtin';
    const effective = st.effective || summary.effective || 'builtin';
    const ok = st.ok !== undefined ? Boolean(st.ok) : summary.ok !== false;
    const set = (id, text, cls) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = text;
      el.className = `tag ${cls}`;
    };
    set('orgStrategySourceTag', `来源：${source === 'custom' ? '自定义' : '内置'}`, source === 'custom' ? 'warn' : 'plain');
    set('orgStrategyEffectiveTag', `生效：${effective === 'custom' ? '自定义' : '内置'}`, effective === 'custom' ? 'warn' : 'plain');
    set('orgStrategyOkTag', ok ? '校验通过' : '校验失败', ok ? 'ok' : 'danger');
  }

  function orgStrategyCardHtml() {
    const org = state.organize;
    const st = org.strategy || {};
    const summary = (org.status && org.status.strategy) || {};
    const source = st.source || summary.source || 'builtin';
    const effective = st.effective || summary.effective || 'builtin';
    const ok = st.ok !== undefined ? Boolean(st.ok) : summary.ok !== false;
    const errors = Array.isArray(st.errors) && st.errors.length ? st.errors : (Array.isArray(summary.errors) ? summary.errors : []);
    const warnings = Array.isArray(st.warnings) && st.warnings.length ? st.warnings : (Array.isArray(summary.warnings) ? summary.warnings : []);
    const loaded = typeof st.yaml === 'string';
    const busy = Boolean(org.strategyBusy);
    const yaml = org.strategyYaml != null ? org.strategyYaml : '';
    const catsHtml = orgCategoriesHtml(st.categories || summary.categories);
    return `
      <section class="card org-card org-strategy" id="orgStrategyCard">
        <div class="org-strategy-toolbar">
          <div class="org-strategy-title-wrap">
            <div class="org-strategy-title">二级分类策略</div>
            <div class="org-strategy-badges">
              <span class="tag ${effective === 'custom' ? 'warn' : 'plain'}" id="orgStrategyEffectiveTag">生效：${effective === 'custom' ? '自定义' : '内置'}</span>
              <span class="tag ${ok ? 'ok' : 'danger'}" id="orgStrategyOkTag">${ok ? '校验通过' : '校验失败'}</span>
              <span class="org-dirty" id="orgStrategyDirty" ${org.strategyDirty ? '' : 'hidden'}>● 有未保存修改</span>
            </div>
          </div>
          <div class="org-strategy-actions">
            <button type="button" class="btn small" data-org-action="strategy-import" ${busy ? 'disabled' : ''}>导入 YAML</button>
            <input type="file" id="orgStrategyFile" accept=".yaml,.yml,.txt,text/yaml,text/plain" hidden>
            <button type="button" class="btn small" data-org-action="strategy-export">导出</button>
            <button type="button" class="btn small" data-org-action="strategy-validate" ${busy ? 'disabled' : ''}>校验</button>
            <button type="button" class="btn small danger-outline" data-org-action="strategy-reset" ${busy ? 'disabled' : ''}>恢复默认</button>
            <button type="button" class="btn small primary" data-org-action="strategy-save" ${busy ? 'disabled' : ''}>保存策略</button>
          </div>
        </div>
        <div class="hint">分类策略决定「/电影」「/电视剧」下的子分类目录与分类规则；保存后旧扫描预览会失效，校验失败时自动回退内置策略。</div>
        ${!loaded && org.strategyError ? `<div class="banner warn">读取分类策略失败：${esc(org.strategyError)} <button type="button" class="btn small" data-org-action="strategy-reload">重新加载</button></div>` : ''}
        ${!loaded && !org.strategyError && !org.strategyBusy ? `<div class="banner warn">分类策略内容尚未加载。 <button type="button" class="btn small" data-org-action="strategy-reload">重新加载</button></div>` : ''}
        ${loaded && errors.length ? `<div class="banner warn"><b>当前自定义策略存在错误（已回退内置生效）：</b>${errors.map((e) => `<div class="org-result-line">${esc(orgValidationLine(e))}</div>`).join('')}</div>` : ''}
        ${warnings.length ? `<div class="banner warn"><b>策略警告（${warnings.length}）：</b>${warnings.map((w) => `<div class="org-result-line">${esc(orgValidationLine(w))}</div>`).join('')}</div>` : ''}
        ${catsHtml ? `<div class="org-cats-block"><div class="org-field-label">生效分类预览</div>${catsHtml}</div>` : ''}
        <div class="field">
          <label>分类策略 YAML（可直接编辑，或导入 .yaml 文件；导入只填入文本框，不会自动保存）</label>
          <textarea id="orgStrategyYaml" class="org-yaml" rows="16" spellcheck="false" placeholder="加载中…" ${busy ? 'disabled' : ''}>${esc(yaml)}</textarea>
        </div>
        <div id="orgStrategyResult">${orgStrategyResultHtml()}</div>
        <div class="org-strategy-foot">
          <span class="small muted">本页签使用右上角「保存策略」保存，与其它设置的底部保存条互不影响。</span>
          ${source === 'custom' ? '<span class="tag warn">当前来源：自定义策略</span>' : ''}
        </div>
      </section>`;
  }

  function orgReadStrategyYaml() {
    const el = document.getElementById('orgStrategyYaml');
    if (!el) return state.organize.strategyYaml || '';
    return String(el.value == null ? '' : el.value);
  }

  function orgSyncStrategyDirty() {
    const org = state.organize;
    const cur = orgReadStrategyYaml();
    const saved = (org.strategy && typeof org.strategy.yaml === 'string') ? org.strategy.yaml : (org.strategyYaml || '');
    org.strategyDirty = cur !== saved;
    org.strategyYaml = cur;
    orgRefreshStrategyDirty();
  }

  function orgStrategyBusySet(busy) {
    state.organize.strategyBusy = Boolean(busy);
    const card = document.getElementById('orgStrategyCard');
    if (!card) return;
    card.querySelectorAll('button[data-org-action^="strategy-"], #orgStrategyYaml').forEach((el) => {
      if (el.id === 'orgStrategyYaml') el.disabled = Boolean(busy);
      else if (el.dataset.orgAction !== 'strategy-export') el.disabled = Boolean(busy);
    });
  }

  async function orgReloadStrategy() {
    const org = state.organize;
    org.strategyBusy = true;
    org.strategyError = '';
    org.strategyResult = { loading: true, action: '加载分类策略' };
    if (state.view === 'organize' && org.tab === 'settings') {
      const tabEl = document.getElementById('orgTab');
      if (tabEl) tabEl.innerHTML = orgSettingsHtml();
    }
    try {
      await loadOrganizeStrategy();
      if (state.view === 'organize' && org.tab === 'settings') {
        const tabEl = document.getElementById('orgTab');
        if (tabEl) tabEl.innerHTML = orgSettingsHtml();
      }
      if (org.strategyError) toast(`加载分类策略失败：${org.strategyError}`, 'error');
      else toast('分类策略已重新加载', 'ok');
    } finally {
      org.strategyBusy = false;
      if (state.view === 'organize' && org.tab === 'settings') {
        const tabEl = document.getElementById('orgTab');
        if (tabEl) tabEl.innerHTML = orgSettingsHtml();
      }
    }
  }

  async function orgValidateStrategy() {
    const org = state.organize;
    if (org.strategyBusy) return;
    const yaml = orgReadStrategyYaml();
    org.strategyYaml = yaml;
    org.strategyBusy = true;
    org.strategyResult = { loading: true, action: '校验' };
    orgRefreshStrategyResult();
    orgStrategyBusySet(true);
    try {
      const res = await api('/api/organize/category-strategy/validate', { method: 'POST', body: { yaml } });
      const errors = Array.isArray(res && res.errors) ? res.errors : [];
      const warnings = Array.isArray(res && res.warnings) ? res.warnings : [];
      const ok = res && res.ok !== undefined ? Boolean(res.ok) : errors.length === 0;
      org.strategyResult = { ok, message: ok ? '校验通过：当前 YAML 可保存生效' : `校验未通过：发现 ${errors.length} 个错误`, errors, warnings };
    } catch (err) {
      if (err && err.needLogin) { org.strategyBusy = false; orgStrategyBusySet(false); showLogin(); return; }
      let errors = [];
      if (err && Array.isArray(err.details)) errors = err.details;
      org.strategyResult = { ok: false, message: `校验请求失败：${orgErrorText(err)}`, errors, warnings: [] };
    }
    org.strategyBusy = false;
    orgStrategyBusySet(false);
    orgRefreshStrategyResult();
  }

  async function orgSaveStrategy() {
    const org = state.organize;
    if (org.strategyBusy) return;
    const yaml = orgReadStrategyYaml();
    org.strategyYaml = yaml;
    org.strategyBusy = true;
    org.strategyResult = { loading: true, action: '保存' };
    orgRefreshStrategyResult();
    orgStrategyBusySet(true);
    try {
      const st = await api('/api/organize/category-strategy', { method: 'POST', body: { yaml } });
      if (st && typeof st === 'object') {
        org.strategy = st;
        if (typeof st.yaml === 'string') org.strategyYaml = st.yaml;
        org.strategyDirty = false;
        org.strategyError = '';
        const errors = Array.isArray(st.errors) ? st.errors : [];
        const warnings = Array.isArray(st.warnings) ? st.warnings : [];
        if (st.ok === false) {
          org.strategyResult = { ok: false, message: '已保存，但策略校验未通过，当前回退使用内置策略', errors, warnings };
        } else {
          org.strategyResult = { ok: true, message: '分类策略已保存并生效；旧的扫描预览已失效，请重新扫描', errors: [], warnings };
        }
      } else {
        org.strategyDirty = false;
        org.strategyResult = { ok: true, message: '分类策略已保存', errors: [], warnings: [] };
      }
      // 保存后重新拉取状态（plan 可能被标记 stale）
      await loadOrganize({ forceStrategy: true });
      if (state.view === 'organize' && org.tab === 'settings') {
        const tabEl = document.getElementById('orgTab');
        if (tabEl) tabEl.innerHTML = orgSettingsHtml();
      }
      toast('分类策略已保存', 'ok');
    } catch (err) {
      if (err && err.needLogin) { org.strategyBusy = false; orgStrategyBusySet(false); showLogin(); return; }
      let errors = [];
      if (err && Array.isArray(err.details)) {
        for (const d of err.details) {
          if (d && Array.isArray(d.errors)) errors = errors.concat(d.errors);
          else if (d && d.message) errors.push(d);
          else if (typeof d === 'string') errors.push(d);
        }
      }
      // 保存失败：保留文本框内容，只显示错误
      org.strategyResult = { ok: false, message: `保存失败：${orgErrorText(err)}`, errors, warnings: [] };
      toast('分类策略保存失败，编辑内容已保留', 'error');
    }
    org.strategyBusy = false;
    orgStrategyBusySet(false);
    orgRefreshStrategyResult();
    orgRefreshStrategyDirty();
  }

  async function orgResetStrategy() {
    const org = state.organize;
    if (org.strategyBusy) return;
    const ok = await confirmDialog('恢复默认分类策略', '将删除自定义分类策略并恢复内置默认策略；此操作会保留当前文本框内容到恢复前？恢复后旧的扫描预览会失效，需要重新扫描。是否继续？');
    if (!ok) return;
    org.strategyBusy = true;
    org.strategyResult = { loading: true, action: '恢复默认' };
    orgRefreshStrategyResult();
    orgStrategyBusySet(true);
    try {
      const st = await api('/api/organize/category-strategy/reset', { method: 'POST', body: {} });
      if (st && typeof st === 'object') {
        org.strategy = st;
        if (typeof st.yaml === 'string') org.strategyYaml = st.yaml;
      }
      org.strategyDirty = false;
      org.strategyError = '';
      org.strategyResult = { ok: true, message: '已恢复内置默认分类策略', errors: [], warnings: [] };
      await loadOrganize({ forceStrategy: true });
      if (state.view === 'organize' && org.tab === 'settings') {
        const tabEl = document.getElementById('orgTab');
        if (tabEl) tabEl.innerHTML = orgSettingsHtml();
      }
      toast('已恢复默认分类策略', 'ok');
    } catch (err) {
      if (err && err.needLogin) { org.strategyBusy = false; orgStrategyBusySet(false); showLogin(); return; }
      org.strategyResult = { ok: false, message: `恢复默认失败：${orgErrorText(err)}`, errors: [], warnings: [] };
      toast('恢复默认分类策略失败', 'error');
    }
    org.strategyBusy = false;
    orgStrategyBusySet(false);
    orgRefreshStrategyResult();
  }

  function orgImportStrategyFile(file) {
    const org = state.organize;
    if (!file) return;
    if (file.size > 256 * 1024) {
      org.strategyResult = { ok: false, message: `导入失败：文件过大（${Math.round(file.size / 1024)}KB），分类策略 YAML 不能超过 256KB`, errors: [], warnings: [] };
      orgRefreshStrategyResult();
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result == null ? '' : reader.result);
      org.strategyYaml = text;
      org.strategyDirty = true;
      const ta = document.getElementById('orgStrategyYaml');
      if (ta) ta.value = text;
      orgRefreshStrategyDirty();
      org.strategyResult = { ok: true, message: `已导入「${file.name}」到文本框（尚未保存，请校验后点击「保存策略」）`, errors: [], warnings: [] };
      orgRefreshStrategyResult();
      toast(`已读入「${file.name}」，尚未保存`, 'ok');
    };
    reader.onerror = () => {
      org.strategyResult = { ok: false, message: '读取文件失败，请重试或直接粘贴 YAML 文本', errors: [], warnings: [] };
      orgRefreshStrategyResult();
    };
    reader.readAsText(file, 'utf-8');
  }

  function orgExportStrategy() {
    const org = state.organize;
    const yaml = orgReadStrategyYaml();
    if (!yaml.trim()) {
      toast('当前 YAML 为空，没有可导出的内容', 'error');
      return;
    }
    try {
      const blob = new Blob([yaml], { type: 'text/yaml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'category-strategy.yaml';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast('已导出 category-strategy.yaml', 'ok');
    } catch (err) {
      toast('导出失败：当前浏览器不支持本地下载', 'error');
    }
  }

  // ---------------------------------------------------------- 目录选择器（来源）

  function orgPathText(path) {
    const names = (path || []).map((p) => String((p && p.name) || '')).filter(Boolean);
    return `/${names.join('/')}`;
  }

  function orgPathsOverlap(a, b) {
    const x = String(a || '');
    const y = String(b || '');
    if (!x || !y || x === '/' || y === '/') return false;
    return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
  }

  function orgPickForbidden(cid, path, mode) {
    if (mode === 'target') return '';
    if (String(cid) === '0') return '不能选择网盘根目录作为来源';
    const arr = path || [];
    if (arr.length && ['电影', '电视剧'].includes(String(arr[0].name || ''))) {
      return '不能选择「/电影」「/电视剧」及其子目录作为来源';
    }
    return '';
  }

  function openOrgPicker(mode) {
    const org = state.organize;
    const isTarget = mode === 'target';
    const selected = new Map();
    for (const f of org.sourceDraft || []) {
      const id = String(f.cid != null ? f.cid : '');
      if (!id) continue;
      selected.set(id, { cid: id, name: f.name || '', path: orgSourceLabel(f) });
    }
    org.pick = {
      cid: '0',
      path: [],
      dirs: [],
      total: 0,
      loading: false,
      error: '',
      selected,
      mode: isTarget ? 'target' : 'source',
      chosen: isTarget ? { ...orgDefaultTargetDraft(org.settings) } : null,
    };
    openModal(`
      <header><h2>${isTarget ? '选择整理目标文件夹' : '选择来源文件夹'}</h2><button type="button" class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
      <div class="body org-pick-body"><div id="orgPickerBox"><div class="small muted">正在加载目录…</div></div></div>
      <footer>
        <button type="button" class="btn" data-close>取消</button>
        <button type="button" class="btn primary" data-org-pick-done>${isTarget ? '确认整理目标' : '完成选择'}</button>
      </footer>`);
    modalOnClose = () => {
      if (state.organize) state.organize.pick = null;
    };
    orgPickLoad();
  }

  async function orgPickLoad() {
    const org = state.organize;
    const pick = org && org.pick;
    if (!pick) return;
    pick.loading = true;
    pick.error = '';
    orgRenderPicker();
    try {
      const data = await api(`/api/organize/dirs?cid=${enc(pick.cid)}`);
      if (!state.organize || state.organize.pick !== pick) return;
      pick.dirs = Array.isArray(data && data.dirs) ? data.dirs.map((d) => ({ id: String(d.id), name: String(d.name || '') })) : [];
      pick.total = Number(data && data.total) || pick.dirs.length;
    } catch (err) {
      if (!state.organize || state.organize.pick !== pick) return;
      pick.error = orgErrorText(err);
      pick.dirs = [];
      if (err && err.needLogin) showLogin();
    }
    pick.loading = false;
    orgRenderPicker();
  }

  function orgPickSelectedListHtml(pick) {
    const list = Array.from(pick.selected.values());
    if (!list.length) return '<span class="small muted">尚未选择</span>';
    return list.map((s) => `<span class="tag plain org-chip" title="${esc(s.path || s.name || s.cid)}">${icon('folder')} ${esc(s.path || s.name || s.cid)}<button type="button" class="org-chip-x" data-org-pick-remove="${esc(s.cid)}" title="移除">×</button></span>`).join('');
  }

  function orgRenderPicker() {
    const box = document.getElementById('orgPickerBox');
    if (!box) return;
    const org = state.organize;
    const pick = org && org.pick;
    if (!pick) return;
    const isTarget = pick.mode === 'target';
    const curPath = orgPathText(pick.path);
    const curForbidden = orgPickForbidden(pick.cid, pick.path, pick.mode);
    const curName = pick.path.length ? pick.path[pick.path.length - 1].name : '';
    const curSelected = isTarget
      ? Boolean(pick.chosen && String(pick.chosen.cid) === String(pick.cid))
      : pick.selected.has(String(pick.cid));
    const crumbs = [`<button type="button" class="org-crumb" data-org-pick-crumb="-1">根目录</button>`]
      .concat(pick.path.map((p, i) => `<span class="org-crumb-sep">/</span><button type="button" class="org-crumb" data-org-pick-crumb="${i}">${esc(p.name || '')}</button>`))
      .join('');
    const dirs = pick.dirs || [];
    const rows = dirs.map((d) => {
      const id = String(d.id);
      const childPath = pick.path.concat([{ id, name: d.name || '' }]);
      const forb = orgPickForbidden(id, childPath, pick.mode);
      const sel = isTarget
        ? Boolean(pick.chosen && String(pick.chosen.cid) === id)
        : pick.selected.has(id);
      return `
        <div class="org-pick-row${sel ? ' on' : ''}">
          <button type="button" class="org-pick-name" data-org-pick-enter="${esc(id)}" data-org-pick-name="${esc(d.name || '')}" title="进入 ${esc(d.name || '')}">${icon('folder')} <span>${esc(d.name || '(未命名)')}</span></button>
          <span class="org-pick-actions">
            <button type="button" class="btn small ghost" data-org-pick-enter="${esc(id)}" data-org-pick-name="${esc(d.name || '')}">进入</button>
            <button type="button" class="btn small ${sel ? 'danger' : 'primary'}" data-org-pick-toggle="${esc(id)}" data-org-pick-name="${esc(d.name || '')}" ${forb ? `disabled title="${esc(forb)}"` : ''}>${isTarget ? (sel ? '当前目标' : '设为目标') : (sel ? '取消选择' : '选择')}</button>
          </span>
        </div>`;
    }).join('');
    box.innerHTML = `
      <div class="org-pick-bar">
        <div class="org-pick-crumbs">${crumbs}</div>
        <div class="org-pick-btns">
          <button type="button" class="btn small" data-org-pick-up ${pick.path.length ? '' : 'disabled'}>上一级</button>
          <button type="button" class="btn small ghost" data-org-pick-refresh>刷新</button>
          <button type="button" class="btn small ${curSelected ? 'danger' : 'primary'}" data-org-pick-toggle-cur ${curForbidden ? `disabled title="${esc(curForbidden)}"` : ''}>${isTarget ? (curSelected ? '当前目标' : '设为目标') : (curSelected ? '取消选择当前目录' : '选择当前目录')}</button>
        </div>
      </div>
      <div class="small muted org-pick-note">当前位置：${esc(curPath)}${curForbidden ? ` · <span class="org-danger-text">${esc(curForbidden)}</span>` : ''} · ${isTarget ? '可选择任意文件夹作为整理根目录（根目录也可选）；电影进其下「电影」，剧集进其下「电视剧」；来源不能与整理目标相同或互相包含。' : '只能选择文件夹；根目录、/电影、/电视剧及其子目录不可选；多个来源不能相同或互相包含。'}</div>
      ${pick.error ? `<div class="banner warn">加载目录失败：${esc(pick.error)} <button type="button" class="btn small" data-org-pick-refresh>重试</button></div>` : ''}
      <div class="org-pick-list">${pick.loading ? '<div class="small muted">正在加载目录…</div>' : (rows || '<div class="small muted">该目录下没有子目录。</div>')}</div>
      ${isTarget
        ? `<div class="org-pick-selected"><div class="small muted">当前整理目标：</div><div class="org-chips">${pick.chosen ? `<span class="tag ok org-chip">${icon('folder')} ${esc(pick.chosen.path || pick.chosen.name || '/')}</span>` : '<span class="small muted">尚未选择（默认网盘根目录）</span>'}</div></div>`
        : `<div class="org-pick-selected"><div class="small muted">已选来源（${pick.selected.size}）：</div><div class="org-chips" id="orgPickSelectedChips">${orgPickSelectedListHtml(pick)}</div></div>`}`;
  }

  async function orgPickEnter(cid, name) {
    const org = state.organize;
    const pick = org && org.pick;
    if (!pick) return;
    const id = String(cid);
    pick.path = pick.path.concat([{ id, name: name || '' }]);
    pick.cid = id;
    await orgPickLoad();
  }

  async function orgPickUp() {
    const org = state.organize;
    const pick = org && org.pick;
    if (!pick) return;
    if (pick.path.length <= 1) {
      pick.path = [];
      pick.cid = '0';
    } else {
      pick.path = pick.path.slice(0, -1);
      pick.cid = pick.path[pick.path.length - 1].id;
    }
    await orgPickLoad();
  }

  async function orgPickCrumb(idx) {
    const org = state.organize;
    const pick = org && org.pick;
    if (!pick) return;
    const i = Number(idx);
    if (!Number.isFinite(i) || i < 0) {
      pick.path = [];
      pick.cid = '0';
    } else {
      pick.path = pick.path.slice(0, i + 1);
      pick.cid = pick.path[pick.path.length - 1].id;
    }
    await orgPickLoad();
  }

  function orgPickToggle(cid, name) {
    const org = state.organize;
    const pick = org && org.pick;
    if (!pick) return;
    const id = String(cid);
    if (pick.mode === 'target') {
      let path = null;
      if (id === String(pick.cid)) path = pick.path.slice();
      else {
        const d = (pick.dirs || []).find((x) => String(x.id) === id);
        if (d) path = pick.path.concat([{ id, name: d.name || name || '' }]);
      }
      if (!path) return;
      const pstr = orgPathText(path) || '/';
      const nm = name || (path.length ? path[path.length - 1].name : '') || '网盘根目录';
      pick.chosen = { cid: id, name: nm, path: pstr };
      orgRenderPicker();
      return;
    }
    if (pick.selected.has(id)) {
      pick.selected.delete(id);
      orgRenderPicker();
      return;
    }
    let path = null;
    if (id === pick.cid) {
      path = pick.path.slice();
    } else {
      const d = (pick.dirs || []).find((x) => String(x.id) === id);
      if (d) path = pick.path.concat([{ id, name: d.name || name || '' }]);
    }
    if (!path) return;
    const forb = orgPickForbidden(id, path);
    if (forb) { toast(forb, 'error'); return; }
    const newPathStr = orgPathText(path);
    const targetDraft = org.targetDraft || {};
    if (orgPathsOverlap(newPathStr, targetDraft.path)) {
      toast(`不能与整理目标「${targetDraft.path}」相同或互相包含`, 'error');
      return;
    }
    for (const s of pick.selected.values()) {
      const sPath = s.path || '';
      if (!sPath) continue;
      if (sPath === newPathStr || newPathStr.startsWith(`${sPath}/`) || sPath.startsWith(`${newPathStr}/`)) {
        toast(`不能与已选来源「${sPath}」相同或互相包含`, 'error');
        return;
      }
    }
    pick.selected.set(id, { cid: id, name: name || (path[path.length - 1] && path[path.length - 1].name) || '', path: newPathStr });
    orgRenderPicker();
  }

  function orgPickToggleCurrent() {
    const org = state.organize;
    const pick = org && org.pick;
    if (!pick) return;
    if (pick.mode === 'target') {
      const name = pick.path.length ? pick.path[pick.path.length - 1].name : '网盘根目录';
      pick.chosen = { cid: String(pick.cid), name, path: orgPathText(pick.path) || '/' };
      orgRenderPicker();
      return;
    }
    if (String(pick.cid) === '0') { toast('不能选择网盘根目录作为来源', 'error'); return; }
    const name = pick.path.length ? pick.path[pick.path.length - 1].name : '';
    orgPickToggle(pick.cid, name);
  }

  function orgPickRemove(cid) {
    const org = state.organize;
    const pick = org && org.pick;
    if (!pick) return;
    pick.selected.delete(String(cid));
    orgRenderPicker();
  }

  function orgPickDone() {
    const org = state.organize;
    const pick = org && org.pick;
    if (!pick) return;
    if (pick.mode === 'target') {
      const chosen = pick.chosen || orgDefaultTargetDraft(org.settings);
      for (const s of org.sourceDraft || []) {
        if (orgPathsOverlap(chosen.path || '/', s.path || '')) {
          toast(`整理目标不能与来源「${s.path || s.name}」相同或互相包含`, 'error');
          return;
        }
      }
      org.targetDraft = { cid: String(chosen.cid || '0'), name: chosen.name || '网盘根目录', path: chosen.path || '/' };
      org.pick = null;
      closeModal(null);
      orgRefreshTargetBox();
      orgMarkSettingsDirty();
      toast(`整理目标已设为 ${orgSourceLabel(org.targetDraft)}（保存设置后生效）`, 'ok');
      return;
    }
    const chosen = Array.from(pick.selected.values()).map((s) => ({ cid: String(s.cid), name: s.name || '', path: s.path || '' }));
    for (let i = 0; i < chosen.length; i += 1) {
      const p = chosen[i].path || '';
      if (!p || p === '/' || ['/电影', '/电视剧'].some((x) => p === x || p.startsWith(`${x}/`))) {
        toast(`来源「${p || chosen[i].name || chosen[i].cid}」不合法，请移除`, 'error');
        return;
      }
      if (orgPathsOverlap(p, org.targetDraft && org.targetDraft.path)) {
        toast(`来源「${p}」不能与整理目标「${org.targetDraft.path}」相同或互相包含`, 'error');
        return;
      }
      for (let j = i + 1; j < chosen.length; j += 1) {
        const q = chosen[j].path || '';
        if (!q) continue;
        if (p === q || p.startsWith(`${q}/`) || q.startsWith(`${p}/`)) {
          toast(`来源「${p}」与「${q}」不能相同或互相包含`, 'error');
          return;
        }
      }
    }
    org.sourceDraft = chosen.slice(0, 30);
    org.pick = null;
    closeModal(null);
    orgRefreshSourceChips();
    orgMarkSettingsDirty();
    toast(chosen.length ? `已选择 ${chosen.length} 个来源文件夹（保存设置后生效）` : '已清空来源文件夹', 'ok');
  }

  // ---------------------------------------------------------- 设置表单

  function orgSettingsErrorText(err) {
    return orgErrorText(err);
  }

  function orgShowSettingsError(msg) {
    const org = state.organize;
    org.settingsError = msg || '';
    const el = document.getElementById('orgSaveError');
    if (!el) return;
    el.hidden = !msg;
    el.innerHTML = msg ? `<div class="banner warn">${esc(msg)}</div>` : '';
  }

  function orgMarkSettingsDirty() {
    const org = state.organize;
    org.settingsDirty = true;
    orgRefreshSaveBar();
  }

  function orgDiscardSettings() {
    const org = state.organize;
    org.settingsDirty = false;
    org.clearTmdbKey = false;
    org.clearTmdbProxy = false;
    org.settingsError = '';
    org.sourceDraft = orgDefaultSourceDraft(org.settings || {});
    org.targetDraft = orgDefaultTargetDraft(org.settings || {});
    org.tmdbMeta = orgMetaFromSettings(org.settings || {});
    if (state.view === 'organize' && org.tab === 'settings') {
      const tabEl = document.getElementById('orgTab');
      if (tabEl) tabEl.innerHTML = orgSettingsHtml();
      orgRefreshTmdbUi();
      orgSyncModeUi();
      orgSyncAutoFields();
      orgRefreshSaveBar();
    }
    toast('已放弃未保存的更改', 'ok');
  }

  function orgRefreshSaveBar() {
    const org = state.organize;
    if (!org || !org.settings) return;
    const running = Boolean(org.status && org.status.activeJob);
    const visible = Boolean(org.settingsDirty) && org.tab === 'settings' && org.subTab !== 'strategy';
    const bar = document.getElementById('orgSaveBar');
    if (bar) bar.hidden = !visible;
    const page = document.getElementById('orgPage');
    if (page) page.classList.toggle('has-savebar', visible);
    const btn = document.getElementById('orgSaveBtn');
    if (btn) btn.disabled = Boolean(org.saveBusy);
    const btnText = document.getElementById('orgSaveBtnText');
    if (btnText) btnText.textContent = org.saveBusy ? '保存中…' : '保存设置';
    const btnShort = document.getElementById('orgSaveBtnShort');
    if (btnShort) btnShort.textContent = org.saveBusy ? '保存中' : '保存';
    const note = document.getElementById('orgRunningNote');
    if (note) note.hidden = !running;
  }

  function orgRefreshTmdbUi() {
    const org = state.organize;
    const meta = org.tmdbMeta || {};
    const enabledEl = document.getElementById('orgTmdbEnabled');
    const tmdbOn = enabledEl ? enabledEl.checked : true;
    const bodyEl = document.getElementById('orgTmdbBody');
    if (bodyEl) bodyEl.hidden = !tmdbOn;
    const offEl = document.getElementById('orgTmdbOffNote');
    if (offEl) offEl.hidden = tmdbOn;
    const keyHint = document.getElementById('orgTmdbKeyHint');
    if (keyHint) {
      if (org.clearTmdbKey) keyHint.innerHTML = '<span class="org-danger-text">保存后将清除已保存的 TMDB API Key。</span>';
      else if (meta.tmdbKeyConfigured) keyHint.innerHTML = `当前已配置：<code>${esc(meta.tmdbKeyMasked || '••••••••')}</code>；输入新值会覆盖，留空保持不变。`;
      else keyHint.innerHTML = '尚未配置；还没有 Key？点击上方「申请 / 查看 API Key」登录 TMDB 免费申请 v3 Key。';
    }
    const proxyHint = document.getElementById('orgTmdbProxyHint');
    if (proxyHint) {
      if (org.clearTmdbProxy) proxyHint.innerHTML = '<span class="org-danger-text">保存后将清除已保存的 TMDB 代理。</span>';
      else if (meta.tmdbProxyConfigured) proxyHint.textContent = '当前代理已明文填入上方输入框，可直接修改；点「清除」后保存可删除。';
      else proxyHint.textContent = '未配置代理；留空表示不使用代理。';
    }
    const keyBtn = document.querySelector('[data-org-action="clear-tmdb-key"]');
    if (keyBtn) {
      keyBtn.classList.toggle('is-on', Boolean(org.clearTmdbKey));
      keyBtn.title = org.clearTmdbKey ? '取消清除' : '清除已保存的 Key';
    }
    const proxyBtn = document.querySelector('[data-org-action="clear-tmdb-proxy"]');
    if (proxyBtn) {
      proxyBtn.classList.toggle('is-on', Boolean(org.clearTmdbProxy));
      proxyBtn.title = org.clearTmdbProxy ? '取消清除' : '清除已保存的代理';
    }
    const keyInput = document.getElementById('orgTmdbKey');
    if (keyInput) {
      keyInput.disabled = Boolean(org.clearTmdbKey);
      if (org.clearTmdbKey) keyInput.value = '';
      keyInput.placeholder = meta.tmdbKeyConfigured ? `已配置（${meta.tmdbKeyMasked || '••••••••'}），留空不覆盖已保存的 Key` : '输入 TMDB API Key（v3）';
    }
    const proxyInput = document.getElementById('orgTmdbProxy');
    if (proxyInput) {
      proxyInput.disabled = Boolean(org.clearTmdbProxy);
      if (org.clearTmdbProxy) proxyInput.value = '';
      else if (meta.tmdbProxyConfigured && !proxyInput.value) proxyInput.value = meta.tmdbProxy || '';
      proxyInput.placeholder = '如 http://127.0.0.1:7890（留空不使用）';
    }
  }

  function orgSyncModeUi() {
    const checked = document.querySelector('input[name="orgMode"]:checked');
    const mode = checked && checked.value === 'copy' ? 'copy' : 'move';
    const hint = document.getElementById('orgCopyHint');
    if (hint) hint.hidden = mode !== 'copy';
    document.querySelectorAll('.org-radio').forEach((el) => {
      const r = el.querySelector('input[name="orgMode"]');
      el.classList.toggle('on', Boolean(r && r.checked));
    });
  }

  function orgSyncAutoFields() {
    const sel = document.getElementById('orgAutoScheduleMode');
    const cb = document.getElementById('orgAutoEnabled');
    const on = cb ? cb.checked : true;
    const daily = !sel || sel.value !== 'interval';
    const tf = document.getElementById('orgAutoTimeField');
    const hf = document.getElementById('orgAutoHoursField');
    if (tf) tf.hidden = !daily;
    if (hf) hf.hidden = daily;
    const body = document.getElementById('orgAutoBody');
    if (body) body.hidden = !on;
    const off = document.getElementById('orgAutoOffNote');
    if (off) off.hidden = on;
    const badge = document.getElementById('orgAutoBadge');
    if (badge) {
      if (!on) badge.textContent = '未开启';
      else if (!daily) badge.textContent = `每 ${Number((document.getElementById('orgAutoHours') || {}).value) || 24} 小时`;
      else badge.textContent = `每日 ${String((document.getElementById('orgAutoTime') || {}).value || '03:00')}`;
      badge.className = `tag ${on ? 'ok' : 'plain'}`;
    }
  }

  function orgSettingsHtml() {
    const org = state.organize;
    const s = org.settings || {};
    const meta = org.tmdbMeta || orgMetaFromSettings(s);
    const auto = s.auto || {};
    const schedule = auto.schedule || {};
    const mode = s.mode === 'copy' ? 'copy' : 'move';
    const mediaTypes = ['all', 'movie', 'tv'].includes(s.mediaTypes) ? s.mediaTypes : 'all';
    const running = Boolean(org.status && org.status.activeJob);
    const saveBusy = Boolean(org.saveBusy);
    const autoMode = auto.mode === 'execute-high-confidence' ? 'execute-high-confidence' : 'preview';
    const schedMode = schedule.mode === 'interval' ? 'interval' : 'daily';
    const extensions = Array.isArray(s.extensions) ? s.extensions : [];
    const excludeWords = Array.isArray(s.excludeWords) ? s.excludeWords : [];
    const sources = org.sourceDraft || [];
    const sub = ORG_SUBTABS.some((t) => t.id === org.subTab) ? org.subTab : 'basic';
    const tmdbOn = meta.tmdbEnabled !== false && (s.metadata || {}).tmdbEnabled !== false;
    const movieTpl = s.movieTemplate || ORG_DEFAULT_MOVIE_TEMPLATE;
    const tvTpl = s.tvTemplate || ORG_DEFAULT_TV_TEMPLATE;
    const lang = (s.metadata || {}).language || 'zh-CN';
    const langOptions = [['zh-CN', '简体中文 (zh-CN)'], ['zh-TW', '繁體中文 (zh-TW)'], ['en-US', 'English (en-US)'], ['ja-JP', '日本語 (ja-JP)'], ['ko-KR', '한국어 (ko-KR)']];
    if (lang && !langOptions.some(([v]) => v === lang)) langOptions.push([lang, lang]);
    const autoBadge = !auto.enabled ? '未开启' : (schedMode === 'interval' ? `每 ${schedule.hours || 24} 小时` : `每日 ${schedule.time || '03:00'}`);
    const srcBadge = (keys) => {
      if (keys && keys.tmdbProxyConfigured) return '';
      return '';
    };
    srcBadge();
    return `
      <div class="org-settings" id="orgSettings">
        ${orgSubtabsHtml()}
        <div class="org-running-note banner warn" id="orgRunningNote" ${running ? '' : 'hidden'}>当前有整理任务在运行或暂停中：保存时只提交「自动整理」设置，其它修改请等任务结束后再保存。</div>
        <div id="orgSaveError" ${org.settingsError ? '' : 'hidden'}>${org.settingsError ? `<div class="banner warn">${esc(org.settingsError)}</div>` : ''}</div>

        <div class="org-subpanel" data-org-panel="basic" ${sub === 'basic' ? '' : 'hidden'}>
          <div class="org-sub-stack">
            <section class="card org-card">
              <div class="org-card-head">
                <div class="org-card-title">来源与目标目录
                  <span class="strm-help" tabindex="0" title="来源限制：不能选择网盘根目录；不能选择「/电影」「/电视剧」或其子目录；不能与整理目标相同或互相包含；多个来源之间不能相同或互相包含；来源下的视频文件会被扫描并按设置整理（移动或复制）。">?</span>
                </div>
              </div>
              <div class="org-field-block">
                <div class="org-field-label-row">
                  <span class="org-field-label">来源目录（最多 30 个）</span>
                  <span class="small muted" id="orgSourceCount">${sources.length ? `已选择 ${sources.length} 个来源文件夹` : '尚未选择来源文件夹'}</span>
                </div>
                <div class="org-chips" id="orgSourceChips">${orgSourceChipsHtml()}</div>
                <div class="org-field-actions">
                  <button type="button" class="btn" data-org-action="pick-source">${icon('folderPlus')}添加来源</button>
                </div>
                <div class="hint">不可选根目录或目标目录，多来源不可互相包含</div>
              </div>
              <div class="org-target-box" id="orgTargetBox">${orgTargetBoxHtml()}</div>
            </section>

            <section class="card org-card">
              <div class="org-card-head"><div class="org-card-title">整理方式与选项</div></div>
              <div class="org-mode-options">
                <label class="org-radio ${mode === 'move' ? 'on' : ''}">
                  <input type="radio" name="orgMode" value="move" ${mode === 'move' ? 'checked' : ''}>
                  <span><b>移动 move</b><span class="small muted">源文件从原目录移走并重命名，不额外占用空间。默认。</span></span>
                </label>
                <label class="org-radio ${mode === 'copy' ? 'on' : ''}">
                  <input type="radio" name="orgMode" value="copy" ${mode === 'copy' ? 'checked' : ''}>
                  <span><b>复制 copy</b><span class="small muted">保留源文件，在目标目录生成一份新文件；会多占一份空间。</span></span>
                </label>
              </div>
              <div class="banner warn" id="orgCopyHint" ${mode === 'copy' ? '' : 'hidden'}>复制模式会在网盘里多占一份与来源视频等大的空间，请确认剩余容量充足。</div>
              <div class="strm-field">
                <label>媒体类型</label>
                <div class="org-seg" role="radiogroup" aria-label="媒体类型">
                  <label class="org-seg-item"><input type="radio" name="orgMediaTypes" value="all" ${mediaTypes === 'all' ? 'checked' : ''}><span>全部</span></label>
                  <label class="org-seg-item"><input type="radio" name="orgMediaTypes" value="movie" ${mediaTypes === 'movie' ? 'checked' : ''}><span>仅电影</span></label>
                  <label class="org-seg-item"><input type="radio" name="orgMediaTypes" value="tv" ${mediaTypes === 'tv' ? 'checked' : ''}><span>仅剧集</span></label>
                </div>
              </div>
              <div class="play-switch-list">
                <div class="play-switch-row">
                  <div class="play-switch-main">
                    <div class="play-switch-title">启用分类</div>
                    <div class="hint">按分类策略归入「/电影」「/电视剧」下的二级分类目录</div>
                  </div>
                  <label class="switch" title="启用分类"><input type="checkbox" id="orgCategoryEnabled" ${s.categoryEnabled !== false ? 'checked' : ''} aria-label="启用分类"><span class="switch-track"></span></label>
                </div>
                <div class="play-switch-row">
                  <div class="play-switch-main">
                    <div class="play-switch-title">允许覆盖同名文件</div>
                    <div class="hint">开启后旧文件移入 115 网盘回收站（可在回收站恢复）；关闭时同名文件标记为「冲突」并跳过</div>
                  </div>
                  <label class="switch" title="允许覆盖同名文件"><input type="checkbox" id="orgOverwrite" ${s.overwrite ? 'checked' : ''} aria-label="允许覆盖同名文件"><span class="switch-track"></span></label>
                </div>
              </div>
            </section>

            <section class="card org-card org-collapsible${org.filterOpen ? ' open' : ''}" id="orgFilterCard">
              <div class="org-card-head org-collapse-head strm-collapse-head" data-org-action="toggle-org-filters" role="button" tabindex="0" aria-expanded="${org.filterOpen ? 'true' : 'false'}">
                <div>
                  <div class="org-card-title">过滤规则</div>
                  <div class="org-card-sub">控制扫描的视频类型、体积与数量上限</div>
                </div>
                <div class="strm-collapse-right">
                  <span class="strm-summary" id="orgFilterSummary">${esc(orgFilterSummaryText())}</span>
                  <span class="strm-chevron">${icon('chevronDown')}</span>
                </div>
              </div>
              <div class="org-collapse-body strm-collapse-body" id="orgFilterBody" ${org.filterOpen ? '' : 'hidden'}>
                <div class="org-filter-grid">
                  <div class="field">
                    <label for="orgExtensions">视频扩展名</label>
                    <textarea id="orgExtensions" rows="2" spellcheck="false" placeholder="mkv, mp4, ts">${esc(extensions.join(', '))}</textarea>
                  </div>
                  <div class="field">
                    <label for="orgExcludeWords">排除词</label>
                    <textarea id="orgExcludeWords" rows="2" spellcheck="false" placeholder="sample&#10;trailer">${esc(excludeWords.join('\n'))}</textarea>
                  </div>
                </div>
                <div class="org-filter-nums">
                  <div class="strm-field">
                    <label for="orgMinSizeMB">最小大小</label>
                    <div class="strm-input-unit"><input id="orgMinSizeMB" type="number" min="0" step="1" value="${esc(s.minSizeMB != null ? s.minSizeMB : 50)}" /><span>MB</span></div>
                  </div>
                  <div class="strm-field">
                    <label for="orgMaxDepth">最大扫描深度</label>
                    <div class="strm-input-unit"><input id="orgMaxDepth" type="number" min="1" max="30" step="1" value="${esc(s.maxDepth != null ? s.maxDepth : 10)}" /><span>层</span></div>
                  </div>
                  <div class="strm-field">
                    <label for="orgMaxItems">最大视频数</label>
                    <div class="strm-input-unit"><input id="orgMaxItems" type="number" min="1" max="10000" step="1" value="${esc(s.maxItems != null ? s.maxItems : 2000)}" /><span>个</span></div>
                  </div>
                </div>
                <div class="hint">小于最小大小的视频会被过滤；超过最大视频数时扫描会失败并提示，请缩小来源或调大上限。</div>
              </div>
            </section>
          </div>
        </div>

        <div class="org-subpanel" data-org-panel="tmdb" ${sub === 'tmdb' ? '' : 'hidden'}>
          <div class="org-sub-stack">
            <section class="card org-card" id="orgTmdbCard">
              <div class="strm-card-head">
                <div>
                  <div class="org-card-title">TMDB 识别</div>
                  <div class="org-card-sub">启用后按 TMDB 识别片名、年份与分集信息；关闭后仅按文件名解析</div>
                </div>
                <label class="switch" title="启用 TMDB 识别">
                  <input type="checkbox" id="orgTmdbEnabled" ${tmdbOn ? 'checked' : ''} aria-label="启用 TMDB 识别" />
                  <span class="switch-track"></span>
                </label>
              </div>
              <div id="orgTmdbBody" class="org-tmdb-body" ${tmdbOn ? '' : 'hidden'}>
                <div class="org-form-grid2">
                  <div class="field">
                    <label for="orgTmdbKey">TMDB API Key（v3） <a class="org-link" href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">申请 / 查看 Key ↗</a></label>
                    <div class="org-input-clear">
                      <input id="orgTmdbKey" type="password" autocomplete="new-password" placeholder="${meta.tmdbKeyConfigured ? `已配置（${esc(meta.tmdbKeyMasked || '••••••••')}），留空不覆盖已保存的 Key` : '输入 TMDB API Key（v3）'}">
                      ${meta.tmdbKeyConfigured ? '<button type="button" class="org-clear-btn" data-org-action="clear-tmdb-key" title="清除已保存的 Key" aria-label="清除已保存的 Key">×</button>' : ''}
                    </div>
                    <div class="hint" id="orgTmdbKeyHint">${meta.tmdbKeyConfigured ? `当前已配置：<code>${esc(meta.tmdbKeyMasked || '••••••••')}</code>；输入新值会覆盖，留空保持不变。` : '尚未配置；还没有 Key？点击上方「申请 / 查看 Key」登录 TMDB 免费申请 v3 Key。'}</div>
                  </div>
                  <div class="field">
                    <label for="orgTmdbLanguage">首选语言</label>
                    <select id="orgTmdbLanguage">
                      ${langOptions.map(([v, label]) => `<option value="${esc(v)}" ${v === lang ? 'selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                  </div>
                  <div class="field">
                    <label for="orgTmdbBase">API 地址</label>
                    <input id="orgTmdbBase" value="${esc((s.metadata || {}).tmdbBase || 'https://api.themoviedb.org/3')}" placeholder="https://api.themoviedb.org/3">
                  </div>
                  <div class="field">
                    <label for="orgTmdbProxy">代理地址</label>
                    <div class="org-input-clear">
                      <input id="orgTmdbProxy" type="text" autocomplete="off" placeholder="http://127.0.0.1:7890，留空不使用" value="${esc(meta.tmdbProxy || '')}">
                      ${meta.tmdbProxyConfigured ? '<button type="button" class="org-clear-btn" data-org-action="clear-tmdb-proxy" title="清除已保存的代理" aria-label="清除已保存的代理">×</button>' : ''}
                    </div>
                    <div class="hint" id="orgTmdbProxyHint">${meta.tmdbProxyConfigured ? '当前代理已明文填入上方输入框，可直接修改；清除后保存可删除。' : '未配置代理；留空表示不使用代理。'}</div>
                  </div>
                </div>
                <div class="org-test-row">
                  <button type="button" class="btn small" data-org-action="tmdb-test">测试连接（用当前表单值，不自动保存）</button>
                </div>
                <div id="orgTmdbTestResult">${orgTmdbTestHtml()}</div>
              </div>
              <div class="org-disabled-note" id="orgTmdbOffNote" ${tmdbOn ? 'hidden' : ''}>当前仅按文件名解析（未启用 TMDB 识别）。</div>
            </section>

            <section class="card org-card" id="orgAutoCard">
              <div class="strm-card-head">
                <div>
                  <div class="org-card-title">自动整理定时任务 <span class="tag ${auto.enabled ? 'ok' : 'plain'}" id="orgAutoBadge">${esc(autoBadge)}</span></div>
                  <div class="org-card-sub">按计划在后台扫描来源；高置信度条目可自动执行</div>
                </div>
                <label class="switch" title="启用自动整理">
                  <input type="checkbox" id="orgAutoEnabled" ${auto.enabled ? 'checked' : ''} aria-label="启用自动整理" />
                  <span class="switch-track"></span>
                </label>
              </div>
              <div id="orgAutoBody" class="org-auto-body" ${auto.enabled ? '' : 'hidden'}>
                <div class="org-auto-grid">
                  <div class="field">
                    <label for="orgAutoMode">自动模式</label>
                    <select id="orgAutoMode">
                      <option value="preview" ${autoMode === 'preview' ? 'selected' : ''}>仅预览（只生成计划不执行）</option>
                      <option value="execute-high-confidence" ${autoMode === 'execute-high-confidence' ? 'selected' : ''}>自动执行高置信度</option>
                    </select>
                  </div>
                  <div class="field">
                    <label for="orgAutoScheduleMode">调度方式</label>
                    <select id="orgAutoScheduleMode">
                      <option value="daily" ${schedMode === 'daily' ? 'selected' : ''}>每日定时</option>
                      <option value="interval" ${schedMode === 'interval' ? 'selected' : ''}>固定间隔</option>
                    </select>
                  </div>
                  <div class="field" id="orgAutoTimeField" ${schedMode === 'daily' ? '' : 'hidden'}>
                    <label for="orgAutoTime">每日时间</label>
                    <input id="orgAutoTime" type="time" value="${esc(schedule.time || '03:00')}">
                  </div>
                  <div class="field" id="orgAutoHoursField" ${schedMode === 'interval' ? '' : 'hidden'}>
                    <label for="orgAutoHours">间隔</label>
                    <div class="strm-input-unit"><input id="orgAutoHours" type="number" min="1" max="168" step="1" value="${esc(schedule.hours != null ? schedule.hours : 24)}" /><span>小时</span></div>
                  </div>
                </div>
                <div class="hint">自动执行只处理 ready 且无覆盖、无待确认的条目，其余留在预览中等待人工确认；触发 115 限流会自动暂停或中断并按计划重试。</div>
                <div class="org-auto-status" id="orgAutoStatus">${orgAutoStatusHtml()}</div>
              </div>
              <div class="org-disabled-note" id="orgAutoOffNote" ${auto.enabled ? 'hidden' : ''}>自动整理未开启；打开右侧开关后可配置自动模式与调度时间。</div>
            </section>
          </div>
        </div>

        <div class="org-subpanel" data-org-panel="templates" ${sub === 'templates' ? '' : 'hidden'}>
          <section class="card org-card">
            <div class="org-card-head">
              <div class="org-card-title">命名模板</div>
              <div class="org-card-sub">模板用 <code>/</code> 分隔目录与文件名，支持 <code>{{变量}}</code> 与 <code>{% if 变量 %}…{% endif %}</code> 条件</div>
            </div>
            <div class="org-template-grid">
              <div class="field org-tpl-block">
                <div class="org-field-head"><label for="orgMovieTemplate">电影模板</label><button type="button" class="btn small ghost" data-org-action="reset-movie-template">恢复默认</button></div>
                <textarea id="orgMovieTemplate" class="org-template" rows="4" spellcheck="false">${esc(movieTpl)}</textarea>
                <div class="org-tpl-preview" id="orgMoviePreview">${esc(orgTemplatePreviewText(movieTpl, 'movie'))}</div>
              </div>
              <div class="field org-tpl-block">
                <div class="org-field-head"><label for="orgTvTemplate">剧集模板</label><button type="button" class="btn small ghost" data-org-action="reset-tv-template">恢复默认</button></div>
                <textarea id="orgTvTemplate" class="org-template" rows="4" spellcheck="false">${esc(tvTpl)}</textarea>
                <div class="org-tpl-preview" id="orgTvPreview">${esc(orgTemplatePreviewText(tvTpl, 'tv'))}</div>
              </div>
            </div>
            <div class="org-vars-block">
              <div class="org-field-label">常用变量 <span class="small muted">点击插入到当前聚焦的模板光标处</span></div>
              ${orgTemplateVarsHtml()}
            </div>
          </section>
        </div>

        <div class="org-subpanel" data-org-panel="strategy" ${sub === 'strategy' ? '' : 'hidden'}>
          ${orgStrategyCardHtml()}
        </div>

        <div class="strm-savebar org-savebar" id="orgSaveBar" ${org.settingsDirty && sub !== 'strategy' ? '' : 'hidden'}>
          <div class="strm-savebar-info"><span class="strm-save-dot"></span><span id="orgSaveNotice"><span class="only-desktop">配置已修改（保存后需重新扫描预览）</span><span class="only-mobile">有未保存修改</span></span></div>
          <div class="strm-savebar-actions">
            <button type="button" class="btn ghost" data-org-action="discard-settings"><span class="only-desktop">放弃更改</span><span class="only-mobile">放弃</span></button>
            <button type="button" class="btn primary" id="orgSaveBtn" data-org-action="save-settings" ${saveBusy ? 'disabled' : ''}><span id="orgSaveBtnText" class="only-desktop">${saveBusy ? '保存中…' : '保存设置'}</span><span id="orgSaveBtnShort" class="only-mobile">${saveBusy ? '保存中' : '保存'}</span></button>
          </div>
        </div>
      </div>`;
  }

  function orgReadForm() {
    const org = state.organize;
    const running = Boolean(org.status && org.status.activeJob);
    // 自动整理：任务运行中也可保存
    const autoEnabled = Boolean((document.getElementById('orgAutoEnabled') || {}).checked);
    const autoModeEl = document.getElementById('orgAutoMode');
    const autoMode = autoModeEl && autoModeEl.value === 'execute-high-confidence' ? 'execute-high-confidence' : 'preview';
    const schedModeEl = document.getElementById('orgAutoScheduleMode');
    const schedMode = schedModeEl && schedModeEl.value === 'interval' ? 'interval' : 'daily';
    const timeEl = document.getElementById('orgAutoTime');
    const hoursEl = document.getElementById('orgAutoHours');
    const time = timeEl ? String(timeEl.value || '') : '03:00';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, error: '自动整理时间格式应为 HH:MM' };
    const hours = hoursEl ? Number(hoursEl.value) : 24;
    if (!Number.isFinite(hours) || hours < 1 || hours > 168) return { ok: false, error: '自动整理间隔必须在 1-168 小时之间' };
    const auto = { enabled: autoEnabled, mode: autoMode, schedule: { mode: schedMode, time, hours: Math.round(hours) } };
    if (running) return { ok: true, payload: { auto } };

    const sources = (org.sourceDraft || []).map((f) => ({ cid: String(f.cid), name: f.name || '', path: f.path || '' })).filter((f) => f.cid);
    if (!sources.length) return { ok: false, error: '请至少选择一个来源文件夹' };
    const targetDraft = orgDefaultTargetDraft({ targetRoot: org.targetDraft || { cid: '0' } });
    if (targetDraft.cid !== '0' && !targetDraft.path) return { ok: false, error: '请重新选择整理目标文件夹' };
    if (targetDraft.cid !== '0') {
      for (const src of sources) {
        const sp = src.path || '';
        if (!sp) continue;
        if (sp === targetDraft.path || sp.startsWith(`${targetDraft.path}/`) || targetDraft.path.startsWith(`${sp}/`)) {
          return { ok: false, error: `来源「${sp}」不能与整理目标「${targetDraft.path}」相同或互相包含` };
        }
      }
    }

    const modeEl = document.querySelector('input[name="orgMode"]:checked');
    const mode = modeEl && modeEl.value === 'copy' ? 'copy' : 'move';
    const mtEl = document.querySelector('input[name="orgMediaTypes"]:checked');
    const mediaTypes = mtEl && ['all', 'movie', 'tv'].includes(mtEl.value) ? mtEl.value : 'all';
    const categoryEnabled = Boolean((document.getElementById('orgCategoryEnabled') || {}).checked);
    const overwrite = Boolean((document.getElementById('orgOverwrite') || {}).checked);
    const movieTemplate = String(((document.getElementById('orgMovieTemplate') || {}).value) || '').trim();
    const tvTemplate = String(((document.getElementById('orgTvTemplate') || {}).value) || '').trim();
    if (!movieTemplate) return { ok: false, error: '电影模板不能为空' };
    if (!tvTemplate) return { ok: false, error: '剧集模板不能为空' };
    const extensions = String(((document.getElementById('orgExtensions') || {}).value) || '')
      .split(/[,，\s]+/)
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean)
      .map((x) => (x.startsWith('.') ? x : `.${x}`));
    if (!extensions.length) return { ok: false, error: '至少保留一个视频扩展名' };
    const excludeWords = String(((document.getElementById('orgExcludeWords') || {}).value) || '')
      .split(/[,，\n]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const minSizeMB = Number((document.getElementById('orgMinSizeMB') || {}).value);
    const maxDepth = Number((document.getElementById('orgMaxDepth') || {}).value);
    const maxItems = Number((document.getElementById('orgMaxItems') || {}).value);
    if (!Number.isFinite(minSizeMB) || minSizeMB < 0) return { ok: false, error: '最小大小必须是不小于 0 的数字' };
    if (!Number.isFinite(maxDepth) || maxDepth < 1 || maxDepth > 30) return { ok: false, error: '最大扫描深度必须在 1-30 之间' };
    if (!Number.isFinite(maxItems) || maxItems < 1 || maxItems > 10000) return { ok: false, error: '最大视频数必须在 1-10000 之间' };

    const tmdbEnabled = Boolean((document.getElementById('orgTmdbEnabled') || {}).checked);
    const keyEl = document.getElementById('orgTmdbKey');
    const keyVal = keyEl ? String(keyEl.value || '').trim() : '';
    const baseEl = document.getElementById('orgTmdbBase');
    const tmdbBase = String((baseEl && baseEl.value) || '').trim();
    if (tmdbBase && !/^https?:\/\//i.test(tmdbBase)) return { ok: false, error: 'TMDB API 地址必须以 http:// 或 https:// 开头' };
    const proxyEl = document.getElementById('orgTmdbProxy');
    const proxyVal = proxyEl ? String(proxyEl.value || '').trim() : '';
    if (proxyVal && !/^https?:\/\//i.test(proxyVal)) return { ok: false, error: 'TMDB 代理地址必须以 http:// 或 https:// 开头' };
    const langEl = document.getElementById('orgTmdbLanguage');
    const language = String((langEl && langEl.value) || '').trim() || 'zh-CN';

    const metadata = { tmdbEnabled, tmdbBase: tmdbBase || 'https://api.themoviedb.org/3', language };
    if (keyVal) metadata.tmdbKey = keyVal;
    else if (org.clearTmdbKey) metadata.clearTmdbKey = true;
    if (proxyVal) metadata.tmdbProxy = proxyVal;
    else if (org.clearTmdbProxy) metadata.clearTmdbProxy = true;

    return {
      ok: true,
      payload: {
        targetRoot: { cid: targetDraft.cid, name: targetDraft.name, path: targetDraft.path },
        sourceFolders: sources,
        mode,
        mediaTypes,
        categoryEnabled,
        movieTemplate,
        tvTemplate,
        overwrite,
        extensions,
        excludeWords,
        minSizeMB: Math.round(minSizeMB),
        maxDepth: Math.round(maxDepth),
        maxItems: Math.round(maxItems),
        metadata,
        auto,
      },
    };
  }

  async function saveOrganizeSettings() {
    const org = state.organize;
    if (org.saveBusy) return;
    orgShowSettingsError('');
    const parsed = orgReadForm();
    if (!parsed.ok) {
      orgShowSettingsError(parsed.error);
      toast(parsed.error, 'error');
      return;
    }
    const payload = parsed.payload;
    const running = Boolean(org.status && org.status.activeJob);
    if (!running && payload.overwrite && !(org.settings && org.settings.overwrite)) {
      const ok = await confirmDialog('确认开启覆盖旧文件', '开启后，目标位置已存在的同名文件会被新文件覆盖，旧文件将进入 115 网盘回收站（可在回收站恢复）。是否继续保存？');
      if (!ok) return;
    }
    org.saveBusy = true;
    orgRefreshSaveBar();
    try {
      const data = await api('/api/organize/settings', { method: 'POST', body: payload });
      if (data && data.settings) org.settings = data.settings;
      if (data && data.strategy && typeof data.strategy === 'object') {
        org.strategy = data.strategy;
        if (typeof data.strategy.yaml === 'string') org.strategyYaml = data.strategy.yaml;
        org.strategyError = '';
      }
      org.tmdbMeta = orgMetaFromSettings(org.settings);
      org.sourceDraft = orgDefaultSourceDraft(org.settings);
      org.targetDraft = orgDefaultTargetDraft(org.settings);
      org.clearTmdbKey = false;
      org.clearTmdbProxy = false;
      org.settingsError = '';
      org.settingsDirty = false;
      org.history = { loaded: false, loading: false, error: '', items: [], detailId: '', detail: null, detailLoading: false, detailError: '' };
      org.saveBusy = false;
      await loadOrganize({ forceStrategy: true });
      if (state.view === 'organize') renderOrganize();
      toast('设置已保存', 'ok');
    } catch (err) {
      org.saveBusy = false;
      if (err && err.needLogin) { showLogin(); return; }
      const msg = orgSettingsErrorText(err);
      orgShowSettingsError(msg);
      orgRefreshSaveBar();
      toast(`保存失败：${msg}`, 'error');
    }
  }

  // ---------------------------------------------------------- TMDB 测试连接

  function orgTmdbTestHtml() {
    const t = state.organize.tmdbTest;
    if (!t) return '';
    if (t.loading) return '<div class="banner org-result">正在测试 TMDB 连接…</div>';
    if (t.error) return `<div class="banner warn">测试失败：${esc(t.error)}</div>`;
    const r = t.result || {};
    if (r.ok) {
      return `<div class="banner ok">${icon('check')} ${esc(r.message || 'TMDB 连接成功')}${r.latencyMs != null ? `（${esc(r.latencyMs)} ms）` : ''}${r.source ? ` · 来源：${esc(r.source)}` : ''}</div>`;
    }
    return `<div class="banner warn">${icon('x')} 连接失败：${esc(r.message || r.error || '未知错误')}${r.code ? ` [${esc(r.code)}]` : ''}${r.detail ? `（${esc(r.detail)}）` : ''}</div>`;
  }

  function orgRefreshTmdbTest() {
    const el = document.getElementById('orgTmdbTestResult');
    if (el) el.innerHTML = orgTmdbTestHtml();
  }

  async function testOrganizeTmdb() {
    const org = state.organize;
    if (org.tmdbTest && org.tmdbTest.loading) return;
    const body = {};
    const keyEl = document.getElementById('orgTmdbKey');
    const keyVal = keyEl ? String(keyEl.value || '').trim() : '';
    if (keyVal) body.tmdbKey = keyVal;
    if (org.clearTmdbKey) body.clearTmdbKey = true;
    const baseEl = document.getElementById('orgTmdbBase');
    const tmdbBase = String((baseEl && baseEl.value) || '').trim();
    if (tmdbBase) body.tmdbBase = tmdbBase;
    const proxyEl = document.getElementById('orgTmdbProxy');
    const proxyVal = proxyEl ? String(proxyEl.value || '').trim() : '';
    if (proxyVal) body.tmdbProxy = proxyVal;
    if (org.clearTmdbProxy) body.clearTmdbProxy = true;
    org.tmdbTest = { loading: true };
    orgRefreshTmdbTest();
    try {
      const res = await api('/api/organize/tmdb/test', { method: 'POST', body });
      org.tmdbTest = { result: res && typeof res === 'object' ? res : { ok: true, message: '连接成功' } };
    } catch (err) {
      if (err && err.needLogin) { org.tmdbTest = null; orgRefreshTmdbTest(); showLogin(); return; }
      org.tmdbTest = { error: orgErrorText(err) };
    }
    orgRefreshTmdbTest();
  }

  // ---------------------------------------------------------- 模板默认值

  function orgResetTemplate(which) {
    const id = which === 'tv' ? 'orgTvTemplate' : 'orgMovieTemplate';
    const el = document.getElementById(id);
    if (!el) return;
    el.value = which === 'tv' ? ORG_DEFAULT_TV_TEMPLATE : ORG_DEFAULT_MOVIE_TEMPLATE;
    state.organize.lastTemplateId = id;
    el.focus();
    orgUpdateTemplatePreview();
    orgMarkSettingsDirty();
    toast(`${which === 'tv' ? '剧集' : '电影'}模板已恢复默认（尚未保存）`, 'ok');
  }

  // ============================================================ 影视整理 · 扫描预览

  function orgItemEpisodeText(it) {
    if (!it || it.mediaType !== 'tv') return '';
    const s = it.season != null && it.season !== '' ? `S${String(it.season).padStart(2, '0')}` : '';
    let e = '';
    if (it.episode != null && it.episode !== '') {
      const a = String(it.episode).padStart(2, '0');
      if (it.episodeEnd != null && it.episodeEnd !== '' && String(it.episodeEnd) !== String(it.episode)) {
        e = `E${a}-E${String(it.episodeEnd).padStart(2, '0')}`;
      } else {
        e = `E${a}`;
      }
    }
    const base = [s, e].filter(Boolean).join('');
    if (it.episodeTitle) return base ? `${base} · ${it.episodeTitle}` : it.episodeTitle;
    return base;
  }

  function orgItemConflictText(it) {
    if (!it) return '';
    const c = it.conflict;
    if (!c) return it.status === 'conflict' ? '存在冲突，需先解决' : '';
    if (typeof c === 'string') return c;
    if (c.detail) return String(c.detail);
    if (c.message) return String(c.message);
    const t = c.type || c.code || '';
    const map = {
      'invalid-path': '目标路径非法',
      'target-is-file': '目标目录位置被同名文件占用',
      'target-exists': '目标位置已存在同名文件',
      'source-name-exists': '目标目录已有与源文件同名的文件',
      'same-file': '源文件与目标是同一个文件',
      'check-failed': '冲突检查失败（无法确认目标是否存在）',
    };
    return map[t] || String(t || '存在冲突');
  }

  function orgItemErrorText(it) {
    if (!it || !it.error) return '';
    const e = it.error;
    if (typeof e === 'string') return e;
    if (typeof e === 'object') return String(e.message || e.code || '') || '未知错误';
    return String(e);
  }

  function orgItemStatusInfo(it) {
    const status = (it && it.status) || 'unknown';
    const info = ORG_ITEM_STATUS[status] || { label: status || '未知', tone: 'plain' };
    return info;
  }

  function orgItemStatusTag(status) {
    const info = ORG_ITEM_STATUS[status] || { label: status || '未知', tone: 'plain' };
    return `<span class="tag ${info.tone}">${esc(info.label)}</span>`;
  }

  function orgScanningNow() {
    const org = state.organize;
    const st = org.status || {};
    const plan = org.plan;
    if (org.scanBusy) return true;
    if (st.activeJob && ['queued', 'scanning'].includes(st.activeJob.state)) return true;
    if (plan && ['queued', 'scanning'].includes(plan.state)) return true;
    if (org.scanPending && Date.now() - org.scanPending < 6000) return true;
    return false;
  }

  function orgLinkageHtml(linkage) {
    if (!linkage || typeof linkage !== 'object') return '';
    const tone = (v) => (v === 'ok' ? 'ok' : v === 'failed' ? 'danger' : v === 'partial' ? 'warn' : 'plain');
    const label = (v) => (v === 'ok' ? '已更新' : v === 'failed' ? '失败' : v === 'partial' ? '部分完成' : v === 'skipped' ? '未涉及' : (v || '—'));
    const bits = [];
    if (linkage.index) bits.push(`<span class="tag ${tone(linkage.index)}">网盘索引：${esc(label(linkage.index))}</span>`);
    if (linkage.strm) bits.push(`<span class="tag ${tone(linkage.strm)}">STRM 目录：${esc(label(linkage.strm))}</span>`);
    if (linkage.mediaProxy) bits.push(`<span class="tag ${tone(linkage.mediaProxy)}">媒体反代缓存：${esc(label(linkage.mediaProxy))}</span>`);
    const details = Array.isArray(linkage.details) ? linkage.details.filter(Boolean).map((d) => String(d)) : [];
    if (!bits.length && !details.length) return '';
    return `<div class="org-linkage"><div class="org-linkage-tags">${bits.join('')}</div>${details.length ? `<div class="small muted org-linkage-detail">${details.slice(0, 8).map((d) => esc(d)).join('；')}${details.length > 8 ? '…' : ''}</div>` : ''}</div>`;
  }

  function orgPlanWarningsHtml(warnings) {
    const list = Array.isArray(warnings) ? warnings.map((w) => (typeof w === 'string' ? w : (w && (w.message || w.code)) || String(w))).filter(Boolean) : [];
    if (!list.length) return '';
    return `<div class="banner warn org-warnings"><b>提示（${list.length}）：</b><ul>${list.slice(0, 8).map((w) => `<li>${esc(w)}</li>`).join('')}${list.length > 8 ? `<li>…另有 ${list.length - 8} 条</li>` : ''}</ul></div>`;
  }

  function orgPlanSummaryHtml(plan) {
    if (!plan) return '';
    const org = state.organize;
    const st = org.status || {};
    const active = st.activeJob || null;
    const c = plan.counts || {};
    const items = Array.isArray(plan.items) ? plan.items : [];
    const est = plan.estimated || {};
    const stateName = plan.state || '';
    const phaseText = ORG_PHASE_TEXT[plan.phase] || plan.phase || '';
    const scanning = ['queued', 'scanning'].includes(stateName) || orgScanningNow();
    const executing = ['executing', 'running', 'paused', 'paused-by-throttle'].includes(stateName);
    const terminal = ['completed', 'failed', 'cancelled', 'interrupted', 'rate-limited'].includes(stateName);
    const stale = Boolean(plan.stale);
    const staleReason = plan.staleReason ? (ORG_STALE_TEXT[plan.staleReason] || plan.staleReason) : '规则或设置已变化';
    const progress = orgScanProgressInfo();
    const num = (v) => Number(v) || 0;
    const doneN = items.filter((it) => ['done', 'partial', 'failed', 'skipped', 'unknown'].includes(it.status)).length;
    const execPct = items.length ? Math.floor((doneN / items.length) * 100) : 0;
    const errText = plan.error ? (typeof plan.error === 'string' ? plan.error : (plan.error.message || plan.error.code || '')) : '';
    return `
      <section class="card wide org-plan-card" id="orgPlanCard">
        <div class="org-plan-head">
          <div class="org-plan-title">
            <h3>当前计划 <span class="mono org-plan-id">${esc(plan.jobId || '')}</span></h3>
            <div class="org-plan-tags">
              <span class="tag ${plan.auto ? 'warn' : 'plain'}">${plan.auto ? '自动整理' : '手动扫描'}</span>
              <span class="tag ${orgToneForState(stateName)}">${esc(ORG_STATE_TEXT[stateName] || stateName || '—')}</span>
              ${phaseText && (scanning || executing) ? `<span class="tag plain">${esc(phaseText)}</span>` : ''}
              ${stale ? '<span class="tag danger">已过期</span>' : ''}
            </div>
          </div>
          <div class="small muted">创建于 ${esc(orgTime(plan.createdAt))}${plan.updatedAt ? ` · 更新于 ${esc(orgTime(plan.updatedAt))}` : ''}</div>
        </div>
        ${stale ? `<div class="banner warn">计划已过期：${esc(staleReason)}。请重新扫描后再执行；旧计划的勾选与修正不会用于新计划。</div>` : ''}
        ${scanning ? `<div class="banner org-result"><div class="org-scan-line"><span class="tag warn">扫描中</span> ${esc(progress && progress.text ? progress.text : (active && active.phase === 'scan' ? '正在扫描来源文件夹…' : '正在准备扫描…'))}</div>${progress && progress.pct != null ? `<div class="progress"><i style="width:${progress.pct}%"></i></div>` : ''}</div>` : ''}
        ${executing ? `<div class="org-exec-progress"><div class="org-scan-line"><span class="tag warn">执行中</span> 已处理 ${doneN}/${items.length} 项（完成 ${num(c.done)}，部分 ${num(c.partial)}，失败 ${num(c.failed)}，跳过 ${num(c.skipped)}）</div><div class="progress"><i style="width:${execPct}%"></i></div></div>` : ''}
        ${errText ? `<div class="banner warn">任务错误：${esc(errText)}</div>` : ''}
        <div class="org-summary-grid">
          <div class="org-stat"><span class="org-stat-num">${esc(items.length)}</span><span class="org-stat-label">条目</span></div>
          <div class="org-stat"><span class="org-stat-num org-ok-text">${esc(num(c.ready))}</span><span class="org-stat-label">就绪</span></div>
          <div class="org-stat"><span class="org-stat-num org-warn-text">${esc(num(c.needsConfirm))}</span><span class="org-stat-label">待确认</span></div>
          <div class="org-stat"><span class="org-stat-num org-danger-text">${esc(num(c.conflicts))}</span><span class="org-stat-label">冲突</span></div>
          <div class="org-stat"><span class="org-stat-num">${esc(num(c.excluded))}</span><span class="org-stat-label">已排除</span></div>
          <div class="org-stat"><span class="org-stat-num org-ok-text">${esc(num(c.done))}</span><span class="org-stat-label">已完成</span></div>
          <div class="org-stat"><span class="org-stat-num org-danger-text">${esc(num(c.failed))}</span><span class="org-stat-label">失败</span></div>
          <div class="org-stat"><span class="org-stat-num">${esc(num(c.skipped))}</span><span class="org-stat-label">已跳过 / 未知</span></div>
        </div>
        <div class="org-plan-meta small muted">
          <span>动作：${plan.items && plan.items[0] && plan.items[0].action === 'copy' ? '复制（copy）' : '移动（move）'}</span>
          ${est.batches != null ? `<span>预计批次：${esc(num(est.batches))}</span>` : ''}
          ${est.requests != null ? `<span>预计请求：${esc(num(est.requests))}</span>` : ''}
          ${est.seconds != null ? `<span>预计耗时：约 ${esc(num(est.seconds))} 秒</span>` : ''}
          ${plan.sourceFolders && plan.sourceFolders.length ? `<span>来源：${esc(plan.sourceFolders.map((s) => orgSourceLabel(s)).slice(0, 3).join('、'))}${plan.sourceFolders.length > 3 ? ` 等 ${plan.sourceFolders.length} 个` : ''}</span>` : ''}
        </div>
        ${orgPlanWarningsHtml(plan.warnings)}
        ${terminal ? orgLinkageHtml(plan.linkage) : ''}
      </section>`;
  }

  function orgResultHtml(plan) {
    if (!plan) return '';
    const stateName = plan.state || '';
    const terminal = ['completed', 'failed', 'cancelled', 'interrupted', 'rate-limited'].includes(stateName);
    if (!terminal) return '';
    const c = plan.counts || {};
    const num = (v) => Number(v) || 0;
    const items = Array.isArray(plan.items) ? plan.items : [];
    const failed = items.filter((it) => ['failed', 'unknown', 'partial'].includes(it.status));
    const tone = stateName === 'completed' ? 'ok' : (stateName === 'failed' || stateName === 'interrupted' || stateName === 'rate-limited' ? 'danger' : 'warn');
    const titleMap = {
      completed: '整理完成',
      failed: '任务失败',
      cancelled: '任务已取消',
      interrupted: '任务被中断',
      'rate-limited': '触发限流，任务被中断',
    };
    const extra = stateName === 'rate-limited'
      ? '可稍后在「风控与限流」中调整限流参数，等待冷却结束后重试失败项或重新扫描。'
      : stateName === 'interrupted'
        ? '任务可能因重启或异常中断；已完成条目不会回滚，可重试失败项。'
        : stateName === 'failed'
          ? '请查看错误信息与条目状态；修复后重试失败项或重新扫描。'
          : '';
    const errText = plan.error ? (typeof plan.error === 'string' ? plan.error : (plan.error.message || plan.error.code || '')) : '';
    return `
      <section class="card wide org-result-card">
        <div class="banner ${tone === 'ok' ? 'ok' : tone === 'danger' ? 'danger' : 'warn'} org-result-banner">
          <div class="org-result-title">${esc(titleMap[stateName] || ORG_STATE_TEXT[stateName] || stateName)}${plan.finishedAt ? ` · ${esc(orgTime(plan.finishedAt))}` : ''}</div>
          <div class="org-result-counts">
            <span class="tag ok">完成 ${esc(num(c.done))}</span>
            <span class="tag warn">部分完成 ${esc(num(c.partial))}</span>
            <span class="tag danger">失败 ${esc(num(c.failed))}</span>
            <span class="tag plain">已跳过 ${esc(num(c.skipped))}</span>
            <span class="tag plain">结果未知 ${esc(num(c.unknown))}</span>
          </div>
          ${errText ? `<div class="org-result-error">错误：${esc(errText)}</div>` : ''}
          ${extra ? `<div class="small">${esc(extra)}</div>` : ''}
          ${failed.length ? `<div class="org-result-actions"><button type="button" class="btn small" data-org-action="retry-failed" ${org.retryBusy ? 'disabled' : ''}>${org.retryBusy ? '重试中…' : `重试失败项（${failed.length}）`}</button></div>` : ''}
        </div>
        ${orgLinkageHtml(plan.linkage)}
      </section>`;
  }

  function orgSelectionInfoText() {
    const org = state.organize;
    const plan = org.plan;
    const items = plan && Array.isArray(plan.items) ? plan.items : [];
    const selected = orgSelectedItems();
    const pickable = items.filter(orgSelectable).length;
    const ow = selected.filter(orgItemHasOverwrite).length;
    const skipped = items.filter((it) => orgSelectable(it) && !org.selected.has(String(it.id))).length;
    const conflict = items.filter((it) => it.conflict || it.status === 'conflict').length;
    const parts = [`已选 <b>${selected.length}</b> / 可选 ${pickable}`];
    if (ow) parts.push(`<span class="org-danger-text">其中将覆盖 ${ow} 项（执行时需二次确认）</span>`);
    if (skipped) parts.push(`未选的 ${skipped} 项执行时会标记为「已跳过」`);
    if (conflict) parts.push(`冲突 ${conflict} 项不可选`);
    if (org.selectionTouched) parts.push('<span class="tag plain">已手动调整</span>');
    return parts.join(' · ');
  }

  function orgUpdateSelUi() {
    const org = state.organize;
    const info = document.getElementById('orgSelInfo');
    if (info) info.innerHTML = orgSelectionInfoText();
    const btn = document.getElementById('orgExecBtn');
    const plan = org.plan;
    if (btn && plan) {
      const st = org.status || {};
      const active = st.activeJob || null;
      const executable = plan.state === 'preview' && !plan.stale && !active;
      const selected = orgSelectedItems();
      btn.disabled = !(executable && selected.length && !org.execBusy);
      btn.textContent = org.execBusy ? '提交中…' : `执行选中（${selected.length}）`;
    }
  }

  function orgApplySelectionDom() {
    const org = state.organize;
    const tabEl = document.getElementById('orgTab');
    if (!tabEl) return;
    tabEl.querySelectorAll('input[data-org-select]').forEach((cb) => {
      cb.checked = org.selected.has(String(cb.dataset.orgSelect));
    });
    tabEl.querySelectorAll('tr[data-org-item]').forEach((tr) => {
      tr.classList.toggle('sel', org.selected.has(String(tr.dataset.orgItem)));
    });
  }

  function orgToggleItem(id, checked) {
    const org = state.organize;
    const key = String(id);
    const plan = org.plan;
    const items = plan && Array.isArray(plan.items) ? plan.items : [];
    const it = items.find((x) => String(x.id) === key);
    if (!it || !orgSelectable(it)) {
      orgApplySelectionDom();
      return;
    }
    if (checked) org.selected.add(key);
    else org.selected.delete(key);
    org.selectionTouched = true;
    orgApplySelectionDom();
    orgUpdateSelUi();
  }

  function orgSelectAllReady() {
    const org = state.organize;
    const plan = org.plan;
    if (!plan || plan.state !== 'preview' || plan.stale) {
      toast('只有预览中且未过期的计划可以调整勾选', 'error');
      return;
    }
    const items = Array.isArray(plan.items) ? plan.items : [];
    for (const it of items) {
      if (orgSelectable(it) && it.status === 'ready' && !orgItemHasOverwrite(it)) org.selected.add(String(it.id));
    }
    org.selectionTouched = true;
    orgApplySelectionDom();
    orgUpdateSelUi();
  }

  function orgSelectNone() {
    const org = state.organize;
    const plan = org.plan;
    if (!plan || plan.state !== 'preview' || plan.stale) {
      toast('只有预览中且未过期的计划可以调整勾选', 'error');
      return;
    }
    org.selected.clear();
    org.selectionTouched = true;
    orgApplySelectionDom();
    orgUpdateSelUi();
  }

  function orgItemRowHtml(it, opts) {
    const org = state.organize;
    const selectable = orgSelectable(it);
    const id = String(it.id != null ? it.id : '');
    const checked = org.selected.has(id);
    const editable = Boolean(opts && opts.editable);
    const canPick = selectable && editable;
    const conflictText = orgItemConflictText(it);
    const errText = orgItemErrorText(it);
    const resultNote = it.result && it.result.note ? String(it.result.note) : '';
    const ow = orgItemHasOverwrite(it);
    const extraCount = Array.isArray(it.attachments) ? it.attachments.length : 0;
    const overriddenAuto = Boolean(it.overridden || it.categoryOverridden || it.targetOverridden);
    const isExcluded = it.status === 'excluded' || it.excluded === true;
    const typeLabel = it.mediaType === 'movie' ? '电影' : (it.mediaType === 'tv' ? '剧集' : '未识别');
    const typeTone = it.mediaType === 'movie' ? 'ok' : (it.mediaType === 'tv' ? 'plain' : 'warn');
    const confText = ORG_CONFIDENCE_TEXT[it.confidence] || '';
    const confTone = it.confidence === 'high' ? 'ok' : (it.confidence === 'low' ? 'danger' : 'warn');
    const epText = orgItemEpisodeText(it);
    const reasons = Array.isArray(it.reasons) && it.reasons.length ? it.reasons.map((r) => String(r)).join('；') : '';
    const catText = it.category || (it.extra ? '（额外/花絮）' : '');
    const dirText = it.targetDirPath || '';
    const nameText = it.targetName || '';
    const rowCls = [
      'org-item-row',
      checked ? 'sel' : '',
      conflictText || it.status === 'conflict' ? 'has-conflict' : '',
      ow ? 'has-overwrite' : '',
      isExcluded ? 'is-excluded' : '',
      ['failed', 'unknown', 'partial'].includes(it.status) ? 'is-failed' : '',
    ].filter(Boolean).join(' ');
    return `
      <tr class="${rowCls}" data-org-item="${esc(id)}">
        <td class="org-col-check">
          ${selectable
            ? `<input type="checkbox" data-org-select="${esc(id)}" ${checked ? 'checked' : ''} ${canPick ? '' : 'disabled'} aria-label="选择条目">`
            : `<span class="org-lock" title="${esc(isExcluded ? '已排除，不参与执行；可点「恢复自动」撤销' : '冲突条目不可选择；请先修正目标位置或排除')}">${icon('lock')}</span>`}
        </td>
        <td class="org-col-src">
          <div class="org-src-name" title="${esc(it.sourceName || '')}">${esc(it.sourceName || '（无文件名）')}</div>
          <div class="small muted" title="${esc(it.sourceRelPath || '')}">${esc(it.sourceRelPath || '')}</div>
          <div class="org-item-tags">
            ${it.fileExt ? `<span class="tag plain">${esc(it.fileExt)}</span>` : ''}
            ${it.size != null ? `<span class="small muted">${esc((Number(it.size) / (1024 * 1024)).toFixed(1))} MB</span>` : ''}
            ${extraCount ? `<span class="tag plain" title="会一并处理同目录的附件/字幕">附件 ${esc(extraCount)}</span>` : ''}
          </div>
        </td>
        <td class="org-col-recognize">
          <div class="org-rec-title">${esc(it.title || '（未识别标题）')}${it.year ? ` <span class="org-rec-year">(${esc(it.year)})</span>` : ''}</div>
          <div class="org-item-tags">
            <span class="tag ${typeTone}">${esc(typeLabel)}</span>
            ${epText ? `<span class="tag plain">${esc(epText)}</span>` : ''}
            ${it.extra ? '<span class="tag warn">额外/花絮</span>' : ''}
            ${confText ? `<span class="tag ${confTone}" title="${esc(reasons || '识别置信度')}">置信度：${esc(confText)}</span>` : ''}
            ${it.tmdbId ? `<span class="tag plain" title="TMDB ID">TMDB ${esc(it.tmdbId)}</span>` : ''}
          </div>
          ${reasons ? `<div class="small muted org-why" title="${esc(reasons)}">${esc(reasons)}</div>` : ''}
        </td>
        <td class="org-col-category">
          ${catText ? `<span class="org-cat-text">${esc(catText)}</span>` : '<span class="muted">—</span>'}
          ${it.categoryOverridden ? '<div><span class="tag warn">手动</span></div>' : ''}
        </td>
        <td class="org-col-target">
          <div class="mono org-target-dir" title="${esc(dirText)}">${esc(dirText || '—')}</div>
          <div class="mono org-target-name" title="${esc(nameText)}">${esc(nameText || '—')}</div>
          <div class="org-item-tags">
            ${it.targetOverridden ? '<span class="tag warn">手动目标</span>' : ''}
            ${ow ? '<span class="tag danger" title="执行时会覆盖目标位置已存在的同名文件，旧文件进入回收站">将覆盖</span>' : ''}
            ${it.action === 'copy' ? '<span class="tag plain">复制</span>' : ''}
          </div>
        </td>
        <td class="org-col-status">
          ${orgItemStatusTag(it.status)}
          ${conflictText ? `<div class="small org-danger-text org-conflict-text">${icon('alert')} ${esc(conflictText)}</div>` : ''}
          ${ow && it.status !== 'excluded' ? '<div class="small org-danger-text">覆盖旧文件（进回收站）</div>' : ''}
          ${errText ? `<div class="small org-danger-text">${esc(errText)}</div>` : ''}
          ${resultNote && !errText ? `<div class="small muted">${esc(resultNote)}</div>` : ''}
        </td>
        <td class="org-col-ops">
          ${editable ? `<button type="button" class="btn small" data-org-edit="${esc(id)}">修正</button>` : ''}
          ${editable && !isExcluded ? `<button type="button" class="btn small ghost" data-org-exclude="${esc(id)}" title="排除该条目，不参与整理">排除</button>` : ''}
          ${editable && (isExcluded || overriddenAuto) ? `<button type="button" class="btn small ghost" data-org-restore="${esc(id)}" title="丢弃手动修正与排除，恢复自动识别/路径">恢复自动</button>` : ''}
          ${!editable && !selectable ? '' : ''}
        </td>
      </tr>`;
  }

  function orgPreviewHtml() {
    const org = state.organize;
    const st = org.status || {};
    const plan = org.plan;
    const active = st.activeJob || null;
    const scanning = orgScanningNow();
    const deps = st.dependencies || {};
    const blocked = deps.loggedIn === false;
    const items = plan && Array.isArray(plan.items) ? plan.items : [];
    const executable = Boolean(plan && plan.state === 'preview' && !plan.stale && !active);
    const editing = Boolean(plan && plan.state === 'preview' && !plan.stale && !active);
    const selected = orgSelectedItems();
    const selectedOverwrite = selected.filter(orgItemHasOverwrite).length;
    const failedCount = items.filter((it) => ['failed', 'unknown', 'partial'].includes(it.status)).length;
    const stateName = plan ? plan.state || '' : '';
    const terminal = ['completed', 'failed', 'cancelled', 'interrupted', 'rate-limited'].includes(stateName);
    const activeOther = Boolean(active && !['queued', 'scanning'].includes(active.state));
    const progress = orgScanProgressInfo();
    const canScan = !scanning && !active && !org.scanBusy;
    let hint = '';
    if (!plan && !scanning) hint = '还没有扫描计划：点击「重新扫描」检查来源文件夹并生成整理预览，扫描不会改动网盘文件。';
    else if (scanning) hint = '正在扫描来源文件夹并识别视频，完成后会自动显示条目；可随时取消扫描。';
    else if (plan && plan.stale) hint = '当前计划已过期（设置、分类策略或来源发生变化），请重新扫描后再勾选执行。';
    else if (activeOther) hint = stateName === 'executing' || stateName === 'running' ? '任务正在执行：可在顶部控制台暂停 / 继续 / 取消；执行过程中不要关闭页面。' : '任务已暂停：可在顶部控制台继续或取消；暂停期间不能修改条目。';
    else if (terminal) hint = '本次任务已结束：已完成条目不会回滚；失败/部分完成/结果未知的条目可重试，或重新扫描来源继续整理。';
    else if (plan && plan.state === 'preview') hint = '预览已生成：默认只勾选「就绪、无覆盖、无冲突」的条目；可逐条修正分类/目标/排除，确认后执行选中项。';
    return `
      <div class="org-preview">
        <div class="org-preview-top">
          <div class="org-preview-actions">
            <button type="button" class="btn primary" data-org-action="scan" ${canScan ? '' : 'disabled'}>${scanning ? '扫描中…' : (plan ? '重新扫描' : '开始扫描')}</button>
            ${scanning ? '<button type="button" class="btn danger" data-org-action="cancel-job">取消扫描</button>' : ''}
            <label class="check-inline org-inline-check" title="勾选后忽略本地索引缓存，重新列举来源目录（更慢但更准确）"><input type="checkbox" id="orgRefreshSources" ${org.refreshSources ? 'checked' : ''} ${scanning ? 'disabled' : ''}> 忽略本地索引缓存，重新扫描来源目录</label>
          </div>
          <div class="small muted">扫描只读取目录与文件名（必要时联网 TMDB 识别），不会改动网盘文件；执行前可逐条人工修正。</div>
        </div>
        ${blocked ? `<div class="banner warn">115 网盘未登录或登录已过期：扫描、执行与目录浏览不可用，请先登录 115 网盘。</div>` : ''}
        ${org.scanBusy ? '<div class="banner org-result"><span class="tag warn">提交中</span> 正在启动扫描任务…</div>' : ''}
        ${org.actionError ? `<div class="banner warn">操作失败：${esc(org.actionError)}</div>` : ''}
        ${org.planError && !org.actionError ? `<div class="banner warn">计划加载失败：${esc(org.planError)} <button type="button" class="btn small" data-org-action="reload">重试</button></div>` : ''}
        ${plan ? orgPlanSummaryHtml(plan) : ''}
        ${hint ? `<div class="banner ${scanning || activeOther || (plan && plan.stale) ? 'warn' : 'org-result'} org-preview-hint">${esc(hint)}</div>` : ''}
        ${plan && !scanning ? orgResultHtml(plan) : ''}
        ${plan && (executable || activeOther || terminal) ? `
          <div class="org-execbar" id="orgExecBar">
            <div class="org-execbar-info" id="orgSelInfo">${orgSelectionInfoText()}</div>
            <div class="org-execbar-btns">
              <button type="button" class="btn small" data-org-action="select-ready" ${executable ? '' : 'disabled'}>全选就绪</button>
              <button type="button" class="btn small" data-org-action="select-none" ${executable ? '' : 'disabled'}>全不选</button>
              <button type="button" class="btn primary" id="orgExecBtn" data-org-action="execute" ${executable && selected.length && !org.execBusy ? '' : 'disabled'}>${org.execBusy ? '提交中…' : `执行选中（${selected.length}）`}</button>
              ${failedCount ? `<button type="button" class="btn" data-org-action="retry-failed" ${org.retryBusy || activeOther || scanning ? 'disabled' : ''}>${org.retryBusy ? '重试中…' : `重试失败项（${failedCount}）`}</button>` : ''}
            </div>
          </div>` : ''}
        ${items.length ? `
          <section class="card wide org-items-card">
            <div class="org-items-head">
              <div>
                <h3>条目列表（${items.length}）</h3>
                <div class="small muted">${editing ? '修正只影响当前计划；修改分类/目标目录/文件名后按当前勾选执行。' : (terminal ? '任务已结束，条目仅供查看；可重试失败项或重新扫描。' : '条目列表随扫描/执行进度自动更新。')}</div>
              </div>
              ${items.length > 40 ? `<div class="small muted">共 ${items.length} 条，已全部显示</div>` : ''}
            </div>
            <div class="org-items-scroll">
              <table class="org-items-table">
                <thead><tr>
                  <th class="org-col-check">选</th>
                  <th>源文件</th>
                  <th>识别信息</th>
                  <th>分类</th>
                  <th>目标位置</th>
                  <th>状态 / 冲突</th>
                  <th>操作</th>
                </tr></thead>
                <tbody>${items.map((it) => orgItemRowHtml(it, { editable: editing })).join('')}</tbody>
              </table>
            </div>
          </section>` : (scanning ? '' : (plan && !terminal && plan.state === 'preview' ? '<div class="empty"><p>扫描完成，但没有找到符合条件的视频文件。</p><p class="small muted">请检查来源文件夹、扩展名、最小大小、排除词与最大视频数等过滤设置。</p></div>' : ''))}
      </div>`;
  }

  // ============================================================ 影视整理 · 历史

  function orgHistoryRowHtml(e) {
    if (!e) return '';
    const jobId = String(e.jobId != null ? e.jobId : '');
    const c = e.counts || {};
    const stateName = e.state || '';
    const num = (v) => Number(v) || 0;
    const sources = Array.isArray(e.sources) ? e.sources.map((s) => orgSourceLabel(s)).filter(Boolean) : [];
    const errText = e.error ? (typeof e.error === 'string' ? e.error : (e.error.message || e.error.code || '')) : '';
    return `
      <div class="org-history-row">
        <div class="org-history-main">
          <div class="org-history-tags">
            <span class="tag ${orgToneForState(stateName)}">${esc(ORG_STATE_TEXT[stateName] || stateName || '—')}</span>
            <span class="tag ${e.auto ? 'warn' : 'plain'}">${e.auto ? '自动整理' : '手动扫描'}</span>
            ${e.stale ? '<span class="tag danger">已过期</span>' : ''}
            <span class="mono small org-history-id">${esc(jobId)}</span>
          </div>
          <div class="org-history-meta small muted">
            <span>时间：${esc(orgTime(e.createdAt))}${e.finishedAt ? ` → ${esc(orgTime(e.finishedAt))}` : ''}</span>
            ${sources.length ? `<span>来源：${esc(sources.slice(0, 3).join('、'))}${sources.length > 3 ? ` 等 ${sources.length} 个` : ''}</span>` : ''}
          </div>
          <div class="org-history-counts">
            <span class="tag plain">条目 ${esc(num(c.videos))}</span>
            <span class="tag ok">完成 ${esc(num(c.done))}</span>
            ${num(c.partial) ? `<span class="tag warn">部分 ${esc(num(c.partial))}</span>` : ''}
            ${num(c.failed) ? `<span class="tag danger">失败 ${esc(num(c.failed))}</span>` : ''}
            ${num(c.skipped) ? `<span class="tag plain">跳过 ${esc(num(c.skipped))}</span>` : ''}
            ${num(c.conflicts) ? `<span class="tag danger">冲突 ${esc(num(c.conflicts))}</span>` : ''}
            ${num(c.unknown) ? `<span class="tag warn">未知 ${esc(num(c.unknown))}</span>` : ''}
          </div>
          ${errText ? `<div class="small org-danger-text">错误：${esc(errText)}</div>` : ''}
        </div>
        <div class="org-history-btns">
          <button type="button" class="btn small" data-org-action="history-detail" data-job="${esc(jobId)}">查看详情</button>
        </div>
      </div>`;
  }

  function orgHistoryHtml() {
    const org = state.organize;
    const h = org.history || {};
    const items = Array.isArray(h.items) ? h.items : [];
    return `
      <div class="org-history">
        <div class="org-history-top">
          <div class="small muted">历史记录包含手动扫描与自动整理任务；点击「查看详情」查看条目明细与联动状态（索引 / STRM / 媒体反代缓存）。</div>
          <button type="button" class="btn small" data-org-action="history-reload" ${h.loading ? 'disabled' : ''}>${h.loading ? '刷新中…' : '刷新历史'}</button>
        </div>
        ${h.error ? `<div class="banner warn">加载历史失败：${esc(h.error)} <button type="button" class="btn small" data-org-action="history-reload">重试</button></div>` : ''}
        ${!h.loaded && h.loading ? '<div class="loading">正在加载历史记录…</div>' : ''}
        ${h.loaded && !items.length && !h.error ? `<div class="empty"><p>还没有历史记录。</p><p class="small muted">在「扫描预览」中执行一次整理，或开启自动整理后，任务记录会显示在这里。</p></div>` : ''}
        ${items.length ? `<div class="org-history-list">${items.map((e) => orgHistoryRowHtml(e)).join('')}</div>` : ''}
      </div>`;
  }

  function orgHistoryItemRow(it) {
    if (!it) return '';
    const conflictText = orgItemConflictText(it);
    const errText = orgItemErrorText(it);
    const resultNote = it.result && it.result.note ? String(it.result.note) : '';
    const target = `${it.targetDirPath || '?'}/${it.targetName || '?'}`;
    const epText = orgItemEpisodeText(it);
    return `
      <tr>
        <td>
          <div class="org-src-name">${esc(it.sourceName || '')}</div>
          <div class="small muted">${esc(it.sourceRelPath || '')}</div>
        </td>
        <td>
          <div>${esc(it.title || '—')}${it.year ? ` (${esc(it.year)})` : ''}</div>
          <div class="small muted">${esc(epText || '')}</div>
        </td>
        <td class="mono small">${esc(target)}</td>
        <td>
          ${orgItemStatusTag(it.status)}
          ${conflictText ? `<div class="small org-danger-text">${esc(conflictText)}</div>` : ''}
          ${errText ? `<div class="small org-danger-text">${esc(errText)}</div>` : ''}
          ${resultNote ? `<div class="small muted">${esc(resultNote)}</div>` : ''}
        </td>
      </tr>`;
  }

  function orgHistoryDetailHtml(plan, loading, error) {
    const org = state.organize;
    if (loading) return '<div class="loading">正在加载任务详情…</div>';
    if (error) return `<div class="banner warn">加载详情失败：${esc(error)}</div>`;
    if (!plan) return '<div class="empty">没有可显示的详情</div>';
    const items = Array.isArray(plan.items) ? plan.items : [];
    const c = plan.counts || {};
    const num = (v) => Number(v) || 0;
    const stateName = plan.state || '';
    const failed = items.filter((it) => ['failed', 'unknown', 'partial'].includes(it.status));
    const errText = plan.error ? (typeof plan.error === 'string' ? plan.error : (plan.error.message || plan.error.code || '')) : '';
    const stateHint = stateName === 'paused' || stateName === 'paused-by-throttle' ? `<div class="banner warn">该任务当前处于「${esc(ORG_STATE_TEXT[stateName] || stateName)}」状态，可在「扫描预览」顶部控制台继续或取消。</div>` : '';
    return `
      <div class="org-detail">
        <div class="org-plan-tags">
          <span class="tag ${orgToneForState(stateName)}">${esc(ORG_STATE_TEXT[stateName] || stateName || '—')}</span>
          <span class="tag ${plan.auto ? 'warn' : 'plain'}">${plan.auto ? '自动整理' : '手动扫描'}</span>
          ${plan.stale ? '<span class="tag danger">已过期</span>' : ''}
          <span class="mono small">${esc(plan.jobId || '')}</span>
        </div>
        <div class="org-detail-meta small muted">
          创建：${esc(orgTime(plan.createdAt))}${plan.finishedAt ? ` · 结束：${esc(orgTime(plan.finishedAt))}` : ''}${plan.updatedAt ? ` · 更新：${esc(orgTime(plan.updatedAt))}` : ''}
        </div>
        ${stateHint}
        <div class="org-history-counts org-detail-counts">
          <span class="tag plain">条目 ${esc(num(c.videos))}</span>
          <span class="tag ok">完成 ${esc(num(c.done))}</span>
          ${num(c.partial) ? `<span class="tag warn">部分 ${esc(num(c.partial))}</span>` : ''}
          ${num(c.failed) ? `<span class="tag danger">失败 ${esc(num(c.failed))}</span>` : ''}
          ${num(c.skipped) ? `<span class="tag plain">跳过 ${esc(num(c.skipped))}</span>` : ''}
          ${num(c.conflicts) ? `<span class="tag danger">冲突 ${esc(num(c.conflicts))}</span>` : ''}
          ${num(c.unknown) ? `<span class="tag warn">未知 ${esc(num(c.unknown))}</span>` : ''}
        </div>
        ${errText ? `<div class="banner warn">任务错误：${esc(errText)}</div>` : ''}
        ${orgLinkageHtml(plan.linkage)}
        ${orgPlanWarningsHtml(plan.warnings)}
        ${failed.length ? `<div class="banner warn">有 ${failed.length} 项失败 / 部分完成 / 结果未知，可重试失败项（仅重试未完成部分，已完成条目不会重复执行）。<button type="button" class="btn small" data-org-action="history-retry" data-job="${esc(plan.jobId || '')}" ${org.retryBusy ? 'disabled' : ''}>${org.retryBusy ? '重试中…' : '重试失败项'}</button></div>` : ''}
        ${items.length ? `
          <div class="org-items-scroll">
            <table class="org-items-table org-items-table-compact">
              <thead><tr><th>源文件</th><th>识别信息</th><th>目标位置</th><th>状态 / 结果</th></tr></thead>
              <tbody>${items.map((it) => orgHistoryItemRow(it)).join('')}</tbody>
            </table>
          </div>` : '<div class="small muted">该记录没有保存条目明细（仅保存了摘要）；可在任务仍为当前计划时到「扫描预览」查看。</div>'}
      </div>`;
  }

  async function orgOpenHistoryDetail(jobId) {
    const org = state.organize;
    const h = org.history;
    const id = String(jobId || '');
    if (!id) return;
    h.detailId = id;
    h.detail = null;
    h.detailError = '';
    h.detailLoading = true;
    const box = openModal(`
      <header><h2>任务详情 <span class="mono small">${esc(id)}</span></h2><button type="button" class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
      <div class="body org-detail-body" id="orgHistoryDetailBody"><div class="loading">正在加载任务详情…</div></div>
      <footer>
        <button type="button" class="btn" data-close>关闭</button>
      </footer>`);
    if (box) box.classList.add('wide');
    modalOnClose = () => {
      if (state.organize && state.organize.history) {
        state.organize.history.detailId = '';
        state.organize.history.detail = null;
        state.organize.history.detailLoading = false;
        state.organize.history.detailError = '';
      }
    };
    try {
      const data = await api(`/api/organize/history/${enc(id)}`);
      if (!state.organize || !state.organize.history || state.organize.history.detailId !== id) return;
      const plan = data && data.plan ? data.plan : data;
      h.detail = plan && typeof plan === 'object' ? plan : null;
    } catch (err) {
      if (!state.organize || !state.organize.history || state.organize.history.detailId !== id) return;
      if (err && err.needLogin) { h.detailLoading = false; closeModal(null); showLogin(); return; }
      h.detailError = orgErrorText(err);
    }
    h.detailLoading = false;
    const body = document.getElementById('orgHistoryDetailBody');
    if (body) body.innerHTML = orgHistoryDetailHtml(h.detail, false, h.detailError);
    if (h.detail && Array.isArray(h.detail.items)) {
      const failed = h.detail.items.filter((it) => ['failed', 'unknown', 'partial'].includes(it.status));
      if (failed.length) {
        const foot = document.querySelector('#modalBox footer');
        if (foot) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn primary';
          btn.dataset.orgAction = 'history-retry';
          btn.dataset.job = id;
          btn.disabled = Boolean(org.retryBusy);
          btn.textContent = org.retryBusy ? '重试中…' : `重试失败项（${failed.length}）`;
          foot.insertBefore(btn, foot.firstChild);
        }
      }
    }
  }

  async function orgLoadHistory() {
    const org = state.organize;
    if (!org.history || typeof org.history !== 'object') {
      org.history = { loaded: false, loading: false, error: '', items: [], detailId: '', detail: null, detailLoading: false, detailError: '' };
    }
    const h = org.history;
    if (h.loading) return;
    h.loading = true;
    h.error = '';
    if (state.view === 'organize' && org.tab === 'history') renderOrganize();
    try {
      const data = await api('/api/organize/history?limit=50');
      const list = data && Array.isArray(data.items) ? data.items : (Array.isArray(data) ? data : []);
      h.items = list;
      h.loaded = true;
      h.error = '';
    } catch (err) {
      if (err && err.needLogin) {
        h.loading = false;
        h.loaded = true;
        showLogin();
        return;
      }
      h.error = orgErrorText(err);
      h.loaded = true;
    }
    h.loading = false;
    if (state.view === 'organize' && org.tab === 'history') renderOrganize();
  }

  // ============================================================ 影视整理 · 行内修正

  function orgEditShowError(msg) {
    const el = document.getElementById('orgEditError');
    if (!el) { toast(msg, 'error'); return; }
    el.hidden = false;
    el.innerHTML = `<div class="banner warn">${esc(msg)}</div>`;
  }

  function openOrgItemEditor(itemId) {
    const org = state.organize;
    const plan = org.plan;
    if (!plan || plan.state !== 'preview' || plan.stale) {
      toast('只有预览中且未过期的计划可以修正；请重新扫描后再试', 'error');
      return;
    }
    if (org.status && org.status.activeJob) {
      toast('任务运行中，暂不能修改条目；请等待结束或先取消任务', 'error');
      return;
    }
    const items = Array.isArray(plan.items) ? plan.items : [];
    const it = items.find((x) => String(x.id) === String(itemId));
    if (!it) { toast('条目不存在或计划已更新，请刷新后重试', 'error'); return; }
    const dirSet = [];
    for (const x of items) {
      const d = String(x.targetDirPath || '').trim();
      if (d && !dirSet.includes(d)) dirSet.push(d);
    }
    const planTarget = (plan && plan.targetRoot) || orgDefaultTargetDraft(org.settings);
    const targetBase = planTarget && planTarget.path && planTarget.path !== '/' ? String(planTarget.path).replace(/\/+$/, '') : '';
    for (const d of [`${targetBase}/电影`, `${targetBase}/电视剧`]) if (!dirSet.includes(d)) dirSet.push(d);
    const catSet = [];
    let cats = {};
    try {
      cats = orgCategoryNames((org.strategy && org.strategy.categories) || {});
    } catch (err) { cats = { movie: [], tv: [] }; }
    for (const c of (cats.movie || [])) if (c && !catSet.includes(String(c))) catSet.push(String(c));
    for (const c of (cats.tv || [])) if (c && !catSet.includes(String(c))) catSet.push(String(c));
    if (it.category && !catSet.includes(String(it.category))) catSet.push(String(it.category));
    const catOpts = catSet.map((c) => `<option value="${esc(c)}"></option>`).join('');
    const dirOpts = dirSet.map((d) => `<option value="${esc(d)}"></option>`).join('');
    const mediaType = it.mediaType === 'tv' ? 'tv' : (it.mediaType === 'movie' ? 'movie' : '');
    const conflictText = orgItemConflictText(it);
    org.editingId = String(it.id);
    const box = openModal(`
      <header><h2>修正条目 <span class="mono small">${esc(it.sourceName || '')}</span></h2><button type="button" class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
      <div class="body org-edit-body">
        <div class="org-edit-src small muted">源文件：${esc(it.sourceRelPath || it.sourceName || '')}${it.sourceName ? ` · 文件名：${esc(it.sourceName)}` : ''}</div>
        ${it.conflict ? `<div class="banner warn">当前冲突：${esc(conflictText)}（修正目标目录/文件名或排除后自动重新检查）</div>` : ''}
        <div class="org-edit-grid">
          <div class="field">
            <label for="orgEditCategory">分类（留空表示不分类）</label>
            <input id="orgEditCategory" list="orgEditCategoryList" value="${esc(it.category || '')}" placeholder="如：动作 / 喜剧 / 悬疑">
            <datalist id="orgEditCategoryList">${catOpts}</datalist>
            <div class="hint">分类作为目标目录的子目录（启用分类时）；可填策略里没有的自定义分类。</div>
          </div>
          <div class="field">
            <label for="orgEditTargetDir">目标目录（必须在整理目标下的 /电影 或 /电视剧 开头）</label>
            <input id="orgEditTargetDir" list="orgEditDirList" value="${esc(it.targetDirPath || '')}" placeholder="${esc(`${targetBase}/电影`)}">
            <datalist id="orgEditDirList">${dirOpts}</datalist>
            <div class="hint">修改分类不会自动重算目标目录，请按需同步修改；目录不存在时执行会自动创建。</div>
          </div>
          <div class="field">
            <label for="orgEditTargetName">目标文件名（不含目录；可不带扩展名）</label>
            <input id="orgEditTargetName" value="${esc(it.targetName || '')}" placeholder="文件名.ext">
            <div class="hint">不能包含 \\ / : * ? " &lt; &gt; |；不带扩展名时自动补上源文件扩展名。</div>
          </div>
        </div>
        <div class="org-edit-grid org-edit-grid-2">
          <div class="field"><label for="orgEditTitle">标题</label><input id="orgEditTitle" value="${esc(it.title || '')}" placeholder="识别标题"></div>
          <div class="field"><label for="orgEditYear">年份</label><input id="orgEditYear" type="number" min="1900" max="2100" step="1" value="${esc(it.year != null && it.year !== '' ? it.year : '')}" placeholder="如 2024"></div>
          <div class="field">
            <label for="orgEditMediaType">媒体类型</label>
            <select id="orgEditMediaType">
              <option value="movie" ${mediaType === 'movie' ? 'selected' : ''}>电影（/电影）</option>
              <option value="tv" ${mediaType === 'tv' ? 'selected' : ''}>剧集（/电视剧）</option>
            </select>
          </div>
          <div class="field"><label for="orgEditSeason">季</label><input id="orgEditSeason" type="number" min="0" step="1" value="${esc(it.season != null && it.season !== '' ? it.season : '')}" placeholder="如 1"></div>
          <div class="field"><label for="orgEditEpisode">集</label><input id="orgEditEpisode" type="number" min="0" step="1" value="${esc(it.episode != null && it.episode !== '' ? it.episode : '')}" placeholder="如 3"></div>
          <div class="field"><label for="orgEditEpisodeEnd">结束集（多集合并，可空）</label><input id="orgEditEpisodeEnd" type="number" min="0" step="1" value="${esc(it.episodeEnd != null && it.episodeEnd !== '' ? it.episodeEnd : '')}" placeholder="如 4"></div>
        </div>
        <label class="check-inline org-check"><input type="checkbox" id="orgEditExcluded" ${it.status === 'excluded' || it.excluded === true ? 'checked' : ''}> 排除此条目（不整理、不移动；执行时不会包含它，可随时「恢复自动」撤销）</label>
        <div class="hint">只提交改动过的字段；「恢复自动」会丢弃该条目的所有手动修正与排除，按当前分类策略 + 命名模板重新计算目标位置。</div>
        <div id="orgEditError" hidden></div>
      </div>
      <footer>
        <button type="button" class="btn" data-close>取消</button>
        <button type="button" class="btn" id="orgEditRestore">恢复自动</button>
        <button type="button" class="btn primary" id="orgEditSave">保存修正</button>
      </footer>`);
    if (box) box.classList.add('wide');
    modalOnClose = () => {
      if (state.organize) state.organize.editingId = '';
      if (state.view === 'organize') orgRefreshPreview();
    };
    const saveBtn = document.getElementById('orgEditSave');
    if (saveBtn) saveBtn.addEventListener('click', () => { orgSaveItemEdit(String(it.id)); });
    const restoreBtn = document.getElementById('orgEditRestore');
    if (restoreBtn) restoreBtn.addEventListener('click', () => { orgRestoreItem(String(it.id), true); });
  }

  function orgReadEditPatch(it) {
    const val = (id) => {
      const el = document.getElementById(id);
      return el ? String(el.value == null ? '' : el.value).trim() : '';
    };
    const patch = {};
    const category = val('orgEditCategory');
    if (category !== String(it.category || '')) patch.category = category;
    const targetDir = val('orgEditTargetDir');
    if (targetDir !== String(it.targetDirPath || '')) patch.targetDirPath = targetDir;
    const targetName = val('orgEditTargetName');
    if (targetName !== String(it.targetName || '')) patch.targetName = targetName;
    const title = val('orgEditTitle');
    if (title !== String(it.title || '')) {
      if (!title) return { error: '标题不能为空；如不想整理该条目请勾选「排除此条目」' };
      patch.title = title;
    }
    const yearRaw = val('orgEditYear');
    const yearOld = it.year != null && it.year !== '' ? String(it.year) : '';
    if (yearRaw !== yearOld) {
      if (yearRaw && !/^\d{4}$/.test(yearRaw)) return { error: '年份必须是 4 位数字（或留空）' };
      patch.year = yearRaw ? Number(yearRaw) : null;
    }
    const mtype = val('orgEditMediaType');
    const mtypeOld = it.mediaType === 'tv' ? 'tv' : (it.mediaType === 'movie' ? 'movie' : '');
    if (mtype && mtype !== mtypeOld) patch.mediaType = mtype;
    const seasonRaw = val('orgEditSeason');
    const seasonOld = it.season != null && it.season !== '' ? String(it.season) : '';
    if (seasonRaw !== seasonOld) {
      if (seasonRaw && !/^\d+$/.test(seasonRaw)) return { error: '季必须是不小于 0 的整数（或留空）' };
      patch.season = seasonRaw ? Number(seasonRaw) : null;
    }
    const epRaw = val('orgEditEpisode');
    const epOld = it.episode != null && it.episode !== '' ? String(it.episode) : '';
    if (epRaw !== epOld) {
      if (epRaw && !/^\d+$/.test(epRaw)) return { error: '集必须是不小于 0 的整数（或留空）' };
      patch.episode = epRaw ? Number(epRaw) : null;
    }
    const epEndRaw = val('orgEditEpisodeEnd');
    const epEndOld = it.episodeEnd != null && it.episodeEnd !== '' ? String(it.episodeEnd) : '';
    if (epEndRaw !== epEndOld) {
      if (epEndRaw && !/^\d+$/.test(epEndRaw)) return { error: '结束集必须是不小于 0 的整数（或留空）' };
      patch.episodeEnd = epEndRaw ? Number(epEndRaw) : null;
    }
    const exEl = document.getElementById('orgEditExcluded');
    const excluded = Boolean(exEl && exEl.checked);
    const exOld = it.status === 'excluded' || it.excluded === true;
    if (excluded !== exOld) patch.excluded = excluded;
    return { patch };
  }

  async function orgOverrideItem(itemId, payload, okMsg) {
    const org = state.organize;
    const plan = org.plan;
    if (!plan || plan.state !== 'preview' || plan.stale) {
      toast('只有预览中且未过期的计划可以修正，请重新扫描', 'error');
      return false;
    }
    if (org.overrideBusy) return false;
    org.overrideBusy = true;
    org.actionError = '';
    try {
      const data = await api(`/api/organize/plan/${enc(plan.jobId)}/override`, { method: 'POST', body: Object.assign({ itemIds: [String(itemId)] }, payload) });
      const updated = data && data.plan ? data.plan : null;
      org.overrideBusy = false;
      if (updated) {
        const sig = `${updated.jobId}|${updated.state || ''}|${updated.updatedAt || 0}|${(updated.progress && updated.progress.done) || 0}`;
        orgApplyPlan(updated, sig);
      }
      if (state.view === 'organize') orgRefreshPreview();
      if (okMsg) toast(okMsg, 'ok');
      return true;
    } catch (err) {
      org.overrideBusy = false;
      if (err && err.needLogin) { showLogin(); return false; }
      const msg = orgErrorText(err);
      org.actionError = msg;
      toast(`修正失败：${msg}`, 'error');
      if (state.view === 'organize') orgRefreshPreview();
      if (err && ['plan_stale', 'invalid_state', 'not_found'].includes(String(err.code || ''))) {
        org.planSig = '';
        loadOrganize();
      }
      return false;
    }
  }

  function orgExcludeItem(itemId) {
    return orgOverrideItem(itemId, { patch: { excluded: true } }, '已排除该条目（执行时不会包含；可点「恢复自动」撤销）');
  }

  function orgRestoreItem(itemId, fromModal) {
    const org = state.organize;
    if (fromModal) {
      const plan = org.plan;
      const it = plan && Array.isArray(plan.items) ? plan.items.find((x) => String(x.id) === String(itemId)) : null;
      if (!it) { closeModal(null); toast('条目不存在或计划已更新', 'error'); return; }
    }
    return orgOverrideItem(itemId, { restoreAuto: true }, '已恢复自动识别与目标路径');
  }

  async function orgSaveItemEdit(itemId) {
    const org = state.organize;
    const plan = org.plan;
    if (!plan || plan.state !== 'preview' || plan.stale) {
      orgEditShowError('只有预览中且未过期的计划可以修正，请关闭后重新扫描');
      return;
    }
    if (org.overrideBusy) return;
    const it = Array.isArray(plan.items) ? plan.items.find((x) => String(x.id) === String(itemId)) : null;
    if (!it) { closeModal(null); toast('条目不存在或计划已更新，请刷新后重试', 'error'); return; }
    const parsed = orgReadEditPatch(it);
    if (parsed.error) { orgEditShowError(parsed.error); return; }
    const patch = parsed.patch || {};
    if (!Object.keys(patch).length) { toast('没有修改任何字段', 'ok'); closeModal(null); return; }
    org.overrideBusy = true;
    const errEl = document.getElementById('orgEditError');
    if (errEl) { errEl.hidden = true; errEl.innerHTML = ''; }
    const saveBtn = document.getElementById('orgEditSave');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中…'; }
    try {
      const data = await api(`/api/organize/plan/${enc(plan.jobId)}/override`, { method: 'POST', body: { itemIds: [String(itemId)], patch } });
      const updated = data && data.plan ? data.plan : null;
      org.overrideBusy = false;
      if (updated) {
        const sig = `${updated.jobId}|${updated.state || ''}|${updated.updatedAt || 0}|${(updated.progress && updated.progress.done) || 0}`;
        orgApplyPlan(updated, sig);
      }
      org.editingId = '';
      closeModal(null);
      if (state.view === 'organize') {
        org.actionError = '';
        toast('已保存修正', 'ok');
        orgRefreshPreview();
        if (state.organize.planStale || (state.organize.plan && state.organize.plan.stale)) loadOrganize();
      }
    } catch (err) {
      org.overrideBusy = false;
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '保存修正'; }
      if (err && err.needLogin) { org.editingId = ''; closeModal(null); showLogin(); return; }
      const msg = orgErrorText(err);
      orgEditShowError(msg);
      if (err && ['plan_stale', 'invalid_state', 'not_found'].includes(String(err.code || ''))) {
        org.planSig = '';
        loadOrganize();
      }
    }
  }

  // ============================================================ 影视整理 · 动作

  function orgActiveJobId() {
    const org = state.organize;
    const st = org.status || {};
    if (st.activeJob && st.activeJob.jobId) return String(st.activeJob.jobId);
    if (org.plan && org.plan.jobId && ['queued', 'scanning', 'executing', 'running', 'paused', 'paused-by-throttle'].includes(org.plan.state)) {
      return String(org.plan.jobId);
    }
    return '';
  }

  function orgKickPoll(delay) {
    const org = state.organize;
    if (state.view !== 'organize') return;
    scheduleOrganizePoll(org.pollToken, delay == null ? 200 : delay);
  }

  function orgSwitchTab(tab) {
    const org = state.organize;
    if (!ORG_TABS.some((t) => t.id === tab)) return;
    if (org.tab === tab) {
      if (tab === 'history') orgLoadHistory();
      return;
    }
    if (org.editingId) org.editingId = '';
    org.tab = tab;
    renderOrganize();
    if (tab === 'history') orgLoadHistory();
    if (tab === 'preview') orgKickPoll(100);
  }

  async function orgDoScan() {
    const org = state.organize;
    if (org.scanBusy || orgScanningNow()) return;
    const st = org.status || {};
    if (st.activeJob) { toast('当前有任务运行中，请等待完成或取消后再扫描', 'error'); return; }
    const deps = st.dependencies || {};
    if (deps.loggedIn === false) { toast('115 网盘未登录，请先登录后再扫描', 'error'); return; }
    org.scanBusy = true;
    org.actionError = '';
    org.planError = '';
    org.pollError = '';
    org.scanPending = Date.now();
    if (state.view === 'organize' && org.tab === 'preview') orgRefreshPreview();
    else orgRefreshLive();
    try {
      await api('/api/organize/scan', { method: 'POST', body: { refreshSources: Boolean(org.refreshSources) } });
      org.scanBusy = false;
      org.planSig = '';
      org.planJobId = '';
      toast('已开始扫描来源文件夹…', 'ok');
      startOrganizePolling();
      orgKickPoll(150);
      if (state.view === 'organize' && org.tab === 'preview') orgRefreshPreview();
      else orgRefreshLive();
    } catch (err) {
      org.scanBusy = false;
      org.scanPending = 0;
      if (err && err.needLogin) { showLogin(); return; }
      const msg = orgErrorText(err);
      org.actionError = msg;
      toast(`扫描启动失败：${msg}`, 'error');
      if (state.view === 'organize' && org.tab === 'preview') orgRefreshPreview();
      else orgRefreshLive();
    }
  }

  async function orgDoPause(job) {
    const id = job || orgActiveJobId();
    if (!id) return;
    try {
      await api(`/api/organize/jobs/${enc(id)}/pause`, { method: 'POST', body: {} });
      toast('已请求暂停：当前批次完成后暂停', 'ok');
      orgKickPoll(200);
    } catch (err) {
      if (err && err.needLogin) { showLogin(); return; }
      toast(`暂停失败：${orgErrorText(err)}`, 'error');
    }
  }

  async function orgDoResume(job) {
    const id = job || orgActiveJobId();
    if (!id) return;
    try {
      await api(`/api/organize/jobs/${enc(id)}/resume`, { method: 'POST', body: {} });
      toast('已继续任务', 'ok');
      orgKickPoll(200);
    } catch (err) {
      if (err && err.needLogin) { showLogin(); return; }
      toast(`继续失败：${orgErrorText(err)}`, 'error');
    }
  }

  async function orgDoCancel(job) {
    const org = state.organize;
    const id = job || orgActiveJobId();
    if (!id) return;
    const st = org.status || {};
    const active = st.activeJob || null;
    const plan = org.plan;
    const scanning = Boolean((active && ['queued', 'scanning'].includes(active.state)) || (plan && ['queued', 'scanning'].includes(plan.state)));
    const ok = await confirmDialog(
      scanning ? '取消扫描' : '取消任务',
      scanning
        ? '取消后本次扫描会尽快停止，不会生成完整预览（已扫描的临时结果作废）。是否继续？'
        : '取消后已完成的条目不会回滚，未开始的条目会被跳过；之后可在预览/历史中重试失败项或重新扫描。是否继续？'
    );
    if (!ok) return;
    try {
      await api(`/api/organize/jobs/${enc(id)}/cancel`, { method: 'POST', body: {} });
      toast(scanning ? '已请求取消扫描' : '已请求取消任务', 'ok');
      orgKickPoll(200);
    } catch (err) {
      if (err && err.needLogin) { showLogin(); return; }
      toast(`取消失败：${orgErrorText(err)}`, 'error');
    }
  }

  async function orgDoExecute() {
    const org = state.organize;
    if (org.execBusy) return;
    const plan = org.plan;
    if (!plan || plan.state !== 'preview' || plan.stale || (org.status && org.status.activeJob)) {
      toast('当前计划不可执行：只有预览中且未过期的计划可以执行，请重新扫描', 'error');
      return;
    }
    const chosen = orgSelectedItems();
    if (!chosen.length) { toast('请先勾选要执行的条目', 'error'); return; }
    const ids = chosen.map((it) => String(it.id));
    const overwriteCount = chosen.filter(orgItemHasOverwrite).length;
    const actionText = chosen[0] && chosen[0].action === 'copy' ? '复制' : '移动';
    const ok1 = await confirmDialog(
      '执行整理',
      `将执行选中的 ${chosen.length} 项（计划 ${plan.jobId}）：按目标位置${actionText}，未勾选的 ${(plan.items || []).filter((it) => orgSelectable(it) && !org.selected.has(String(it.id))).length} 项会标记为「已跳过」；已完成条目不会回滚。是否继续？`
    );
    if (!ok1) return;
    if (overwriteCount > 0) {
      const ok2 = await confirmDialog(
        '再次确认：覆盖目标文件',
        `选中项中有 ${overwriteCount} 项会覆盖目标位置已存在的同名文件，旧文件将进入 115 网盘回收站（可在回收站恢复）。确认继续执行？`
      );
      if (!ok2) return;
    }
    org.execBusy = true;
    org.actionError = '';
    orgUpdateSelUi();
    try {
      await api('/api/organize/execute', { method: 'POST', body: { jobId: plan.jobId, itemIds: ids, confirm: true, confirmOverwrite: overwriteCount > 0 } });
      org.execBusy = false;
      toast(`已开始执行 ${chosen.length} 项`, 'ok');
      startOrganizePolling();
      orgKickPoll(150);
      orgUpdateSelUi();
    } catch (err) {
      org.execBusy = false;
      if (err && err.needLogin) { showLogin(); return; }
      const msg = orgErrorText(err);
      org.actionError = msg;
      toast(`执行失败：${msg}`, 'error');
      if (state.view === 'organize') orgRefreshPreview();
    }
  }

  async function orgDoRetryJob(jobId, failedItems) {
    const org = state.organize;
    if (org.retryBusy) return;
    const id = String(jobId || (org.plan && org.plan.jobId) || '');
    if (!id) { toast('没有可重试的任务', 'error'); return; }
    const st = org.status || {};
    if (st.activeJob) { toast('当前有任务运行中，请等待完成或取消后再重试', 'error'); return; }
    // 注意：confirmDialog 会替换/关闭当前弹窗，所以先取出失败项列表
    let list = Array.isArray(failedItems) ? failedItems : null;
    if (!list) {
      const detail = org.history && org.history.detail;
      if (detail && String(detail.jobId) === id && Array.isArray(detail.items)) list = detail.items;
      else if (org.plan && org.plan.jobId === id && Array.isArray(org.plan.items)) list = org.plan.items;
    }
    const retryable = list ? list.filter((it) => ['failed', 'unknown', 'partial'].includes(it.status)) : [];
    const hasList = retryable.length > 0;
    const overwriteCount = hasList ? retryable.filter(orgItemHasOverwrite).length : 0;
    const n = retryable.length;
    const ok1 = await confirmDialog(
      '重试失败项',
      hasList
        ? `将重试 ${n} 项失败 / 部分完成 / 结果未知的条目；已完成或已跳过的条目不会重复执行。是否继续？`
        : '将重试该任务中失败或结果未知的条目；已完成或已跳过的条目不会重复执行。是否继续？'
    );
    if (!ok1) return;
    if (overwriteCount > 0) {
      const ok2 = await confirmDialog(
        '再次确认：覆盖目标文件',
        `待重试的条目中有 ${overwriteCount} 项会覆盖目标位置已存在的同名文件，旧文件将进入 115 网盘回收站（可在回收站恢复）。确认继续重试？`
      );
      if (!ok2) return;
    }
    org.retryBusy = true;
    const body = { confirm: true };
    if (hasList) body.itemIds = retryable.map((it) => String(it.id));
    if (overwriteCount > 0) body.confirmOverwrite = true;
    try {
      await api(`/api/organize/jobs/${enc(id)}/retry`, { method: 'POST', body });
      org.retryBusy = false;
      org.actionError = '';
      org.tab = 'preview';
      if (state.view === 'organize') renderOrganize();
      startOrganizePolling();
      orgKickPoll(150);
      toast('已开始重试失败项', 'ok');
      return;
    } catch (err) {
      org.retryBusy = false;
      if (err && err.needLogin) { showLogin(); return; }
      const code = String((err && err.code) || '');
      if (code === 'overwrite_not_confirmed') {
        const ok2 = await confirmDialog('再次确认：覆盖目标文件', '重试项会覆盖目标位置已存在的同名文件，旧文件将进入 115 网盘回收站（可在回收站恢复）。确认继续重试？');
        if (ok2) {
          org.retryBusy = true;
          try {
            const body2 = { confirm: true, confirmOverwrite: true };
            if (hasList) body2.itemIds = retryable.map((it) => String(it.id));
            await api(`/api/organize/jobs/${enc(id)}/retry`, { method: 'POST', body: body2 });
            org.retryBusy = false;
            org.actionError = '';
            org.tab = 'preview';
            if (state.view === 'organize') renderOrganize();
            startOrganizePolling();
            orgKickPoll(150);
            toast('已开始重试失败项', 'ok');
            return;
          } catch (err2) {
            org.retryBusy = false;
            const msg2 = orgErrorText(err2);
            org.actionError = msg2;
            toast(`重试失败：${msg2}`, 'error');
            if (state.view === 'organize') {
              if (org.tab === 'preview') orgRefreshPreview();
              else orgRefreshLive();
            }
            return;
          }
        }
      }
      const msg = orgErrorText(err);
      org.actionError = msg;
      toast(`重试失败：${msg}`, 'error');
      if (state.view === 'organize') {
        if (org.tab === 'preview') orgRefreshPreview();
        else orgRefreshLive();
      }
    }
  }

  async function orgHandleReload() {
    await loadOrganize({ forceStrategy: true });
    startOrganizePolling();
  }

  function orgHandleAction(action, el) {
    const org = state.organize;
    const job = (el && el.dataset && el.dataset.job) || '';
    switch (action) {
      case 'reload': orgHandleReload(); break;
      case 'scan': orgDoScan(); break;
      case 'pause-job': orgDoPause(job); break;
      case 'resume-job': orgDoResume(job); break;
      case 'cancel-job': orgDoCancel(job); break;
      case 'select-ready': orgSelectAllReady(); break;
      case 'select-none': orgSelectNone(); break;
      case 'execute': orgDoExecute(); break;
      case 'retry-failed': orgDoRetryJob(job || (org.plan && org.plan.jobId) || '', null); break;
      case 'history-reload': orgLoadHistory(); break;
      case 'history-detail': orgOpenHistoryDetail(job); break;
      case 'history-retry': orgDoRetryJob(job, null); break;
      case 'pick-source': openOrgPicker(); break;
      case 'pick-target': openOrgPicker('target'); break;
      case 'reset-target-root':
        org.targetDraft = { cid: '0', name: '网盘根目录', path: '/' };
        orgRefreshTargetBox();
        orgMarkSettingsDirty();
        toast('整理目标已恢复为网盘根目录（保存设置后生效）', 'ok');
        break;
      case 'remove-source': {
        const idx = Number(el && el.dataset ? el.dataset.orgIndex : -1);
        if (Number.isFinite(idx) && idx >= 0) {
          org.sourceDraft = (org.sourceDraft || []).filter((_, i) => i !== idx);
          orgRefreshSourceChips();
          orgMarkSettingsDirty();
        }
        break;
      }
      case 'reset-movie-template': orgResetTemplate('movie'); break;
      case 'reset-tv-template': orgResetTemplate('tv'); break;
      case 'clear-tmdb-key':
        org.clearTmdbKey = !org.clearTmdbKey;
        orgRefreshTmdbUi();
        orgMarkSettingsDirty();
        break;
      case 'clear-tmdb-proxy':
        org.clearTmdbProxy = !org.clearTmdbProxy;
        orgRefreshTmdbUi();
        orgMarkSettingsDirty();
        break;
      case 'tmdb-test': testOrganizeTmdb(); break;
      case 'save-settings': saveOrganizeSettings(); break;
      case 'discard-settings': orgDiscardSettings(); break;
      case 'toggle-org-filters': {
        org.filterOpen = !org.filterOpen;
        const card = document.getElementById('orgFilterCard');
        const body = document.getElementById('orgFilterBody');
        if (card) card.classList.toggle('open', org.filterOpen);
        if (body) body.hidden = !org.filterOpen;
        if (el && el.setAttribute) el.setAttribute('aria-expanded', String(org.filterOpen));
        break;
      }
      case 'toggle-org-vars': {
        org.varsOpen = !org.varsOpen;
        const box = document.getElementById('orgVarsAll');
        if (box) box.hidden = !org.varsOpen;
        if (el) el.textContent = org.varsOpen ? '收起变量 ▴' : `展开全部 ${ORG_TEMPLATE_VARS.length} 个变量 ▾`;
        break;
      }
      case 'goto-tmdb': {
        orgSwitchSubtab('tmdb');
        const keyEl = document.getElementById('orgTmdbKey');
        if (keyEl) {
          keyEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
          setTimeout(() => keyEl.focus(), 60);
        }
        break;
      }
      case 'strategy-import': {
        const f = document.getElementById('orgStrategyFile');
        if (f) f.click();
        break;
      }
      case 'strategy-export': orgExportStrategy(); break;
      case 'strategy-validate': orgValidateStrategy(); break;
      case 'strategy-save': orgSaveStrategy(); break;
      case 'strategy-reset': orgResetStrategy(); break;
      case 'strategy-reload': orgReloadStrategy(); break;
      default: break;
    }
  }

  // ============================================================ 影视整理 · 事件绑定

  function bindOrganizeEvents() {
    const content = $('#content');
    const modalBox = $('#modalBox');
    if (!content || !modalBox) return;

    content.addEventListener('click', (e) => {
      if (state.view !== 'organize') return;
      const t = e.target;
      if (!t || !t.closest) return;
      const tabBtn = t.closest('[data-org-tab]');
      if (tabBtn && content.contains(tabBtn)) {
        e.preventDefault();
        orgSwitchTab(tabBtn.dataset.orgTab);
        return;
      }
      const subTabBtn = t.closest('[data-org-subtab]');
      if (subTabBtn && content.contains(subTabBtn)) {
        e.preventDefault();
        orgSwitchSubtab(subTabBtn.dataset.orgSubtab);
        return;
      }
      const varBtn = t.closest('[data-org-var]');
      if (varBtn && content.contains(varBtn)) {
        e.preventDefault();
        orgInsertVar(varBtn.dataset.orgVar);
        return;
      }
      const goBtn = t.closest('[data-org-go]');
      if (goBtn && content.contains(goBtn)) {
        e.preventDefault();
        gotoView(goBtn.dataset.orgGo);
        return;
      }
      const actBtn = t.closest('[data-org-action]');
      if (actBtn && content.contains(actBtn)) {
        if (actBtn.disabled) return;
        e.preventDefault();
        orgHandleAction(actBtn.dataset.orgAction, actBtn);
        return;
      }
      const editBtn = t.closest('[data-org-edit]');
      if (editBtn && content.contains(editBtn)) {
        e.preventDefault();
        openOrgItemEditor(editBtn.dataset.orgEdit);
        return;
      }
      const exclBtn = t.closest('[data-org-exclude]');
      if (exclBtn && content.contains(exclBtn)) {
        e.preventDefault();
        orgExcludeItem(exclBtn.dataset.orgExclude);
        return;
      }
      const restBtn = t.closest('[data-org-restore]');
      if (restBtn && content.contains(restBtn)) {
        e.preventDefault();
        orgRestoreItem(restBtn.dataset.orgRestore, false);
        return;
      }
    });

    content.addEventListener('change', (e) => {
      if (state.view !== 'organize') return;
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.id === 'orgRefreshSources') {
        state.organize.refreshSources = Boolean(t.checked);
        return;
      }
      if (t.id === 'orgStrategyFile') {
        const f = t.files && t.files[0];
        if (f) orgImportStrategyFile(f);
        t.value = '';
        return;
      }
      if (t.name === 'orgMode') { orgSyncModeUi(); orgMarkSettingsDirty(); return; }
      if (t.id === 'orgAutoEnabled' || t.id === 'orgAutoScheduleMode') { orgSyncAutoFields(); orgMarkSettingsDirty(); return; }
      if (t.id === 'orgTmdbEnabled') { orgRefreshTmdbUi(); orgMarkSettingsDirty(); return; }
      if (t.matches && t.matches('input[data-org-select]')) {
        orgToggleItem(t.dataset.orgSelect, Boolean(t.checked));
        return;
      }
      if (t.closest && t.closest('#orgSettings') && !t.closest('#orgStrategyCard') && t.type !== 'file') {
        if (t.id === 'orgAutoMode' || t.id === 'orgAutoTime' || t.id === 'orgAutoHours') orgSyncAutoFields();
        orgMarkSettingsDirty();
      }
    });

    content.addEventListener('input', (e) => {
      if (state.view !== 'organize') return;
      const t = e.target;
      if (!t) return;
      if (t.id === 'orgStrategyYaml') { orgSyncStrategyDirty(); return; }
      if (t.closest && t.closest('#orgSettings') && !t.closest('#orgStrategyCard')) {
        if (t.id === 'orgExtensions' || t.id === 'orgMinSizeMB' || t.id === 'orgMaxItems') {
          const sum = document.getElementById('orgFilterSummary');
          if (sum) sum.textContent = orgFilterSummaryText();
        }
        if (t.id === 'orgMovieTemplate' || t.id === 'orgTvTemplate') orgUpdateTemplatePreview();
        if (t.id === 'orgAutoTime' || t.id === 'orgAutoHours') orgSyncAutoFields();
        orgMarkSettingsDirty();
      }
    });

    content.addEventListener('focusin', (e) => {
      if (state.view !== 'organize') return;
      const id = e.target && e.target.id;
      if (id === 'orgMovieTemplate' || id === 'orgTvTemplate') state.organize.lastTemplateId = id;
    });

    modalBox.addEventListener('click', (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const done = t.closest('[data-org-pick-done]');
      if (done) { e.preventDefault(); orgPickDone(); return; }
      const enter = t.closest('[data-org-pick-enter]');
      if (enter) { e.preventDefault(); orgPickEnter(enter.dataset.orgPickEnter || '', enter.dataset.orgPickName || ''); return; }
      const crumb = t.closest('[data-org-pick-crumb]');
      if (crumb) { e.preventDefault(); orgPickCrumb(crumb.dataset.orgPickCrumb); return; }
      const toggle = t.closest('[data-org-pick-toggle]');
      if (toggle) {
        e.preventDefault();
        if (toggle.disabled) return;
        orgPickToggle(toggle.dataset.orgPickToggle || '', toggle.dataset.orgPickName || '');
        return;
      }
      const toggleCur = t.closest('[data-org-pick-toggle-cur]');
      if (toggleCur) {
        e.preventDefault();
        if (toggleCur.disabled) return;
        orgPickToggleCurrent();
        return;
      }
      const up = t.closest('[data-org-pick-up]');
      if (up) { e.preventDefault(); if (!up.disabled) orgPickUp(); return; }
      const refresh = t.closest('[data-org-pick-refresh]');
      if (refresh) { e.preventDefault(); orgPickLoad(); return; }
      const remove = t.closest('[data-org-pick-remove]');
      if (remove) { e.preventDefault(); orgPickRemove(remove.dataset.orgPickRemove || ''); return; }
      const act = t.closest('[data-org-action]');
      if (act) {
        const a = act.dataset.orgAction;
        if (a === 'history-retry') {
          e.preventDefault();
          if (act.disabled) return;
          orgDoRetryJob(act.dataset.job || '', null);
          return;
        }
      }
    });
  }

  function refreshCurrent() {
    if (state.search) return doSearch(state.search);
    const cid = state.cid;
    // 索引模式下直接 loadFiles 只会读本地，看起来“点了没反应”：
    // 先让后端把当前目录回源刷新一遍（写进索引），再读。
    if (state.local) {
      return api('/api/index/refresh', { method: 'POST', body: { cid } })
        .catch(() => null) // 索引没建好/目录已删：忽略，下面回源即可
        .then(() => loadFiles(cid));
    }
    return loadFiles(cid);
  }

  // ------------------------------------------- 1.6.0 实时列表 + 自动核对

  /** 自动核对间隔（秒，0 = 关闭）：后端设置里保存，换设备/重启都跟着走。 */
  async function loadWatchSetting() {
    try {
      const data = await api('/api/index');
      state.indexWatch = Number(data && data.watchSeconds) || 0;
    } catch {
      // 读不到就用默认 15 秒，不影响浏览
    }
    state.watchNextAt = Date.now() + Math.max(1, state.indexWatch) * 1000;
  }

  /** SSE：自己的上传/删除/改名等写操作完成后，服务端推一条「本地索引已更新」。 */
  function startFileEvents() {
    if (state.events || typeof EventSource !== 'function') return;
    if (state.eventsTimer) {
      clearTimeout(state.eventsTimer);
      state.eventsTimer = null;
    }
    try {
      state.events = new EventSource(`${ROOT}api/events`);
    } catch {
      state.events = null;
      return;
    }
    state.events.addEventListener('ready', () => {
      state.sseReady = true;
      state.eventsBackoff = 3000;
    });
    state.events.addEventListener('files', (event) => {
      let data = null;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      onFilesPushed(data);
    });
    state.events.onerror = () => {
      // 服务端 503（连接数满）或登录态失效时，EventSource 的自动重试会一直打；
      // 这里主动关掉，按 3s→6s→…→60s 退避重连。
      state.sseReady = false;
      const es = state.events;
      state.events = null;
      if (es) {
        try {
          es.close();
        } catch {
          /* ignore */
        }
      }
      if (state.eventsTimer) clearTimeout(state.eventsTimer);
      const delay = Math.min(60000, state.eventsBackoff || 3000);
      state.eventsBackoff = Math.min(60000, delay * 2);
      state.eventsTimer = setTimeout(() => {
        state.eventsTimer = null;
        startFileEvents();
      }, delay);
    };
  }

  function onFilesPushed(data) {
    if (!data || state.view !== 'files' || state.search) return;
    const cids = Array.isArray(data.cids) ? data.cids.map(String) : [];
    const ids = Array.isArray(data.ids) ? data.ids.map(String) : [];
    const touchesCurrent =
      cids.includes(String(state.cid)) || ids.some((id) => state.files.some((file) => String(file.id) === id));
    if (!touchesCurrent) return;
    if (state.loading) {
      state.pendingReload = true;
      return;
    }
    // 索引已经由服务端更新：直接读本地，不再请求 115。
    loadFiles(state.cid, { preserve: true }).then(() => {
      state.watchNextAt = 0;
    });
  }

  function startIndexWatch() {
    if (state.watchTimer) return;
    state.watchTimer = setInterval(indexWatchTick, 1000);
  }

  /**
   * 自动核对：只查正在看的这个目录，每次 1 个请求；没变就结束，变了才补索引并刷新。
   * 别人（手机端、网页端）改了目录时，默认 15 秒内发现。
   */
  async function indexWatchTick() {
    if (!state.loggedIn || state.view !== 'files' || state.search || state.loading) return;
    // 只有本地索引在供列表时才核对：没建索引时列表本来就走云端，不需要再查。
    if (!state.local) return;
    if (document.visibilityState === 'hidden') return;
    const seconds = Number(state.indexWatch) || 0;
    if (seconds <= 0) return;
    const now = Date.now();
    if (now < state.watchNextAt || state.watchBusy) return;
    state.watchNextAt = now + seconds * 1000;
    state.watchBusy = true;
    const cid = String(state.cid);
    try {
      const result = await api(`/api/index/watch?cid=${enc(cid)}`);
      if (cid !== String(state.cid)) return;
      if (result && result.changed) {
        // 变了才多花几个请求：先把这个目录补进索引，再重读本地。
        await api('/api/index/refresh', { method: 'POST', body: { cid } }).catch(() => null);
        if (cid === String(state.cid)) {
          await loadFiles(cid, { preserve: true });
          toast('目录有变化，已自动刷新', 'info');
        }
      }
    } catch (err) {
      // 核对失败不打扰用户（断网/风控时下一轮再试）；登录失效就慢一点再试。
      if (err && err.needLogin) state.watchNextAt = Date.now() + 60000;
    } finally {
      state.watchBusy = false;
    }
  }

  async function doSearch(keyword) {
    state.search = keyword;
    state.selection.clear();
    if (!keyword) {
      state.searchResults = null;
      state.searchSource = '';
      return loadFiles(state.cid);
    }
    state.loading = true;
    render();
    try {
      const result = await api(`/api/index/search?q=${enc(keyword)}&limit=500`);
      state.searchResults = result.files;
      state.searchSource = result.source || '';
      state.view = 'files';
    } catch (err) {
      handleError(err);
    } finally {
      state.loading = false;
      render();
    }
  }

  function currentFiles() {
    return state.searchResults || state.files;
  }

  function pageTitle(view) {
    const titles = {
      home: '首页概览', files: '我的文件', offline: '离线下载', downloads: '下载任务',
      share: '分享链接', junk: '垃圾清理', playback: 'STRM 媒体库', play302: '302 播放',
      organize: '影视整理', sync: '目录同步', settings: '系统设置',
    };
    return titles[view] || '';
  }

  function renderCrumbs() {
    const el = $('#crumbs');
    if (!el) return;
    el.textContent = pageTitle(state.view);
  }

  function filesCrumbsHtml() {
    if (state.search) {
      return `<button type="button" data-root>全部文件</button><span class="sep">/</span><span class="muted small">搜索：${esc(state.search)}</span>`;
    }
    const list = state.crumbs || [];
    return list.map((c, i) => {
      const sep = i ? '<span class="sep">/</span>' : '';
      const current = i === list.length - 1 ? ' current' : '';
      return `${sep}<button type="button" data-cid="${esc(c.id)}" class="${current}">${esc(c.name || c.id)}</button>`;
    }).join('');
  }

  function isVideoFile(file) {
    if (!file || file.isDir) return false;
    const ext = (String(file.name || '').split('.').pop() || '').toLowerCase();
    return ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'ts', 'm2ts', 'mpg', 'mpeg', 'rmvb'].includes(ext);
  }

  function fileActionsHtml(file) {
    const play = isVideoFile(file)
      ? `<button type="button" class="row-icon-btn" data-play-file="${esc(file.id)}" title="302 播放">${icon('play')}</button>`
      : '';
    const dl = `<button type="button" class="row-icon-btn" data-nas="${esc(file.id)}" title="${file.isDir ? '下载整个文件夹到 NAS' : '下载到 NAS'}">${icon('download')}</button>`;
    return `<div class="row-actions">${play}${dl}</div>`;
  }

  function renderToolbar() {
    const el = $('#toolbar');
    if (!el) return;
    if (state.view !== 'files') {
      el.innerHTML = '';
      return;
    }
    const hasSelection = state.selection.size > 0;
    const total = state.searchResults ? state.searchResults.length : state.total;
    const searching = Boolean(state.search);
    const fromIndex = searching ? state.searchSource === 'index' : state.local;
    const sourceChip = searching
      ? `<span class="chip ${fromIndex ? 'ok' : ''}">${fromIndex ? '本地索引搜索' : '云端搜索'}</span>`
      : `<span class="chip ${fromIndex ? 'ok' : ''}">${fromIndex ? '本地索引' : '云端列表'}</span>`;
    const watchChip = !searching && Number(state.indexWatch) > 0
      ? `<span class="chip ft-hide-mobile" title="正在看的目录每 ${Number(state.indexWatch)} 秒自动核对一次，没变不刷新；可在 设置 → 本地索引 关闭">自动核对 ${Number(state.indexWatch)}s</span>`
      : '';
    const sortVal = `${state.order}:${state.asc ? 'asc' : 'desc'}`;
    const sortOptions = [
      ['file_name:asc', '名称 A→Z'],
      ['file_name:desc', '名称 Z→A'],
      ['file_size:desc', '大小 从大到小'],
      ['file_size:asc', '大小 从小到大'],
      ['user_ptime:desc', '时间 从新到旧'],
      ['user_ptime:asc', '时间 从旧到新'],
    ];
    const grid = state.filesView === 'grid';
    const viewToggle = `<div class="view-toggle" role="group" aria-label="视图切换">
      <button type="button" data-files-view="list" class="${grid ? '' : 'active'}" title="列表视图" aria-label="列表视图">${icon('list')}</button>
      <button type="button" data-files-view="grid" class="${grid ? 'active' : ''}" title="网格视图" aria-label="网格视图">${icon('grid')}</button>
    </div>`;
    const bulk = hasSelection ? `
      <div class="bulk-bar">
        <span class="bulk-count">已选 ${state.selection.size} 项</span>
        <button type="button" class="btn" data-action="download">${icon('download')}下载到 NAS</button>
        <button type="button" class="btn" data-action="rename">${icon('edit')}重命名</button>
        <button type="button" class="btn" data-action="move">${icon('move')}移动</button>
        <button type="button" class="btn" data-action="copy">${icon('copy')}复制</button>
        <button type="button" class="btn" data-action="star">${icon('star')}星标</button>
        <button type="button" class="btn" data-action="info">${icon('info')}详情</button>
        <span class="spacer"></span>
        <button type="button" class="btn danger" data-action="remove">${icon('trash')}删除</button>
        <button type="button" class="btn" data-action="clear-selection">取消选择</button>
      </div>` : '';
    el.innerHTML = `
      <div class="files-toolbar card">
        ${bulk}
        <div class="ft-row">
          <div class="ft-actions">
            <button type="button" class="btn primary" data-action="upload">${icon('upload')}上传文件</button>
            <button type="button" class="btn" data-action="mkdir">${icon('folderPlus')}新建文件夹</button>
            <button type="button" class="btn ft-hide-mobile" data-action="verify" title="只查这个目录：本地索引有几项、云端有几项">${icon('refresh')}对比云端</button>
          </div>
          <div class="ft-right">
            ${sourceChip}
            ${watchChip}
            <select id="fileSort" title="排序方式" aria-label="排序方式">
              ${sortOptions.map(([v, label]) => `<option value="${v}" ${v === sortVal ? 'selected' : ''}>${label}</option>`).join('')}
            </select>
            ${viewToggle}
          </div>
        </div>
        <div class="ft-row">
          <div class="ft-crumbs" id="fileCrumbs">${filesCrumbsHtml()}</div>
          ${grid ? '<label class="check-inline" style="margin-top:0"><input type="checkbox" id="selectAllGrid" />全选</label>' : ''}
          <span class="ft-count">共 ${Number(total) || 0} 项</span>
        </div>
      </div>`;
    syncSelectAll();
  }

  function renderFiles() {
    const el = $('#content');
    if (state.loading) {
      el.innerHTML = '<div class="loading">加载中…</div>';
      return;
    }
    const files = currentFiles();
    if (!files.length) {
      el.innerHTML = `<div class="card"><div class="empty">${state.search ? '没有找到匹配的文件' : '这个文件夹是空的'}</div></div>`;
      syncSelectAll();
      return;
    }
    const moreHtml = !state.searchResults && state.hasMore
      ? `<div class="file-more" style="text-align:center;margin-top:14px"><button type="button" class="btn" data-more>加载更多（已显示 ${files.length} / ${state.total}）</button></div>`
      : '';
    const iconBox = (file, big) => {
      const iconInfo = iconFor(file);
      const thumb = !file.isDir && file.thumb
        ? `<img class="ico-thumb" src="${ROOT}api/thumb?u=${enc(file.thumb)}" alt="" loading="lazy" onerror="this.remove()" />`
        : '';
      return thumb
        ? `<div class="icon-type thumb${big ? ' big' : ''}">${thumb}</div>`
        : `<div class="icon-type ${iconInfo.cls}${big ? ' big' : ''}">${iconInfo.glyph}</div>`;
    };

    if (state.filesView === 'grid') {
      const cards = files.map((file) => {
        const selected = state.selection.has(file.id);
        const meta = `${file.isDir ? '文件夹' : fmtSize(file.size)} · ${fmtTime(file.updatedAt)}`;
        return `
          <div class="file-card${selected ? ' selected' : ''}" data-id="${esc(file.id)}">
            <div class="file-card-top">
              <input type="checkbox" data-select ${selected ? 'checked' : ''} aria-label="选择 ${esc(file.name)}" />
              ${fileActionsHtml(file)}
            </div>
            ${iconBox(file, true)}
            <div class="file-card-name label" data-open title="${esc(file.name)}">${esc(file.name)}</div>
            <div class="file-sub">${esc(meta)}</div>
          </div>`;
      }).join('');
      el.innerHTML = `<div class="file-grid">${cards}</div>${moreHtml}`;
      syncSelectAll();
      return;
    }

    const rows = files.map((file) => {
      const selected = state.selection.has(file.id);
      const meta = `${file.isDir ? '文件夹' : fmtSize(file.size)} · ${fmtTime(file.updatedAt)}`;
      return `
        <tr data-id="${esc(file.id)}" class="${selected ? 'selected' : ''}">
          <td class="col-check"><input type="checkbox" data-select ${selected ? 'checked' : ''} aria-label="选择 ${esc(file.name)}" /></td>
          <td class="name">
            ${iconBox(file, false)}
            <span class="file-text">
              <span class="label" data-open title="${esc(file.name)}">${esc(file.name)}</span>
              <span class="file-sub">${esc(meta)}</span>
            </span>
          </td>
          <td class="col-size">${file.isDir ? '—' : esc(fmtSize(file.size))}</td>
          <td class="col-time">${esc(fmtTime(file.updatedAt))}</td>
          <td class="actions">${fileActionsHtml(file)}</td>
        </tr>`;
    }).join('');
    const moreRow = !state.searchResults && state.hasMore
      ? `<tr class="more-row"><td colspan="5"><button type="button" class="btn" data-more>加载更多（已显示 ${files.length} / ${state.total}）</button></td></tr>`
      : '';
    el.innerHTML = `
      <table class="file-table files-list">
        <thead>
          <tr>
            <th class="col-check"><input type="checkbox" id="selectAll" aria-label="全选" /></th>
            <th class="sortable" data-sort="file_name">名称${sortArrow('file_name')}</th>
            <th class="sortable col-size" data-sort="file_size">大小${sortArrow('file_size')}</th>
            <th class="sortable col-time" data-sort="user_ptime">修改时间${sortArrow('user_ptime')}</th>
            <th class="actions"></th>
          </tr>
        </thead>
        <tbody>${rows}${moreRow}</tbody>
      </table>`;
    syncSelectAll();
  }

  function syncSelectAll() {
    const files = currentFiles();
    const picked = files.filter((f) => state.selection.has(f.id)).length;
    for (const box of [$('#selectAll'), $('#selectAllGrid')]) {
      if (!box) continue;
      box.checked = files.length > 0 && picked === files.length;
      box.indeterminate = picked > 0 && picked < files.length;
    }
  }

  function offlineType(url) {
    const u = String(url || '').toLowerCase();
    if (u.startsWith('magnet:')) return { cls: 'violet', icon: 'magnet', label: '磁力' };
    if (u.startsWith('ed2k:')) return { cls: 'blue', icon: 'link', label: 'ED2K' };
    if (u.startsWith('http')) return { cls: 'green', icon: 'cloud', label: 'HTTP' };
    return { cls: 'violet', icon: 'film', label: '离线' };
  }

  function renderOffline() {
    $('#content').innerHTML = `
      <div class="offline-top">
        <div class="card offline-add">
          <h3>添加离线任务</h3>
          <textarea id="offlineUrls" placeholder="每行一个链接，支持 http / magnet / ed2k&#10;magnet:?xt=urn:btih:...&#10;https://example.com/file.iso"></textarea>
          <div class="offline-add-foot">
            <div class="offline-dir-wrap">
              <span class="offline-dir-label">保存目录</span>
              <button type="button" class="offline-dir-btn" id="offlineDirBtn" title="选择离线任务的保存目录">
                ${icon('folder')}<span class="offline-dir-text" id="offlineDirText">${esc(state.offlineDirPath || '全部文件')}</span>${icon('chevronDown')}
              </button>
            </div>
            <button type="button" class="btn" id="offlineClear">清空已完成</button>
            <button type="button" class="btn primary" id="offlineAdd">${icon('plus')}提交任务</button>
          </div>
        </div>
        <div class="card offline-side">
          <div id="offlineStats"><div class="loading" style="padding:16px">加载中…</div></div>
        </div>
      </div>
      <div class="offline-pills" id="offlinePills"></div>
      <div id="offlineList"><div class="loading">加载中…</div></div>`;
    const add = $('#offlineAdd');
    if (add) add.addEventListener('click', addOffline);
    const clear = $('#offlineClear');
    if (clear) clear.addEventListener('click', clearOfflineTasks);
    const dirBtn = $('#offlineDirBtn');
    if (dirBtn) {
      dirBtn.addEventListener('click', async () => {
        const picked = await pickCloudDir(state.offlineDirCid || '0', {
          title: '选择离线保存目录',
          okText: '保存到此处',
          hint: '离线任务下载完成后会保存到这个 115 网盘目录。',
        });
        if (!picked) return;
        state.offlineDirCid = String(picked.cid || '0');
        state.offlineDirPath = picked.path || '全部文件';
        const text = $('#offlineDirText');
        if (text) text.textContent = state.offlineDirPath;
      });
    }
    loadOffline();
  }

  async function loadOffline() {
    const list = $('#offlineList');
    if (!list) return;
    try {
      const data = await api('/api/offline?page=1');
      if (!list.isConnected) return; // 已经切走页面了
      state.offlineData = data;
      const tasks = Array.isArray(data.tasks) ? data.tasks : [];
      const running = tasks.filter((t) => t.status === 1).length;
      const waiting = tasks.filter((t) => t.status === 0).length;
      const done = tasks.filter((t) => t.status === 2).length;
      const quotaTotal = Number(data.quotaTotal) || 0;
      const quotaRemain = data.quota !== undefined ? Number(data.quota) || 0 : 0;
      const used = Math.max(0, quotaTotal - quotaRemain);
      const pct = quotaTotal ? Math.min(100, Math.round((used / quotaTotal) * 100)) : 0;
      const stats = $('#offlineStats');
      if (stats) {
        stats.innerHTML = `
          <div class="quota-box">
            <div class="quota-head"><span>本月离线配额</span><span>${quotaTotal ? `已用 ${pct}%` : '未获取到配额'}</span></div>
            <div class="quota-num" style="margin:4px 0 2px">${quotaTotal ? `剩余 ${quotaRemain}` : '—'}<small>${quotaTotal ? ` / ${quotaTotal} 个` : ''}</small></div>
            <div class="progress"><span class="${pct >= 90 ? 'danger' : pct >= 75 ? 'warn' : 'ok'}" style="width:${pct}%"></span></div>
            <div class="hint">共 ${Number(data.total !== undefined ? data.total : tasks.length) || 0} 个任务</div>
          </div>
          <div class="offline-stat3">
            <div class="offline-stat dl"><div class="num">${running}</div><div class="lab">下载中</div></div>
            <div class="offline-stat wait"><div class="num">${waiting}</div><div class="lab">等待中</div></div>
            <div class="offline-stat done"><div class="num">${done}</div><div class="lab">已完成</div></div>
          </div>`;
      }
      const filter = state.offlineFilter || 'all';
      const pills = $('#offlinePills');
      if (pills) {
        const items = [['all', '全部', tasks.length], ['downloading', '下载中', running], ['waiting', '等待中', waiting], ['done', '已完成', done]];
        pills.innerHTML = items.map(([key, label, count]) => `<button type="button" class="pill ${filter === key ? 'active' : ''}" data-offline-filter="${key}">${label}<span class="cnt">${count}</span></button>`).join('');
      }
      const visible = tasks.filter((t) => (
        filter === 'downloading' ? t.status === 1
          : filter === 'waiting' ? t.status === 0
            : filter === 'done' ? t.status === 2
              : true
      ));
      if (!tasks.length) {
        list.innerHTML = '<div class="card"><div class="empty">还没有离线任务</div></div>';
        return;
      }
      if (!visible.length) {
        list.innerHTML = '<div class="card"><div class="empty">这个状态下没有任务</div></div>';
        return;
      }
      list.innerHTML = `<div class="offline-grid">${visible.map((t) => {
        const statusText = { '-1': '失败', 0: '等待中', 1: '下载中', 2: '已完成' }[t.status] || `状态 ${t.status}`;
        const cls = { '-1': 'error', 0: 'queued', 1: 'running', 2: 'done' }[t.status] || '';
        const typ = offlineType(t.url || t.name);
        const percent = Number(t.status) === 2 ? 100 : Math.max(0, Math.min(100, Math.round(Number(t.percent) || 0)));
        return `<div class="offline-card${cls === 'done' ? ' done' : ''}">
          <div class="offline-card-head">
            <div class="quick-ico ${typ.cls}" title="${typ.label}">${icon(typ.icon)}</div>
            <div class="offline-card-title" title="${esc(t.name || t.infoHash || '')}">${esc(t.name || t.infoHash || '未命名任务')}</div>
            <button type="button" class="row-icon-btn danger" data-offline-del="${esc(t.infoHash)}" title="删除任务">${icon('trash')}</button>
          </div>
          <div class="offline-card-meta">
            <span class="dl-status ${cls}">${statusText}</span>
            <span>${esc(fmtSize(t.size))} · ${percent}%</span>
          </div>
          <div class="progress"><span style="width:${percent}%"></span></div>
        </div>`;
      }).join('')}</div>`;
    } catch (err) {
      handleError(err);
    }
  }

  async function clearOfflineTasks() {
    if (!(await confirmDialog('清空离线任务', '清空所有已完成的离线任务？已完成的任务文件不受影响。'))) return;
    try {
      await api('/api/offline/clear', { method: 'POST', body: { flag: 0 } });
      toast('已清空', 'ok');
      loadOffline();
    } catch (err) {
      handleError(err);
    }
  }

  async function addOffline() {
    const urls = $('#offlineUrls').value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!urls.length) return toast('请先粘贴链接', 'error');
    const dirId = state.offlineDirCid || '0';
    try {
      await api('/api/offline', { method: 'POST', body: { urls, dirId } });
      $('#offlineUrls').value = '';
      toast('离线任务已提交', 'ok');
      loadOffline();
    } catch (err) {
      handleError(err);
    }
  }

  function fmtDateTime(ms) {
    const n = Number(ms || 0);
    if (!n) return '尚未扫描';
    const d = new Date(n);
    const pad = (v) => String(v).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  const JUNK_MB = 1024 * 1024;

  function junkRuleRow(rule) {
    const tokens = [
      ...(rule.keywords || []).map((kw) => ({ text: String(kw), prefix: '' })),
      ...(rule.extensions || []).map((ext) => ({ text: String(ext), prefix: '*' })),
    ];
    const shown = tokens.slice(0, 4);
    const more = tokens.length - shown.length;
    const chips = shown.map((tk) => `<span class="tag plain">${esc(tk.prefix)}${esc(tk.text)}</span>`).join('')
      + (more > 0 ? `<span class="tag plain">+${more}</span>` : '');
    const size = rule.sizeEquals === 0
      ? '<span class="tag ok">0 B</span>'
      : rule.maxSize
        ? `<span class="tag ok">≤ ${fmtSize(rule.maxSize)}</span>`
        : '';
    const risk = rule.risk === 'high'
      ? '<span class="tag warn">谨慎</span>'
      : rule.risk === 'medium'
        ? '<span class="tag warn">可能误判</span>'
        : '';
    const desc = rule.desc ? String(rule.desc) : '';
    return `
      <div class="junk-rule${rule.enabled === false ? ' is-off' : ''}">
        <div class="junk-rule-top">
          <label class="jr-check" title="启用 / 停用这条规则">
            <input type="checkbox" data-junk-enable="${esc(rule.id)}" ${rule.enabled !== false ? 'checked' : ''} aria-label="启用 ${esc(rule.title)}" />
          </label>
          <span class="junk-rule-name" title="${esc(rule.title)}">${esc(rule.title)}</span>
          <span class="tag plain">${rule.builtin ? '内置' : '自定义'}</span>
          ${risk}${size}
          <span class="junk-rule-ops">
            <button type="button" class="row-icon-btn" data-junk-edit="${esc(rule.id)}" title="编辑规则" aria-label="编辑规则">${icon('edit')}</button>
            <button type="button" class="row-icon-btn danger" data-junk-del="${esc(rule.id)}" title="删除规则" aria-label="删除规则">${icon('trash')}</button>
          </span>
        </div>
        <div class="junk-rule-chips">${chips || '<span class="small muted">按体积条件匹配</span>'}</div>
        ${desc ? `<div class="junk-rule-desc small muted" title="${esc(desc)}">${esc(desc)}</div>` : ''}
      </div>`;
  }

  function junkFiltered() {
    const result = state.junkResult;
    if (!result) return [];
    const q = String(state.junkSearch || '').trim().toLowerCase();
    const ruleId = state.junkRuleFilter || '';
    return result.candidates.filter((file) => {
      if (ruleId && file.ruleId !== ruleId) return false;
      if (!q) return true;
      return `${file.name} ${file.path}`.toLowerCase().includes(q);
    });
  }

  function junkSelectedBytes() {
    const result = state.junkResult;
    if (!result) return 0;
    return result.candidates
      .filter((file) => state.junkSelected.has(file.id))
      .reduce((sum, file) => sum + Number(file.size || 0), 0);
  }

  function junkRulesCardHtml(rules) {
    const open = state.junkRulesOpen !== false;
    const enabled = rules.filter((rule) => rule.enabled !== false);
    if (!open) {
      const chips = enabled.slice(0, 4).map((rule) => `<span class="tag plain">${esc(rule.title)}</span>`).join('')
        + (enabled.length > 4 ? `<span class="tag plain">+${enabled.length - 4}</span>` : '');
      return `
        <div class="junk-rules-collapsed">
          <span class="junk-rules-count">已启用 <b>${enabled.length}</b> / ${rules.length} 条清理规则</span>
          <span class="junk-rules-tags">${chips || '<span class="small muted">未启用任何规则</span>'}</span>
          <button type="button" class="btn small" id="junkRulesToggle">展开配置 ▾</button>
        </div>`;
    }
    return `
      <div class="junk-rules-head">
        <div>
          <div class="org-card-title">清理规则</div>
          <div class="org-card-sub">命中关键词 / 后缀且满足体积限制即检出；「谨慎」类默认不启用</div>
        </div>
        <div class="junk-rules-actions">
          <button type="button" class="btn small ghost" id="junkRulesToggle">收起 ▴</button>
          <button type="button" class="btn small" id="junkRestore">恢复内置规则</button>
          <button type="button" class="btn small" id="junkNewRule">${icon('plus')}新建规则</button>
        </div>
      </div>
      ${rules.length
        ? `<div class="junk-rules-grid">${rules.map(junkRuleRow).join('')}</div>`
        : '<div class="empty">还没有规则，点「恢复内置规则」或新建一条。</div>'}`;
  }

  function renderJunk() {
    const rules = state.junkRules || [];
    const result = state.junkResult;
    const changed = Boolean(
      state.junkSignature && state.junkScannedSignature && state.junkSignature !== state.junkScannedSignature,
    );
    const scopeLabel = state.junkScopeCids.length ? state.junkScopeNames.join(' / ') : '全部已索引文件';
    const selectedBytes = junkSelectedBytes();

    $('#content').innerHTML = `
      <div class="junk-page">
        <section class="card junk-console">
          <div class="junk-console-main">
            <div class="junk-scope-row">
              <span class="chip junk-scope-chip" title="${esc(scopeLabel)}">${icon('folder')}<span class="junk-scope-text">范围：${esc(scopeLabel)}</span></span>
              <button type="button" class="btn small" id="junkPick">${icon('folder')}选择文件夹</button>
              ${state.junkScopeCids.length ? '<button type="button" class="btn ghost small btn-text" id="junkPickClear">清除范围</button>' : ''}
            </div>
            <div class="hint">基于本机索引离线筛选，不消耗 115 API；确认后移入回收站</div>
          </div>
          <button type="button" class="btn primary junk-scan-btn" id="junkScan">${icon('search')}扫描文件</button>
        </section>

        <section class="card junk-rules-card">
          ${junkRulesCardHtml(rules)}
        </section>

        <section class="card junk-result-card">
          <div class="junk-stats">
            <div class="junk-stat">
              <div class="junk-stat-k">命中文件</div>
              <div class="junk-stat-v" id="junkStatCount">${result ? fmtCount(result.total) : 0}</div>
              <div class="junk-stat-s">扫描后显示匹配数量</div>
            </div>
            <div class="junk-stat">
              <div class="junk-stat-k">可释放空间</div>
              <div class="junk-stat-v" id="junkStatSize">${result && result.wastedBytes ? fmtSize(result.wastedBytes) : '0 B'}</div>
              <div class="junk-stat-s">按本机索引中的文件大小统计</div>
            </div>
            <div class="junk-stat">
              <div class="junk-stat-k">已选择</div>
              <div class="junk-stat-v" id="junkStatSel">${state.junkSelected.size} 项</div>
              <div class="junk-stat-s" id="junkStatSelSize">合计 ${selectedBytes ? fmtSize(selectedBytes) : '0 B'}</div>
            </div>
            <div class="junk-stat">
              <div class="junk-stat-k">索引快照</div>
              <div class="junk-stat-v sm" id="junkStatSnap">${state.junkScannedAt ? fmtDateTime(state.junkScannedAt) : '尚未扫描'}</div>
              <div class="junk-stat-s">${changed ? '<span class="tag warn">规则已修改</span>' : '上次扫描时间'}</div>
            </div>
          </div>

          <div class="junk-toolbar">
            <div class="junk-toolbar-left">
              <div class="junk-search">
                ${icon('search')}
                <input id="junkSearch" value="${esc(state.junkSearch)}" placeholder="搜索文件名或路径" aria-label="搜索文件名或路径" />
              </div>
              <select id="junkFilter" class="junk-filter" aria-label="按规则筛选">
                <option value="">全部规则</option>
                ${rules.map((rule) => `<option value="${esc(rule.id)}" ${state.junkRuleFilter === rule.id ? 'selected' : ''}>${esc(rule.title)}</option>`).join('')}
              </select>
            </div>
            <div class="junk-toolbar-right">
              <button type="button" class="btn" id="junkSelectAll">全选当前</button>
              <button type="button" class="btn ghost btn-text" id="junkClear">清空结果</button>
              <button type="button" class="btn danger-solid" id="junkDelete" ${result && state.junkSelected.size ? '' : 'disabled'}>${icon('trash')}移入回收站 (${state.junkSelected.size})</button>
            </div>
          </div>
          ${changed ? '<div class="banner warn">规则有改动，当前结果可能已过期，建议重新扫描。</div>' : ''}
          <div id="junkTable"></div>
        </section>
      </div>`;

    $('#junkScan')?.addEventListener('click', () => scanJunk());
    $('#junkRulesToggle')?.addEventListener('click', () => {
      state.junkRulesOpen = !(state.junkRulesOpen !== false);
      renderJunk();
    });
    $('#junkPick')?.addEventListener('click', async () => {
      const picked = await pickJunkFolder();
      if (!picked) return;
      state.junkScopeCids = [picked.id];
      state.junkScopeNames = [picked.name];
      renderJunk();
    });
    $('#junkPickClear')?.addEventListener('click', () => {
      state.junkScopeCids = [];
      state.junkScopeNames = [];
      renderJunk();
    });
    $('#junkRestore')?.addEventListener('click', restoreJunkRules);
    $('#junkNewRule')?.addEventListener('click', () => editJunkRule(null));
    $('#junkClear')?.addEventListener('click', () => {
      state.junkResult = null;
      state.junkSelected = new Set();
      renderJunk();
    });
    $('#junkSelectAll')?.addEventListener('click', () => {
      const rows = junkFiltered();
      const allSelected = rows.length > 0 && rows.every((file) => state.junkSelected.has(file.id));
      for (const file of rows) {
        if (allSelected) state.junkSelected.delete(file.id);
        else state.junkSelected.add(file.id);
      }
      paintJunk();
    });
    $('#junkDelete')?.addEventListener('click', () => deleteJunkFiles());
    $('#junkSearch')?.addEventListener('input', (event) => {
      state.junkSearch = event.target.value;
      paintJunk();
    });
    $('#junkFilter')?.addEventListener('change', (event) => {
      state.junkRuleFilter = event.target.value;
      paintJunk();
    });

    const box = $('#content');
    box.querySelectorAll('[data-junk-enable]').forEach((input) => {
      input.addEventListener('change', () => {
        const rule = (state.junkRules || []).find((item) => item.id === input.dataset.junkEnable);
        if (!rule) return;
        rule.enabled = input.checked;
        persistJunkRules();
      });
    });
    box.querySelectorAll('[data-junk-edit]').forEach((button) => {
      button.addEventListener('click', () => {
        const rule = (state.junkRules || []).find((item) => item.id === button.dataset.junkEdit);
        if (rule) editJunkRule(rule);
      });
    });
    box.querySelectorAll('[data-junk-del]').forEach((button) => {
      button.addEventListener('click', async () => {
        const rule = (state.junkRules || []).find((item) => item.id === button.dataset.junkDel);
        if (!rule) return;
        const ok = await confirmDialog('删除这条规则？', `规则「${rule.title}」会被移除，已扫描的结果不会自动重算。`);
        if (!ok) return;
        state.junkRules = (state.junkRules || []).filter((item) => item.id !== rule.id);
        await persistJunkRules();
        renderJunk();
      });
    });

    paintJunk();
  }

  function paintJunk() {
    const table = $('#junkTable');
    if (!table) return;
    const result = state.junkResult;
    const rows = junkFiltered();

    const countEl = $('#junkStatCount');
    const sizeEl = $('#junkStatSize');
    const selEl = $('#junkStatSel');
    const selSizeEl = $('#junkStatSelSize');
    const selectedBytes = junkSelectedBytes();
    if (countEl) countEl.textContent = result ? fmtCount(result.total) : '0';
    if (sizeEl) sizeEl.textContent = result && result.wastedBytes ? fmtSize(result.wastedBytes) : '0 B';
    if (selEl) selEl.textContent = `${state.junkSelected.size} 项`;
    if (selSizeEl) selSizeEl.textContent = `合计 ${selectedBytes ? fmtSize(selectedBytes) : '0 B'}`;

    const delBtn = $('#junkDelete');
    if (delBtn) {
      const n = state.junkSelected.size;
      delBtn.disabled = !result || n === 0;
      delBtn.innerHTML = `${icon('trash')}移入回收站 (${n})`;
    }
    const allBtn = $('#junkSelectAll');
    if (allBtn) {
      const allSelected = rows.length > 0 && rows.every((file) => state.junkSelected.has(file.id));
      allBtn.textContent = allSelected ? '取消全选当前' : '全选当前';
    }

    if (!result) {
      table.innerHTML = `<div class="junk-empty">${icon('search')}<div>选好上方清理规则后，点击「扫描文件」开始检查</div></div>`;
      return;
    }
    if (!result.candidates.length) {
      table.innerHTML = `<div class="junk-empty">${icon('check')}<div>没有找到符合条件的文件</div></div>`;
      return;
    }
    if (!rows.length) {
      table.innerHTML = `<div class="junk-empty">${icon('search')}<div>当前筛选条件下没有结果，换个关键词或改成「全部规则」</div></div>`;
      return;
    }

    const allChecked = rows.length > 0 && rows.every((file) => state.junkSelected.has(file.id));
    table.innerHTML = `
      <div class="junk-table-meta">显示 ${rows.length} / ${result.total} 项 · 共检查 ${fmtCount(result.scannedFiles)} 个文件 · 范围 ${result.scope === 'folders' ? '指定文件夹' : '全部已索引文件'}${result.truncated ? ` · 结果较多，只列出前 ${result.candidates.length} 个` : ''}</div>
      <table class="junk-table">
        <thead><tr>
          <th class="col-check"><input type="checkbox" id="junkAll" ${allChecked ? 'checked' : ''} aria-label="全选当前结果" /></th>
          <th>文件名与所属路径</th>
          <th>命中规则</th>
          <th class="col-size">大小</th>
          <th class="actions"></th>
        </tr></thead>
        <tbody>
          ${rows.map((file) => `
            <tr class="junk-row${state.junkSelected.has(file.id) ? ' selected' : ''}" data-junk-row="${esc(file.id)}">
              <td class="col-check"><input type="checkbox" data-junk="${esc(file.id)}" ${state.junkSelected.has(file.id) ? 'checked' : ''} aria-label="选择 ${esc(file.name)}" /></td>
              <td class="junk-name-cell">
                <div class="junk-name" title="${esc(file.name)}">${esc(file.name)}</div>
                <div class="junk-path small muted" title="${esc(file.path || '')}">${esc(file.path || '—')}</div>
              </td>
              <td class="junk-rule-cell"><span class="tag plain">${esc(file.ruleTitle || file.ruleId || '')}</span></td>
              <td class="col-size">${file.size ? esc(fmtSize(file.size)) : '0 B'}</td>
              <td class="actions"><button type="button" class="row-icon-btn danger" data-junk-del-one="${esc(file.id)}" title="移入回收站" aria-label="移入回收站">${icon('trash')}</button></td>
            </tr>`).join('')}
        </tbody>
      </table>`;

    $('#junkAll')?.addEventListener('change', (event) => {
      for (const file of rows) {
        if (event.target.checked) state.junkSelected.add(file.id);
        else state.junkSelected.delete(file.id);
      }
      paintJunk();
    });
    for (const box of table.querySelectorAll('[data-junk]')) {
      box.addEventListener('change', () => {
        const id = box.dataset.junk;
        if (box.checked) state.junkSelected.add(id);
        else state.junkSelected.delete(id);
        paintJunk();
      });
    }
    for (const btn of table.querySelectorAll('[data-junk-del-one]')) {
      btn.addEventListener('click', () => deleteJunkFiles([btn.dataset.junkDelOne]));
    }
  }

  async function persistJunkRules() {
    try {
      const data = await api('/api/junk/rules', {
        method: 'POST',
        body: { rules: state.junkRules },
      });
      state.junkRules = data.rules || state.junkRules;
      state.junkSignature = data.signature || '';
    } catch (err) {
      toast(`保存规则失败：${err.message}`);
      await loadJunkRules();
    }
  }

  async function restoreJunkRules() {
    const ok = await confirmDialog('恢复内置规则？', '当前的规则改动（包括自定义规则）会被内置默认值替换，已扫描结果不会自动重算。');
    if (!ok) return;
    try {
      const data = await api('/api/junk/rules/defaults');
      state.junkRules = data.rules || [];
      state.junkSignature = data.signature || '';
      await persistJunkRules();
      renderJunk();
    } catch (err) {
      toast(`恢复失败：${err.message}`);
    }
  }

  async function editJunkRule(rule) {
    const isNew = !rule;
    const current = rule || {
      id: '',
      title: '',
      desc: '',
      risk: 'medium',
      keywords: [],
      extensions: [],
      maxSize: 0,
      sizeEquals: null,
      enabled: true,
    };
    const zero = current.sizeEquals === 0;
    const box = openModal(`
      <header><h2>${isNew ? '新建规则' : '编辑规则'}</h2><button class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
      <div class="body">
        <div class="field"><label>名称</label><input id="jrTitle" maxlength="40" value="${esc(current.title)}" placeholder="例如：预告片与小样" /></div>
        <div class="field"><label>说明（可选）</label><input id="jrDesc" maxlength="200" value="${esc(current.desc)}" /></div>
        <div class="field">
          <label>关键词（每行一个，文件名包含即命中，不区分大小写）</label>
          <textarea id="jrKeywords" rows="6" placeholder="最新地址&#10;加群">${esc((current.keywords || []).join('\n'))}</textarea>
        </div>
        <div class="field"><label>后缀（逗号分隔，可留空）</label><input id="jrExt" value="${esc((current.extensions || []).join(', '))}" placeholder=".tmp, .bak" /></div>
        <div class="row" style="gap:10px">
          <div class="field" style="flex:1">
            <label>体积上限（MB，0 = 不限）</label>
            <input id="jrMax" type="number" min="0" value="${current.maxSize ? Math.round(current.maxSize / JUNK_MB) : 0}" />
          </div>
          <div class="field" style="flex:1">
            <label>标记</label>
            <select id="jrRisk">
              <option value="low" ${current.risk === 'low' ? 'selected' : ''}>正常</option>
              <option value="medium" ${current.risk === 'medium' ? 'selected' : ''}>可能误判</option>
              <option value="high" ${current.risk === 'high' ? 'selected' : ''}>谨慎（默认不勾选）</option>
            </select>
          </div>
        </div>
        <label class="row" style="gap:6px;align-items:center">
          <input type="checkbox" id="jrZero" ${zero ? 'checked' : ''} />
          <span class="small">只匹配 0 字节的空文件（忽略上面的关键词与体积上限）</span>
        </label>
      </div>
      <footer>
        <button class="btn" data-close>取消</button>
        <button class="btn primary" id="jrSave">保存</button>
      </footer>`);

    $('#jrSave', box).addEventListener('click', async () => {
      const title = ($('#jrTitle', box).value || '').trim();
      if (!title) {
        toast('规则名称不能为空');
        return;
      }
      const keywords = ($('#jrKeywords', box).value || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const extensions = ($('#jrExt', box).value || '')
        .split(/[,，\s]+/)
        .map((ext) => ext.trim().toLowerCase())
        .filter(Boolean)
        .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`));
      const maxMb = Number($('#jrMax', box).value || 0);
      const isZero = $('#jrZero', box).checked;
      const nextRule = {
        id: current.id || `custom-${Date.now().toString(36)}`,
        title,
        desc: ($('#jrDesc', box).value || '').trim(),
        risk: $('#jrRisk', box).value || 'medium',
        keywords: isZero ? [] : keywords,
        extensions: isZero ? [] : extensions,
        maxSize: isZero ? 0 : Math.max(0, Math.round(maxMb * JUNK_MB)),
        sizeEquals: isZero ? 0 : null,
        builtin: Boolean(current.builtin),
        enabled: current.enabled !== false,
      };
      if (!nextRule.keywords.length && !nextRule.extensions.length && nextRule.sizeEquals === null) {
        toast('至少写一个关键词、后缀，或勾选「只匹配 0 字节」');
        return;
      }
      const list = [...(state.junkRules || [])];
      const index = list.findIndex((item) => item.id === nextRule.id);
      if (index >= 0) list[index] = nextRule;
      else list.push(nextRule);
      state.junkRules = list;
      closeModal(null);
      await persistJunkRules();
      renderJunk();
    });
  }

  function pickJunkFolder() {
    return new Promise((resolve) => {
      const box = openModal(`
        <header><h2>选择要清理的文件夹</h2><button class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
        <div class="body">
          <div class="small muted" id="jpPath" style="margin-bottom:8px">全部文件</div>
          <div class="dirlist" id="jpList"><div class="empty">加载中…</div></div>
        </div>
        <footer>
          <button class="btn" data-close>取消</button>
          <button class="btn primary" id="jpPick">清理这个文件夹</button>
        </footer>`);
      modalResolve = resolve;

      let cid = '0';
      const trail = [{ id: '0', name: '全部文件' }];

      const paint = () => {
        $('#jpPath', box).textContent = trail.map((item) => item.name).join(' / ');
      };

      const load = async (nextCid) => {
        paint();
        const list = $('#jpList', box);
        list.innerHTML = '<div class="empty">加载中…</div>';
        try {
          const page = await api(`/api/index/tree?cid=${encodeURIComponent(nextCid)}&limit=200&showDir=1`);
          const dirs = (page.files || []).filter((file) => file.isDir);
          if (!dirs.length) {
            list.innerHTML = '<div class="empty">这里没有子文件夹</div>';
            return;
          }
          list.innerHTML = dirs.map((dir) => `
            <button class="dir-row" data-dir="${esc(dir.id)}">
              <span>${icon('folder')} ${esc(dir.name)}</span>
              <span class="small muted">进入 →</span>
            </button>`).join('');
          for (const row of list.querySelectorAll('[data-dir]')) {
            row.addEventListener('click', () => {
              cid = row.dataset.dir;
              const dir = dirs.find((item) => item.id === cid);
              trail.push({ id: cid, name: dir ? dir.name : cid });
              load(cid);
            });
          }
        } catch (err) {
          list.innerHTML = `<div class="empty">加载失败：${esc(err.message)}</div>`;
        }
      };

      $('#jpPick', box).addEventListener('click', () => {
        const last = trail[trail.length - 1];
        closeModal({ id: last.id, name: last.name });
      });
      load(cid);
    });
  }

  async function loadJunkRules() {
    try {
      const data = await api('/api/junk/rules');
      state.junkRules = data.rules || [];
      state.junkSignature = data.signature || '';
      state.junkScannedSignature = data.scannedSignature || '';
      state.junkScannedAt = Number(data.scannedAt) || 0;
      if (state.view === 'junk') renderJunk();
      return data;
    } catch (err) {
      console.warn('load junk rules failed', err);
      return null;
    }
  }

  async function scanJunk() {
    const enabled = (state.junkRules || []).filter((rule) => rule.enabled !== false);
    if (!enabled.length) {
      toast('至少启用一条规则再扫描');
      return;
    }
    const button = $('#junkScan');
    if (button) {
      button.disabled = true;
      button.innerHTML = `${icon('refresh')}扫描中…`;
    }
    try {
      const result = await api('/api/junk/scan', {
        method: 'POST',
        body: {
          rules: state.junkRules,
          cids: state.junkScopeCids,
          limit: 1000,
        },
      });
      state.junkResult = result;
      state.junkSelected = new Set();
      state.junkSignature = result.signature || state.junkSignature;
      state.junkScannedSignature = result.signature || '';
      state.junkScannedAt = Number(result.scannedAt) || Date.now();
      // 出结果后自动折叠规则区，让结果直接出现在首屏
      state.junkRulesOpen = false;
      renderJunk();
    } catch (err) {
      toast(`扫描失败：${err.message}`);
      if (button) {
        button.disabled = false;
        button.innerHTML = `${icon('search')}扫描文件`;
      }
    }
  }

  async function deleteJunkFiles(idsOverride) {
    const single = Array.isArray(idsOverride);
    const ids = single ? idsOverride.map(String) : [...state.junkSelected];
    if (!ids.length) {
      toast('先勾选要清理的文件');
      return;
    }
    const ok = await confirmDialog(
      '移入 115 回收站？',
      `选中的 ${ids.length} 个文件会移到 115 回收站，可在 115 里还原，不是立即永久删除。`,
    );
    if (!ok) return;
    const button = $('#junkDelete');
    if (button && !single) {
      button.disabled = true;
      button.innerHTML = `${icon('refresh')}清理中…`;
    }
    try {
      const result = await api('/api/junk/delete', {
        method: 'POST',
        body: { ids },
      });
      toast(result.message || '已清理');
      if (state.junkResult) {
        const failedIds = new Set((result.failed || []).map((item) => item.id));
        const removed = ids.filter((id) => !failedIds.has(id));
        state.junkResult.candidates = state.junkResult.candidates.filter((file) => !removed.includes(file.id));
        state.junkResult.total = state.junkResult.candidates.length;
        state.junkResult.wastedBytes = state.junkResult.candidates.reduce((sum, file) => sum + Number(file.size || 0), 0);
      }
      if (single) {
        for (const id of ids) state.junkSelected.delete(id);
      } else {
        state.junkSelected = new Set();
      }
      if (result.failed && result.failed.length) {
        toast(`${result.failed.length} 个失败：${result.failed[0].error}`);
      }
      renderJunk();
    } catch (err) {
      toast(`清理失败：${err.message}`);
      if (button && !single) {
        button.disabled = false;
        button.innerHTML = `${icon('trash')}移入回收站 (${state.junkSelected.size})`;
      }
    }
  }

  function renderShare() {
    $('#content').innerHTML = `
      <div class="card" style="max-width:720px">
        <h3>打开分享链接</h3>
        <div class="field"><label>分享码</label><input id="shareCode" placeholder="例如 kz9ft9 或完整链接 https://115.com/s/xxxx" /></div>
        <div class="field"><label>提取码（可选）</label><input id="sharePassword" placeholder="4 位提取码" /></div>
        <button class="btn primary" id="shareOpen" style="align-self:flex-start">浏览分享</button>
      </div>
      <div id="shareList" style="margin-top:14px"></div>`;
    const btn = $('#shareOpen');
    if (btn) btn.addEventListener('click', openShare);
  }

  function parseShareInput(value) {
    const text = String(value || '').trim();
    const match = text.match(/115\.com\/s\/([a-z0-9]+)/i);
    if (match) return match[1];
    return text;
  }

  async function openShare() {
    const code = parseShareInput($('#shareCode').value);
    const password = $('#sharePassword').value.trim();
    if (!code) return toast('请输入分享码', 'error');
    const target = $('#shareList');
    if (!target) return;
    target.innerHTML = '<div class="loading">加载中…</div>';
    try {
      const data = await api(`/api/share?code=${enc(code)}&password=${enc(password)}`);
      if (!data.files.length) {
        target.innerHTML = '<div class="empty">这个分享里没有文件</div>';
        return;
      }
      target.innerHTML = `
        <table class="file-table">
          <thead><tr><th>名称</th><th>大小</th><th></th></tr></thead>
          <tbody>${data.files.map((f) => `
            <tr>
              <td class="name"><div class="icon-type ${iconFor(f).cls}">${iconFor(f).glyph}</div><span class="label">${esc(f.name)}</span></td>
              <td class="small muted" style="width:110px">${f.isDir ? '文件夹' : fmtSize(f.size)}</td>
              <td class="actions">${f.isDir ? '' : `<a class="btn ghost" href="${ROOT}api/share/download?code=${enc(code)}&password=${enc(password)}&fileId=${enc(f.id)}&proxy=1">下载</a>`}</td>
            </tr>`).join('')}</tbody>
        </table>`;
    } catch (err) {
      target.innerHTML = `<div class="empty">${esc(err.message)}</div>`;
    }
  }

  // ------------------------------------------------------- NAS 下载任务视图

  const DL_STATUS_TEXT = {
    queued: '排队中',
    running: '下载中',
    done: '已完成',
    error: '失败',
    cancelled: '已取消',
    interrupted: '已中断',
    transferring: '转存中',
  };

  function fmtSpeed(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '-';
    return `${fmtSize(n)}/s`;
  }

  const DL_DIR_KEY = '115drive.downloadDir';

  const FN_APP_NAME = '115drive';
  let fnSdkPromise = null;

  /**
   * 载入飞牛 JS SDK（@trimjs/web-app，已随包内置在 vendor/ 下）。
   *
   * 只有运行在飞牛的应用窗口（iframe）里才有宿主能力；独立浏览器里
   * isStandaloneWeb 为 true，此时返回 null，前端退回内置的目录浏览。
   */
  function loadHostSdk() {
    if (fnSdkPromise) return fnSdkPromise;
    fnSdkPromise = (async () => {
      try {
        const mod = await import(`${ROOT}vendor/trim-web-app.js`);
        const TrimApp = mod.TrimApp || mod.default;
        if (typeof TrimApp !== 'function') return null;
        const sdk = new TrimApp({ appName: FN_APP_NAME, debug: false });
        // 宿主桥接没起来时不能让「选择目录」一直转圈：3 秒后明确失败。
        await Promise.race([
          sdk.ready(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('飞牛宿主 SDK 初始化超时')), 3000)),
        ]);
        return sdk.isStandaloneWeb ? null : sdk;
      } catch (err) {
        // 允许下次点击重试，而不是把 null 永久缓存。
        fnSdkPromise = null;
        console.warn('[picker] 宿主 SDK 不可用', err && err.message ? err.message : err);
        return null;
      }
    })();
    return fnSdkPromise;
  }

  function savedDownloadDir() {
    try {
      return localStorage.getItem(DL_DIR_KEY) || '';
    } catch {
      return '';
    }
  }

  function rememberDownloadDir(dir) {
    try {
      localStorage.setItem(DL_DIR_KEY, dir);
    } catch {
      /* 隐私模式/配额满：记不住就算了，不影响下载 */
    }
  }

  /**
   * 选一个 NAS 上的保存目录。
   *
   * 优先用飞牛自带的目录选择器（系统会把用户选中的目录授权给本应用），
   * 只有在独立浏览器 / 宿主不可用时才退回下面的内置目录浏览。
   * 返回绝对路径；用户取消时返回 null。
   */
  /**
   * 选择下载缓存目录。
   *
   * 旧实现只能手填，填到没授权的目录时后端会静默退回默认值，看起来就是「改不动」。
   * 现在优先用飞牛自带的目录选择器，选完立刻保存；越界时后端直接报错
   * （CACHE_OUT_OF_SCOPE）而不是假装成功。
   */
  async function pickCacheDir() {
    const input = $('#strgCache');
    const picked = await pickDownloadDir(input ? input.value : '', {
      purpose: 'cache',
      remember: false,
      title: '选择下载缓存目录',
    });
    if (!picked) return;
    const target = /[/\\]cache$/.test(picked) ? picked : picked + '/cache';
    try {
      // 先让后端保存成功，再回填输入框；失败时不要显示一个并没有生效的路径。
      await api('/api/nas/settings', { method: 'POST', body: { cacheDir: target } });
      if (input) input.value = target;
      toast(`缓存目录已改为 ${target}`, `ok`);
      render();
    } catch (err) {
      toast(err.message || String(err), 'error');
    }
  }

  /**
   * 兼容两种宿主返回：官方文档是 {code,msg,data}，但某些版本的
   * @trimjs/web-app（包括当前 vendored 产物）会直接把路径数组 resolve 出来。
   */
  function normalizePickerResult(result) {
    if (!result) return { code: -1, msg: '', data: [] };
    if (Array.isArray(result)) return { code: 0, msg: '', data: result.map((v) => String(v || '')) };
    const raw = result.data;
    const data = Array.isArray(raw) ? raw.map((v) => String(v || ''))
      : (typeof raw === 'string' ? [raw] : []);
    const code = Number.isFinite(Number(result.code)) ? Number(result.code) : (data.length ? 0 : -1);
    return { code, msg: String(result.msg || ''), data };
  }

  async function pickDownloadDir(initial, options = {}) {
    const purpose = options.purpose || 'download';
    const title = options.title
      || (purpose === 'cache' ? '选择下载缓存目录'
        : purpose === 'strm' ? '选择 STRM 输出目录'
          : '选择下载到 NAS 的哪个目录');
    const sdk = await loadHostSdk();
    const okText = purpose === 'download' ? '下载到此处' : '使用此目录';
    if (!sdk) {
      toast('当前不是飞牛应用窗口，无法打开系统目录选择器；已切换到内置浏览');
      return pickDownloadDirLocal(initial, { title, remember: options.remember, okText });
    }

    try {
      console.info('[picker] open', { purpose, standalone: sdk.isStandaloneWeb });
      // 关键：必须显式传 directory: true，否则宿主按「选文件」处理，目录授权不会发生。
      // 不要传 sidebarGroup/multiple/expandFiles，旧宿主会直接抛错。
      const result = await sdk.pickUserFile({
        directory: true,
        title,
        okText: '选择此目录',
      });
      console.info('[picker] result', result);
      const pickedResult = normalizePickerResult(result);
      if (!result || pickedResult.code === -1) return null; // 用户取消
      const picked = pickedResult.data[0] || '';

      if (pickedResult.code === 0 && picked) {
        // 让后端复核系统授权关系，并把这个目录加入允许写入的范围。
        // 同步任务允许直接选数据盘根，系统授权接口可能拒绝——这时也用选中的路径，
        // 由同步在真正写入时按文件报错，不能因为一次授权失败就把目录丢掉。
        let dir = picked;
        if (options.grant !== false) {
          try {
            const granted = await api('/api/nas/grant', { method: 'POST', body: { path: picked } });
            dir = granted.dir || picked;
          } catch (err) {
            if (!options.lenient) {
              toast(`这个目录没有授权给应用：${err.message}`, 'error');
              return null;
            }
          }
        }
        if (options.remember !== false) rememberDownloadDir(dir);
        return dir;
      }

      // 飞牛系统选择器点取消时会返回非 0 的 code + "Operation failed"，按取消处理。
      if (pickedResult.code === -1 || /cancel|取消|operation failed|abort|closed/i.test(pickedResult.msg)) return null;
      if (pickedResult.code === 0) {
        // 系统选择器成功了但没给目录：不要偷偷降级，否则用户以为选的是系统目录。
        toast('系统目录选择器没有返回目录，请重试', 'error');
        return null;
      }
      toast(`系统目录选择器返回错误：${pickedResult.msg || '未知错误'}`, 'error');
      return null;
    } catch (err) {
      // 用户取消在选择器里表现为 reject('cancel')，不要当成故障弹错。
      if (/cancel|取消|operation failed|abort/i.test(String(err && err.message || err))) return null;
      // 宿主选择器失败（老版本系统、SDK 桥接异常）不能把下载堵死：明确提示后降级。
      console.warn('[picker] failed', err);
      toast(`系统目录选择器不可用：${err.message || err}；已切换到内置浏览`, 'error');
      return pickDownloadDirLocal(initial, { title, remember: options.remember, okText });
    }
  }

  /**
   * 内置目录浏览：可以逐级浏览、也能就地新建文件夹。
   * 返回绝对路径；用户取消时返回 null。
   */
  function pickDownloadDirLocal(initial, options = {}) {
    const title = options.title || '下载到 NAS 的哪个目录';
    const okText = options.okText || '下载到此处';
    const rememberLabel = options.remember === false ? '' : `
          <label class="small muted" style="margin-right:auto;display:flex;align-items:center;gap:6px">
            <input type="checkbox" id="dirRemember" checked /> 记住这个目录
          </label>`;
    return new Promise((resolve) => {
      let current = String(initial || savedDownloadDir() || '');
      const box = openModal(`
        <header><h2>${esc(title)}</h2><button class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
        <div class="body">
          <div class="dirbar">
            <button class="btn ghost" id="dirUp" disabled>↑ 上一级</button>
            <code id="dirPath" class="dirpath">…</code>
          </div>
          <div class="dirlist" id="dirList"><div class="loading">加载中…</div></div>
          <div class="row" style="margin-top:10px;gap:8px">
            <input id="dirNewName" placeholder="新建文件夹名称" style="max-width:220px" />
            <button class="btn ghost" id="dirNew">新建文件夹</button>
          </div>
        </div>
        <footer>
          ${rememberLabel}
          <button class="btn" data-close>取消</button>
          <button class="btn primary" id="dirOk">${esc(okText)}</button>
        </footer>`);

      // 点遮罩或按 Esc 关掉时，走 closeModal() 兑现成 null。
      modalResolve = resolve;

      const fail = (message) => {
        const list = $('#dirList', box);
        if (list) list.innerHTML = `<div class="empty">${esc(message)}</div>`;
      };

      const render = (data) => {
        current = data.path;
        $('#dirPath', box).textContent = current;
        const up = $('#dirUp', box);
        up.disabled = !data.parent;
        up.dataset.parent = data.parent || '';
        const list = $('#dirList', box);
        list.innerHTML = data.dirs.length
          ? data.dirs.map((d) => `
              <button class="dir-row" data-dir="${esc(d.path)}" title="${esc(d.path)}">
                <span class="icon-type folder">${icon('folder')}</span><span class="label">${esc(d.name)}</span>
              </button>`).join('')
          : '<div class="empty">这个目录下没有子文件夹，可以直接下载到这里或用上面的输入框新建。</div>';
      };

      const load = async (target, retryDefault = true) => {
        const list = $('#dirList', box);
        if (list) list.innerHTML = '<div class="loading">加载中…</div>';
        try {
          const data = await api(`/api/nas/dirs?path=${enc(target || '')}`);
          render(data);
        } catch (err) {
          if (retryDefault && target) {
            await load('', false);
            return;
          }
          fail(err.message || String(err));
        }
      };

      load(current);

      $('#dirList', box).addEventListener('click', (e) => {
        const row = e.target.closest('[data-dir]');
        if (row) load(row.dataset.dir);
      });
      $('#dirUp', box).addEventListener('click', (e) => {
        const parent = e.currentTarget.dataset.parent;
        if (parent) load(parent);
      });
      const createDir = async () => {
        const input = $('#dirNewName', box);
        const name = (input.value || '').trim();
        if (!name) return toast('请输入文件夹名称', 'error');
        try {
          const created = await api('/api/nas/dirs', { method: 'POST', body: { parent: current, name } });
          input.value = '';
          toast(`已创建 ${created.name}`, 'ok');
          await load(created.path);
        } catch (err) {
          handleError(err);
        }
      };
      $('#dirNew', box).addEventListener('click', createDir);
      $('#dirNewName', box).addEventListener('keydown', (e) => {
        if (e.key === 'Enter') createDir();
      });
      $('#dirOk', box).addEventListener('click', () => {
        if (!current) return toast('还没有选好目录', 'error');
        if (options.remember !== false && $('#dirRemember', box) && $('#dirRemember', box).checked) rememberDownloadDir(current);
        closeModal(current);
      });
    });
  }

  // 下载任务分组：queued / interrupted 归到「下载中」，取消的归到「下载失败」（都可重试）
  const DL_GROUPS = {
    all: { label: '全部任务', match: () => true },
    active: {
      label: '下载中',
      match: (t) =>
        t.status === 'running' || t.status === 'queued' || t.status === 'interrupted' || t.status === 'transferring',
    },
    done: { label: '下载完成', match: (t) => t.status === 'done' },
    failed: { label: '下载失败', match: (t) => t.status === 'error' || t.status === 'cancelled' },
  };

  function dlFilter() {
    return DL_GROUPS[state.dlFilter] ? state.dlFilter : 'all';
  }

  function renderDownloadTabs(tasks) {
    const buttons = Object.keys(DL_GROUPS).map((key) => {
      const group = DL_GROUPS[key];
      const count = tasks.filter(group.match).length;
      const active = dlFilter() === key;
      return `<button type="button" role="tab" class="${active ? 'active' : ''}" data-dl-tab="${key}" aria-selected="${active}">${group.label}<span class="count">${count}</span></button>`;
    });
    return `<div class="tabs dl-tabs" role="tablist">${buttons.join('')}</div>`;
  }

  /**
   * 秒传中的批次也当成「任务」显示：真实任务要等辅助账号秒传成功、
   * 拿到 pickCode 之后才存在，中间这一两秒如果界面上什么都没有，用户会以为按钮没生效。
   */
  function transferRows() {
    const snap = state.transfers || {};
    const list = Array.isArray(snap.batches) ? snap.batches : [];
    return list
      .filter(
        (b) =>
          (b.state === 'running' || b.state === 'queued') &&
          // 只留给「还没交出下载任务」的条目占位；一旦进入 downloading，真实任务行已经在列表里了。
          (b.items || []).some((i) => i.state === 'pending')
      )
      .map((b) => {
        const first = (b.items && b.items[0]) || {};
        const total = Number(b.total) || 0;
        return {
          id: `x${b.id}`,
          name: `${first.name || '转存中'}${total > 1 ? ` 等 ${total} 个文件` : ''}`,
          total: 0,
          received: 0,
          percent: 0,
          speed: 0,
          status: 'transferring',
          error: b.state === 'queued' ? '排队等待秒传' : b.reason || '',
          account: b.accountId,
          transferBatch: b.id,
        };
      });
  }

  /** 有启用的辅助账号才给「转存」按钮，否则点了也只会报错。 */
  function hasAuxAccount() {
    const list = (state.accounts && state.accounts.accounts) || [];
    return list.some((a) => a && a.enabled !== false);
  }

  /**
   * 手动转存是后台跑批次：盯一段时间，把结果显示出来。
   * 以前失败只写进批次里，界面上看不出来，用户只会觉得「点了没反应」。
   */
  async function watchTransfer(taskId) {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      let data = null;
      try {
        data = await api('/api/accounts');
      } catch (err) {
        continue;
      }
      state.accounts = data;
      if (data && data.transfer) state.transfers = data.transfer;
      const batches = (data && data.transfer && data.transfer.batches) || [];
      for (const batch of batches) {
        const item = (batch.items || []).find(
          (it) => it.migrateTaskId === taskId || (it.taskId && it.taskId === taskId)
        );
        if (!item) continue;
        if (item.state === 'failed') {
          toast(`转存失败：${item.name}（${item.error || '未知原因'}）`, 'err');
          return;
        }
        if (item.state === 'downloading' || item.state === 'done') {
          const how = item.mode === 'share' ? '分享转存' : '秒传';
          const parallel = dlEls.multiSource && dlEls.multiSource.value === '1';
          const tail = parallel ? '现在多账号并行下载' : '现在整条走辅助账号下载';
          toast(`转存成功：${item.name} 已用${how}建好副本，${tail}`, 'ok');
          loadDownloads();
          return;
        }
      }
    }
    toast('转存还在进行：稍后到「设置 → 多账号（辅助账号）」看批次状态', 'info');
  }

  function dlOpenPath(task) {
    const target = String((task && task.target) || '');
    if (target) {
      const idx = target.lastIndexOf('/');
      return idx > 0 ? target.slice(0, idx) : target;
    }
    return String((state.downloadStatus && state.downloadStatus.dir) || '');
  }

  async function openDownloadDir(dirPath) {
    const target = String(dirPath || '').trim();
    if (!target) return toast('没有可打开的目录', 'error');
    try {
      const sdk = await loadHostSdk();
      if (sdk) {
        if (typeof sdk.openFileManager === 'function') {
          await sdk.openFileManager(target);
          return;
        }
        if (typeof sdk.openFileManagerApp === 'function') {
          await sdk.openFileManagerApp(target);
          return;
        }
      }
    } catch {
      // 宿主不支持时退回复制路径
    }
    copyToClipboard(target);
  }

  function renderDownloads() {
    const el = $('#content');
    const tasks = [...(state.downloads || []), ...transferRows()];
    const st = state.downloadStatus || {};
    const sortKey = state.dlSort || 'default';
    const sorted = [...tasks];
    if (sortKey === 'name') sorted.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'));
    else if (sortKey === 'progress') sorted.sort((a, b) => (Number(b.percent) || 0) - (Number(a.percent) || 0));
    else if (sortKey === 'size') sorted.sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));

    const runningTasks = tasks.filter((t) => t.status === 'running');
    const running = runningTasks.length;
    const queued = tasks.filter((t) => t.status === 'queued' || t.status === 'interrupted').length;
    const doneCount = tasks.filter((t) => t.status === 'done').length;
    const finishedCount = tasks.filter((t) => ['done', 'cancelled', 'error'].includes(t.status)).length;
    const totalSpeed = runningTasks.reduce((sum, t) => sum + (Number(t.speed) || 0), 0);
    const liveText = running
      ? `下载中${totalSpeed ? ` · ${fmtSpeed(totalSpeed)}` : ''}`
      : queued ? `排队 ${queued}` : '空闲中';
    const dirText = st.dir || '-';
    const cacheText = st.cacheDir || '-';

    const head = `
      <section class="card dl-console">
        <div class="dl-console-main">
          <div class="dl-path-line">
            <span class="dl-path-label">保存目录</span>
            <code class="dl-path mono" title="${esc(dirText)}">${esc(dirText)}</code>
            <button type="button" class="dl-copy" data-dl-copy="${esc(dirText)}" title="复制保存目录" aria-label="复制保存目录">${icon('copy')}</button>
          </div>
          <div class="dl-path-line">
            <span class="dl-path-label">缓存目录</span>
            <code class="dl-path mono" title="${esc(cacheText)}">${esc(cacheText)}</code>
            <button type="button" class="dl-copy" data-dl-copy="${esc(cacheText)}" title="复制缓存目录" aria-label="复制缓存目录">${icon('copy')}</button>
            <button type="button" class="chip dl-conc-chip" data-dl-goto="download" title="去「系统设置 → 下载与转存」修改并发上限">并发上限 ${esc(st.concurrency || 3)}</button>
          </div>
        </div>
        <div class="dl-console-side">
          <span class="dl-live-badge${running ? ' on' : ''}">${running ? '<i class="dl-pulse"></i>' : ''}${esc(liveText)}</span>
          <div class="dl-console-actions">
            <button type="button" class="btn dl-btn-fill" data-dl-dir>${icon('folder')}选择保存目录</button>
            <button type="button" class="btn" data-dl-sweep title="把已完成但还留在缓存目录里的文件搬到下载目录">${icon('refresh')}整理缓存</button>
            <button type="button" class="btn ghost btn-text" data-dl-clear ${finishedCount ? '' : 'disabled'}>${icon('trash')}清空已完成</button>
          </div>
        </div>
      </section>`;

    const sortSelect = `<label class="dl-sort-wrap"><span class="small muted">排序</span>
      <select id="dlSort" aria-label="任务排序">
        <option value="default" ${sortKey === 'default' ? 'selected' : ''}>默认顺序</option>
        <option value="name" ${sortKey === 'name' ? 'selected' : ''}>按名称</option>
        <option value="progress" ${sortKey === 'progress' ? 'selected' : ''}>按进度</option>
        <option value="size" ${sortKey === 'size' ? 'selected' : ''}>按大小</option>
      </select>
    </label>`;
    const tabs = `<div class="dl-tabs-row">${renderDownloadTabs(sorted)}<div class="dl-tabs-right">${sortSelect}</div></div>`;

    if (!tasks.length) {
      el.innerHTML = `
        <div class="dl-page">
          ${head}
          ${tabs}
          <section class="card dl-empty-card">
            <div class="dl-empty">
              <div class="dl-empty-ic">${icon('download')}</div>
              <div class="dl-empty-title">暂无下载任务</div>
              <div class="dl-empty-sub">进入「我的文件」，点击文件行尾的下载图标即可添加至 NAS 下载队列</div>
              <button type="button" class="btn primary" data-go="files">去「我的文件」浏览${icon('arrowRight')}</button>
            </div>
          </section>
        </div>`;
      bindDlSort();
      return;
    }

    const key = dlFilter();
    const visible = sorted.filter(DL_GROUPS[key].match);
    if (!visible.length) {
      const hint = {
        all: '暂无下载任务',
        active: '当前没有正在下载或排队的任务',
        done: '还没有下载完成的任务',
        failed: '没有失败的任务',
      }[key];
      el.innerHTML = `
        <div class="dl-page">
          ${head}
          ${tabs}
          <section class="card dl-empty-card">
            <div class="dl-empty">
              <div class="dl-empty-ic">${icon('download')}</div>
              <div class="dl-empty-title">${esc(hint)}</div>
              <div class="dl-empty-sub">可以切换上方筛选查看其它状态的任务，或回到「我的文件」添加新的下载</div>
            </div>
          </section>
        </div>`;
      bindDlSort();
      return;
    }

    const cards = visible
      .map((t) => {
        const pct = t.status === 'done' ? 100 : Math.max(0, Math.min(100, Number(t.percent) || 0));
        const fileIcon = iconFor({ name: t.name || 'file', isDir: false });
        const actions = [];
        if (t.status === 'running' || t.status === 'queued') {
          actions.push(`<button type="button" class="row-icon-btn" data-dl-cancel="${esc(t.id)}" title="暂停 / 取消任务" aria-label="暂停 / 取消任务">${icon('pause')}</button>`);
        }
        if (t.status === 'interrupted' || t.status === 'error' || t.status === 'cancelled') {
          actions.push(`<button type="button" class="row-icon-btn" data-dl-retry="${esc(t.id)}" title="继续 / 重试" aria-label="继续 / 重试">${icon('refresh')}</button>`);
        }
        if (t.status === 'error' && t.pickCode) {
          actions.push(`<button type="button" class="row-icon-btn" data-dl-diag="${esc(t.pickCode)}" title="下载诊断" aria-label="下载诊断">${icon('info')}</button>`);
        }
        if (t.needLogin) {
          actions.push('<button type="button" class="btn small" data-dl-relogin="1">重新登录</button>');
        }
        if (
          t.status !== 'transferring' &&
          t.status !== 'done' &&
          t.fileId &&
          t.account === 'main' &&
          hasAuxAccount()
        ) {
          actions.push(
            `<button type="button" class="btn small ghost" data-dl-transfer="${esc(t.id)}" title="用辅助账号秒传一份再下载（已下载的部分接着下）">转存</button>`,
          );
        }
        if (t.status !== 'transferring') {
          actions.push(`<button type="button" class="row-icon-btn" data-dl-open="${esc(dlOpenPath(t))}" title="打开目录" aria-label="打开目录">${icon('folderOpen')}</button>`);
          actions.push(`<button type="button" class="row-icon-btn danger" data-dl-remove="${esc(t.id)}" title="删除任务" aria-label="删除任务">${icon('trash')}</button>`);
        }
        const accountTag =
          t.account && t.account !== 'main'
            ? `<span class="tag" title="由辅助账号下载：${esc(t.account)}">辅助 ${esc(String(t.account).replace(/^a/, ''))}</span>`
            : '';
        const sourceTag =
          t.multiSource && Array.isArray(t.sources) && t.sources.length > 1
            ? `<span class="tag" title="同时用 ${t.sources.length} 个账号下载：${esc(t.sources.map((s) => s.accountId).join(' / '))}">${t.sources.length} 个账号并行</span>`
            : '';
        let speedLine = '';
        if (t.status === 'running') {
          const remain = Math.max(0, (Number(t.total) || 0) - (Number(t.received) || 0));
          const eta = t.speed > 0 && remain > 0 ? fmtDuration(Math.round(remain / t.speed)) : '';
          speedLine = `<span class="dl-card-speed mono">${esc(fmtSpeed(t.speed))}${eta ? ` · 剩 ${esc(eta)}` : ''}</span>`;
        }
        const statusTone = ['done'].includes(t.status) ? ' done' : ['error', 'cancelled', 'interrupted'].includes(t.status) ? ' error' : '';
        return `
          <article class="dl-card${statusTone}" data-dlid="${esc(t.id)}">
            <div class="dl-card-left">
              <div class="icon-type ${fileIcon.cls} dl-file-icon">${fileIcon.glyph}</div>
              <div class="dl-card-main">
                <div class="dl-card-top">
                  <span class="dl-card-name" title="${esc(t.name)}">${esc(t.name)}</span>
                  <span class="dl-card-size small muted">${esc(fmtSize(t.total))}</span>
                  ${accountTag}${sourceTag}
                </div>
                <div class="dl-card-progress">
                  <div class="progress"><span style="width:${pct}%"></span></div>
                  <span class="dl-card-pct mono">${pct}%</span>
                </div>
                ${t.status === 'transferring' && t.transferBatch ? '<div class="small muted">正在用辅助账号秒传，建好记录后自动开始下载</div>' : ''}
                ${t.status === 'done' && t.target ? `<div class="dl-card-saved small muted" title="${esc(t.target)}">已保存到 ${esc(t.target)}</div>` : ''}
                ${t.error ? `<div class="dl-card-err small">${esc(t.error)}</div>` : ''}
              </div>
            </div>
            <div class="dl-card-right">
              <div class="dl-card-status">
                <span class="dl-status ${esc(t.status)}">${DL_STATUS_TEXT[t.status] || t.status}</span>
                ${speedLine}
              </div>
              <div class="dl-card-actions">${actions.join('')}</div>
            </div>
          </article>`;
      })
      .join('');

    el.innerHTML = `
      <div class="dl-page">
        ${head}
        ${tabs}
        <div class="dl-list">${cards}</div>
      </div>`;
    bindDlSort();
  }

  function bindDlSort() {
    const sel = $('#dlSort');
    if (!sel) return;
    sel.addEventListener('change', () => {
      state.dlSort = sel.value || 'default';
      renderDownloads();
    });
  }

  async function loadDownloads() {
    try {
      const data = await api('/api/nas/downloads');
      if (!data) return;
      state.downloads = data.tasks || [];
      state.downloadStatus = data.status || null;
      state.transfers = data.transfer || null;
      const running = (state.downloads || []).filter((t) => t.status === 'running' || t.status === 'queued').length;
      for (const id of ['dlBadge', 'dlBadgeTab']) {
        const badge = $(`#${id}`);
        if (badge) {
          badge.hidden = !running;
          badge.textContent = String(running);
        }
      }
      if (state.view === 'downloads') renderDownloads();
    } catch (err) {
      if (err.needLogin) showLogin();
    }
  }

  function startDownloadPolling() {
    if (state.dlTimer) return;
    state.dlTimer = setInterval(() => {
      if (state.view !== 'downloads') return stopDownloadPolling();
      loadDownloads();
    }, 1000);
  }

  function stopDownloadPolling() {
    if (!state.dlTimer) return;
    clearInterval(state.dlTimer);
    state.dlTimer = null;
  }

  const SETTINGS_TABS = [
    { id: 'general', label: '常规与账号' },
    { id: 'download', label: '下载与转存' },
    { id: 'accounts', label: '多账号加速' },
    { id: 'limits', label: '风控与索引' },
    { id: 'storage', label: '数据与存储' },
  ];

  function renderSettings() {
    const user = state.user || {};
    const space = state.space || {};
    const pct = space.total ? Math.min(100, Math.round((space.used / space.total) * 100)) : 0;
    const vipLevel = Number(user.vip) || 0;
    const vipChip = vipLevel > 0 ? `<span class="vip-badge">${vipLevel === 1 ? 'VIP' : `VIP ${vipLevel}`}</span>` : '';
    const tab = SETTINGS_TABS.some((t) => t.id === state.settingsTab) ? state.settingsTab : 'general';
    const tabsHtml = `<div class="org-subtabs settings-tabs" id="settingsTabs" role="tablist">
      ${SETTINGS_TABS.map((t) => `<button type="button" role="tab" class="org-subtab settings-tab${tab === t.id ? ' active' : ''}" aria-selected="${tab === t.id ? 'true' : 'false'}" data-settings-tab="${t.id}">${esc(t.label)}</button>`).join('')}
    </div>`;
    const panel = (id, html) => `<div class="settings-panel" data-settings-panel="${id}" ${tab === id ? '' : 'hidden'}>${html}</div>`;
    const changelogItems = (state.about && Array.isArray(state.about.changelog) ? state.about.changelog : []);
    $('#content').innerHTML = `
      <div class="settings-page" id="settingsPage">
        ${tabsHtml}

        ${panel('general', `
          <div class="settings-grid2">
            <section class="card settings-card">
              <div class="settings-card-head">
                <div class="settings-title">账号与登录</div>
                <button type="button" class="btn danger-outline" id="logoutBtn">退出登录</button>
              </div>
              <div class="settings-acc-row">
                <img class="settings-acc-avatar" src="${esc(user.face || avatarFallback(user.userName))}" alt="" />
                <div class="settings-acc-main">
                  <div class="settings-acc-name">${esc(user.userName || '未命名')} ${vipChip}</div>
                  <div class="settings-acc-uid mono">UID ${esc(user.userId || '-')}</div>
                </div>
              </div>
              <div class="hint">登录态仅保存在 NAS 本地，不会上传到任何第三方</div>
            </section>

            <section class="card settings-card">
              <div class="settings-card-head">
                <div class="settings-title">云端空间</div>
                <span class="chip ${pct >= 90 ? 'warn' : 'ok'}">${pct}% 已用</span>
              </div>
              <div class="settings-space-value">${esc(space.usedText || fmtSize(space.used))} <small>/ ${esc(space.totalText || fmtSize(space.total))}</small></div>
              <div class="progress"><span class="${pct >= 95 ? 'danger' : pct >= 80 ? 'warn' : ''}" style="width:${pct}%"></span></div>
              <div class="hint">剩余 ${esc(space.remainText || fmtSize(space.remain))}</div>
            </section>
          </div>

          <section class="card settings-card">
            <div class="settings-card-head">
              <div>
                <div class="settings-title">主题</div>
                <div class="settings-sub">选择「跟随系统」时，飞牛系统切换浅色 / 暗色后应用会自动跟随</div>
              </div>
            </div>
            <div class="theme-options" id="themeOptions" role="radiogroup" aria-label="主题">
              ${themeOptionsHtml()}
            </div>
          </section>

          <section class="card settings-card">
            <div class="settings-card-head">
              <div>
                <div class="settings-title">关于与更新记录</div>
                <div class="settings-sub">115 网盘助手 · 飞牛 fnOS 客户端</div>
              </div>
              <span class="chip mono">v${esc(state.version || '-')}</span>
            </div>
            <div class="small muted">
              版本 <b id="aboutVersion">${esc(state.version || '-')}</b>${state.about && state.about.repo ? ` · <a href="${esc(state.about.repo)}/releases" target="_blank" rel="noreferrer">更新记录</a>` : ''}
              · 非官方第三方客户端，接口来自 115 网页版；登录态只保存在 NAS 本地。
            </div>
            <details class="settings-disclosure">
              <summary class="small">更新说明（最近 ${changelogItems.length} 个版本）</summary>
              <div id="aboutChangelog" class="small muted" style="margin-top:8px">
                ${changelogItems.map((item) => `<div style="margin-bottom:8px">
                  <div><b>${esc(item.version)}</b>${item.date ? ` · ${esc(item.date)}` : ''}</div>
                  <ul style="margin:4px 0 0 18px;padding:0">
                    ${(item.items || []).map((line) => `<li>${esc(line)}</li>`).join('')}
                  </ul>
                </div>`).join('') || '<div class="muted">加载中…</div>'}
              </div>
            </details>
          </section>
        `)}

        ${panel('download', `
          <section class="card settings-card">
            <div class="settings-card-head"><div class="settings-title">下载目录</div></div>
            <div class="strm-field">
              <label for="dlDir">保存目录</label>
              <div class="settings-input-row">
                <input id="dlDir" class="mono" placeholder="例如 /vol1/115drive/downloads" style="flex:1;min-width:0" />
                <button type="button" class="btn" id="dlPick">${icon('folder')}选择目录...</button>
              </div>
              <div class="hint" id="dlDirHint">中断任务可在下载任务页断点续传；缓存目录在「数据与存储」页修改</div>
            </div>
          </section>

          <section class="card settings-card">
            <div class="settings-card-head"><div><div class="settings-title">连接与并发参数</div><div class="settings-sub">控制同时下载的任务数与单文件分段连接数</div></div></div>
            <div class="settings-grid2">
              <div class="strm-field"><label for="dlConcurrency">同时下载数</label><input id="dlConcurrency" type="number" min="1" max="6" step="1" /><div class="hint">1–6，默认 3；改完保存后立即生效</div></div>
              <div class="strm-field"><label for="dlSegments">单文件分段数</label><input id="dlSegments" type="number" min="1" max="4" step="1" /><div class="hint">建议 2；填 1 不分段</div></div>
              <div class="strm-field"><label for="dlBudget">连接预算（总连接数） <span class="strm-help" tabindex="0" title="同时下载 N 个任务时，每个任务分到 floor(预算 / N) 条连接。例如预算 6 + 3 个任务 = 每个任务 2 段；预算 4 + 3 个任务 = 每个任务 1 条（不分段）。">?</span></label><input id="dlBudget" type="number" min="1" max="8" step="1" /><div class="hint">多任务时按任务数均分，不足 2 条自动单连接</div></div>
              <div class="strm-field"><label for="dlSegMin">分段阈值</label><div class="strm-input-unit"><input id="dlSegMin" type="number" min="0" max="102400" step="1" /><span>MB</span></div><div class="hint">小于此大小不分段</div></div>
            </div>
          </section>

          <section class="card settings-card">
            <div class="settings-card-head"><div><div class="settings-title">进阶与定时</div><div class="settings-sub">并行下载与夜间时段限制</div></div></div>
            <div class="strm-field">
              <label for="dlMultiSource">并行下载 <span class="strm-help" tabindex="0" title="默认关闭：转存加速时整条连接走辅助账号，速度更干净。只有两个账号都没被限速时才建议打开并行——打开后主账号也会分走一半连接，主账号限速时反而更慢。">?</span></label>
              <select id="dlMultiSource">
                <option value="0">关闭（转存加速：整条走辅助账号，推荐）</option>
                <option value="1">开启（主账号 + 辅助账号同时下同一个文件）</option>
              </select>
              <div class="hint">主账号未限速时才建议开启</div>
            </div>
            <div class="strm-field" style="max-width:320px">
              <label for="dlNight">夜间开始时间</label>
              <input id="dlNight" type="time" />
              <div class="hint">留空表示不限制夜间时段</div>
            </div>
          </section>

          <div class="settings-actions settings-actions-bar">
            <span class="settings-status-line" id="dlUsage">加载中…</span>
            <div class="right"><button type="button" class="btn primary" id="dlSave">保存设置</button></div>
          </div>
        `)}

        ${panel('accounts', `
          <section class="card settings-card settings-acc-banner">
            <div class="settings-acc-banner-row">
              <div class="settings-acc-brief">
                <span class="chip ok" id="accDay">加载中…</span>
                <span class="chip" id="accCount">共 0 个</span>
                <span class="small muted">辅助账号 Cookie 仅保存在本地后端</span>
              </div>
              <button type="button" class="btn" id="accDiag">${icon('bolt')}检测秒传</button>
            </div>
            <div class="hint" id="accDiagOut" style="white-space:pre-wrap"></div>
          </section>

          <section class="card settings-card">
            <div class="settings-card-head"><div><div class="settings-title">转存加速策略</div><div class="settings-sub">主账号接近日限额或限速时，用辅助账号秒传 / 转存接续下载</div></div></div>
            <div class="settings-grid2">
              <div class="strm-field">
                <label for="accMode">策略</label>
                <select id="accMode">
                  <option value="always">始终转存加速</option>
                  <option value="auto">自动</option>
                  <option value="manual">手动</option>
                  <option value="wait">等待</option>
                  <option value="off">关闭</option>
                </select>
                <div class="hint">「始终」新任务直接走辅助账号；「自动」检测到限速后再转存</div>
              </div>
              <div class="strm-field"><label for="accLimit">每日用量参考</label><div class="strm-input-unit"><input id="accLimit" type="number" min="300" max="1024" step="10" /><span>GB</span></div><div class="hint">仅用于展示今日用量</div></div>
              <div class="strm-field"><label for="accSpeed">限速阈值</label><div class="strm-input-unit"><input id="accSpeed" type="number" min="1" max="100" step="1" /><span>MB/s</span></div><div class="hint">低于它约 2 分钟判定限速</div></div>
              <div class="strm-field"><label for="accCooldown">冷却时长</label><div class="strm-input-unit"><input id="accCooldown" type="number" min="1" max="48" step="1" /><span>小时</span></div><div class="hint">判定限速后新任务走辅助账号的时长</div></div>
            </div>
            <div class="settings-switch-grid">
              <div class="play-switch-row">
                <div class="play-switch-main"><div class="play-switch-title">下载完删除辅助账号副本</div><div class="hint">推荐开启，避免辅助账号占用空间</div></div>
                <label class="switch" title="下载完删除辅助账号副本"><input type="checkbox" id="accDelete" checked aria-label="下载完删除辅助账号副本" /><span class="switch-track"></span></label>
              </div>
              <div class="play-switch-row">
                <div class="play-switch-main"><div class="play-switch-title">秒传未命中时用分享转存兜底</div><div class="hint">推荐开启，未命中时改用分享转存</div></div>
                <label class="switch" title="秒传未命中时用分享转存兜底"><input type="checkbox" id="accShareFallback" checked aria-label="秒传未命中时用分享转存兜底" /><span class="switch-track"></span></label>
              </div>
            </div>
            <div class="settings-actions">
              <span class="settings-status-line" id="accUsage">加载中…</span>
              <div class="right"><button type="button" class="btn primary" id="accSave">保存策略</button></div>
            </div>
          </section>

          <section class="card settings-card">
            <div class="settings-card-head"><div><div class="settings-title">辅助账号</div><div class="settings-sub">粘贴辅助账号 Cookie 添加；Cookie 仅保存在本地后端，不会下发到浏览器</div></div></div>
            <div class="acc-list" id="accList"></div>
            <div class="settings-add-account">
              <div class="field">
                <label for="accCookie">Cookie</label>
                <textarea id="accCookie" rows="3" placeholder="UID=...; CID=...; SEID=...; KID=..." spellcheck="false"></textarea>
              </div>
              <div class="settings-add-row">
                <div class="field"><label for="accName">备注名（可选）</label><input id="accName" placeholder="例如：小号 A" /></div>
                <button type="button" class="btn" id="accAdd">${icon('plus')}添加账号</button>
              </div>
            </div>
          </section>
        `)}

        ${panel('limits', `
          <section class="card settings-card">
            <div class="settings-card-head">
              <div>
                <div class="settings-title">风控保护（API 限流） <span class="strm-help" tabindex="0" title="115 对同账号请求频率敏感，并发过高会出现「请求过于频繁」甚至临时封控；数值越小越安全，默认值已偏保守。">?</span></div>
                <div class="settings-sub">控制全局接口请求节奏，降低触发 115 风控的概率</div>
              </div>
              <span class="settings-stat-pill" id="limitsUsage">加载中…</span>
            </div>
            <div class="settings-grid3">
              <div class="strm-field"><label for="limConcurrency">接口并发</label><input id="limConcurrency" type="number" min="1" max="8" step="1" /></div>
              <div class="strm-field"><label for="limInterval">请求间隔</label><div class="strm-input-unit"><input id="limInterval" type="number" min="0" max="10000" step="50" /><span>ms</span></div></div>
              <div class="strm-field"><label for="limPerMinute">每分钟上限</label><input id="limPerMinute" type="number" min="6" max="3000" step="6" /></div>
            </div>
            <div class="settings-actions">
              <span></span>
              <div class="right"><button type="button" class="btn" id="limSave">保存风控设置</button></div>
            </div>
          </section>

          <section class="card settings-card">
            <div class="settings-card-head">
              <div class="settings-index-head-left">
                <div class="settings-title">本地索引 <span class="tag ok" id="indexState">加载中…</span></div>
                <div class="settings-sub" id="indexUsage">加载中…</div>
              </div>
              <div class="settings-path-mono mono" id="idxKeep" title="">—</div>
            </div>
            <div class="settings-grid3">
              <div class="strm-field"><label for="idxConcurrency">同时处理目录数</label><input id="idxConcurrency" type="number" min="1" max="8" step="1" /></div>
              <div class="strm-field"><label for="idxInterval">扫描间隔</label><div class="strm-input-unit"><input id="idxInterval" type="number" min="0" max="5000" step="50" /><span>ms</span></div></div>
              <div class="strm-field"><label for="idxPerMinute">每分钟上限</label><input id="idxPerMinute" type="number" min="6" max="300" step="6" /></div>
            </div>
            <div class="settings-inline-stats small muted" id="idxScanUsage">扫描限流加载中…</div>
            <div class="settings-grid2">
              <div class="strm-field">
                <label for="idxDepth">索引深度</label>
                <select id="idxDepth">
                  <option value="5">前 5 层</option>
                  <option value="10">前 10 层</option>
                  <option value="15">前 15 层</option>
                  <option value="20">前 20 层</option>
                  <option value="30">前 30 层</option>
                  <option value="50">前 50 层</option>
                  <option value="0">不限</option>
                </select>
              </div>
              <div class="strm-field">
                <label>定时更新</label>
                <div class="settings-switch-inline">
                  <label class="switch" title="定时更新"><input type="checkbox" id="idxAuto" aria-label="定时更新" /><span class="switch-track"></span></label>
                  <span class="small muted">开启后按下方频率自动增量更新</span>
                </div>
              </div>
              <div class="strm-field">
                <label for="idxMode">更新频率</label>
                <select id="idxMode">
                  <option value="interval">每隔 N 小时</option>
                  <option value="daily">每天固定时间</option>
                </select>
              </div>
              <div class="strm-field" id="idxTimeWrap" hidden>
                <label for="idxTime">执行时间</label>
                <input id="idxTime" type="time" step="60" />
              </div>
              <div class="strm-field" id="idxHoursWrap" hidden>
                <label for="idxHours">间隔（小时）</label>
                <div class="strm-input-unit"><input id="idxHours" type="number" min="1" max="168" step="1" /><span>小时</span></div>
              </div>
            </div>
            <div class="strm-field">
              <label for="idxWatch">自动核对（正在看的目录）</label>
              <select id="idxWatch" style="max-width:260px">
                <option value="0">关闭</option>
                <option value="15">每 15 秒（默认）</option>
                <option value="30">每 30 秒</option>
                <option value="60">每 60 秒</option>
              </select>
              <div class="hint">仅查当前目录，发现变化自动刷新</div>
            </div>
            <div class="settings-inline-stats small muted" id="idxSchedule">定时更新：读取中…</div>
            <div class="progress" id="indexBarWrap" hidden><span id="indexBar" style="width:0%"></span></div>
            <div class="settings-actions">
              <button type="button" class="btn danger-outline" id="indexClear">${icon('trash')}清空索引</button>
              <div class="right">
                <button type="button" class="btn" id="indexCancel" hidden>取消扫描</button>
                <button type="button" class="btn" id="idxScheduleSave">保存索引设置</button>
                <button type="button" class="btn primary" id="indexBuild">建立索引</button>
              </div>
            </div>
          </section>
        `)}

        ${panel('storage', `
          <section class="card settings-card">
            <div class="settings-card-head"><div><div class="settings-title">运行数据目录</div><div class="settings-sub">应用安装位置由飞牛应用中心决定；这里管理运行数据放在哪个存储空间</div></div></div>
            <div class="settings-grid2">
              <div class="strm-field">
                <label for="strgIndex">索引目录</label>
                <div class="settings-input-copy">
                  <input id="strgIndex" readonly class="mono" />
                  <button type="button" class="btn icon-only" id="strgIndexCopy" title="复制索引目录" aria-label="复制索引目录">${icon('copy')}</button>
                </div>
                <div class="hint">换盘后建议重建一次索引</div>
              </div>
              <div class="strm-field">
                <label for="strgCache">下载缓存目录</label>
                <div class="settings-input-row">
                  <input id="strgCache" readonly class="mono" style="flex:1;min-width:0" />
                  <button type="button" class="btn" id="strgCachePick">修改...</button>
                </div>
                <div class="hint">下载中的 .part 文件放这里，下完再移动到保存目录</div>
              </div>
            </div>
          </section>

          <section class="card settings-card">
            <div class="settings-card-head"><div><div class="settings-title">迁移到其他存储空间</div><div class="settings-sub">仅移动运行数据目录，不会删除网盘文件</div></div></div>
            <div class="settings-grid2">
              <div class="strm-field">
                <label for="strgVol">目标存储空间</label>
                <select id="strgVol"></select>
                <div class="hint" id="strgHint">读取中…</div>
              </div>
            </div>
            <div class="settings-actions">
              <span></span>
              <div class="right">
                <button type="button" class="btn" id="strgMoveCache">把缓存迁过去</button>
                <button type="button" class="btn primary" id="strgMoveIndex">把索引迁过去</button>
              </div>
            </div>
          </section>
        `)}
      </div>`;

    syncThemeOptions();
    const applySettingsTab = (nextTab, scroll) => {
      const valid = SETTINGS_TABS.some((t) => t.id === nextTab) ? nextTab : 'general';
      state.settingsTab = valid;
      $$('#settingsTabs [data-settings-tab]').forEach((btn) => {
        const active = btn.dataset.settingsTab === valid;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        if (active && scroll && btn.scrollIntoView) {
          try { btn.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch {}
        }
      });
      $$('#settingsPage [data-settings-panel]').forEach((el) => {
        el.hidden = el.dataset.settingsPanel !== valid;
      });
    };
    $('#settingsTabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-settings-tab]');
      if (!btn) return;
      applySettingsTab(btn.dataset.settingsTab, true);
    });

    const idxCopy = $('#strgIndexCopy');
    if (idxCopy) idxCopy.addEventListener('click', () => copyToClipboard(($('#strgIndex') || {}).value || ''));

    const renderVolumes = (data) => {
      const sel = $('#strgVol');
      const hint = $('#strgHint');
      if (!sel) return;
      const vols = Array.isArray(data.volumes) ? data.volumes : [];
      if (!vols.length) {
        sel.innerHTML = '<option value="">没有可用的存储空间</option>';
        if (hint) hint.textContent = '只能在 /volN 存储空间之间迁移；容器或未挂载存储时不可用。';
        return;
      }
      sel.innerHTML = vols
        .map((v) => {
          const free = Number(v.free) || 0;
          return `<option value="${esc(v.path)}">${esc(v.path)} · 剩余 ${esc(fmtSize(free))}</option>`;
        })
        .join('');
      if (hint) hint.textContent = '仅移动运行数据目录，不会删除网盘文件';
    };

    const loadStorage = async () => {
      try {
        const data = await api('/api/storage');
        const idx = $('#strgIndex');
        if (!idx) return;
        idx.value = data.indexDir || '';
        const cache = $('#strgCache');
        if (cache) cache.value = data.cacheDir || '';
        renderVolumes(data);
      } catch (err) {
        toast(err.message, 'err');
      }
    };

    const moveStorage = async (what) => {
      const sel = $('#strgVol');
      const target = sel && sel.value;
      if (!target) {
        toast('先选一个存储空间', 'err');
        return;
      }
      const ok = await confirmDialog(
        what === 'index' ? '迁移索引目录' : '迁移下载缓存目录',
        `把${what === 'index' ? '索引' : '缓存'}迁到 ${target}？迁移过程中下载任务不会中断，索引迁移完建议重建一次索引。`,
      );
      if (!ok) return;
      try {
        const data = await api('/api/storage/move', { method: 'POST', body: { what, path: target } });
        toast(`已迁移到 ${data.dir}`, 'ok');
        await loadStorage();
      } catch (err) {
        toast(err.message, 'err');
      }
    };

    const moveIdx = $('#strgMoveIndex');
    if (moveIdx) moveIdx.addEventListener('click', () => moveStorage('index'));
    const moveCache = $('#strgMoveCache');
    if (moveCache) moveCache.addEventListener('click', () => moveStorage('cache'));
    loadStorage();

    const loadLimits = async () => {
      try {
        const data = await api('/api/limits');
        const fields = {
          concurrency: $('#limConcurrency'),
          interval: $('#limInterval'),
          perMinute: $('#limPerMinute'),
          idxConcurrency: $('#idxConcurrency'),
          idxInterval: $('#idxInterval'),
          idxPerMinute: $('#idxPerMinute'),
          usage: $('#limitsUsage'),
          idxUsage: $('#idxScanUsage'),
        };
        if (!fields.concurrency) return; // 页面已被切走
        const l = data.limits || {};
        if (l.concurrency) fields.concurrency.value = l.concurrency;
        if (l.minIntervalMs !== undefined) fields.interval.value = l.minIntervalMs;
        if (l.maxPerMinute) fields.perMinute.value = l.maxPerMinute;
        if (fields.idxConcurrency) {
          if (l.indexConcurrency) fields.idxConcurrency.value = l.indexConcurrency;
          if (l.indexIntervalMs !== undefined) fields.idxInterval.value = l.indexIntervalMs;
          if (l.indexPerMinute) fields.idxPerMinute.value = l.indexPerMinute;
          const iu = data.indexUsage || {};
          const is = iu.stats || {};
          if (fields.idxUsage) {
            fields.idxUsage.textContent = `扫描请求 ${is.requests || 0} · 退避重试 ${is.retries || 0} · 触发冷却 ${is.throttled || 0} 次 · 排队 ${iu.pending || 0}`;
          }
        }
        const u = data.usage || {};
        const s = u.stats || {};
        fields.usage.textContent = `已发 ${s.requests || 0} · 命中 ${s.cacheHits || 0} · 重试 ${s.retries || 0} · 冷却 ${s.throttled || 0}`;
        fields.usage.title = `已发请求 ${s.requests || 0} · 缓存命中 ${s.cacheHits || 0} · 退避重试 ${s.retries || 0} · 触发冷却 ${s.throttled || 0} 次 · 排队 ${u.pending || 0} · 缓存条目 ${data.cacheSize || 0}`;
      } catch (err) {
        const usage = $('#limitsUsage');
        if (usage) usage.textContent = `读取失败：${err.message}`;
      }
    };
    loadLimits();

    const saveBtn = $('#limSave');
    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        const values = {
          concurrency: Number(($('#limConcurrency') || {}).value),
          minIntervalMs: Number(($('#limInterval') || {}).value),
          maxPerMinute: Number(($('#limPerMinute') || {}).value),
          indexConcurrency: Number(($('#idxConcurrency') || {}).value),
          indexIntervalMs: Number(($('#idxInterval') || {}).value),
          indexPerMinute: Number(($('#idxPerMinute') || {}).value),
        };
        const invalid = Object.entries(values).filter(([, v]) => !Number.isFinite(v) || v <= 0).map(([k]) => k);
        if (invalid.length) return toast('请填写有效的数值（不能为空）', 'error');
        if (values.indexIntervalMs < 200 || values.indexPerMinute < 6) {
          return toast('扫描间隔不能为负、每分钟上限不能小于 6', 'error');
        }
        try {
          await api('/api/limits', { method: 'POST', body: values });
          toast('已保存，立即生效');
          loadLimits();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
    // ------------------------------------------------------------ 多账号（辅助账号）
    const accEls = {
      mode: $('#accMode'),
      limit: $('#accLimit'),
      speed: $('#accSpeed'),
      cooldown: $('#accCooldown'),
      del: $('#accDelete'),
      fallback: $('#accShareFallback'),
      usage: $('#accUsage'),
      diagOut: $('#accDiagOut'),
      diag: $('#accDiag'),
      day: $('#accDay'),
      list: $('#accList'),
      save: $('#accSave'),
      cookie: $('#accCookie'),
      name: $('#accName'),
      add: $('#accAdd'),
    };
    const ACC_STATE_TEXT = {
      normal: '正常',
      cooling: '限速冷却中',
      throttled: '已限速',
      probing: '探测中',
      disabled: '已停用',
    };

    const renderAccounts = (data) => {
      if (!accEls.list) return;
      const list = Array.isArray(data.accounts) ? data.accounts : [];
      const countEl = $('#accCount');
      if (countEl) countEl.textContent = `共 ${list.length} 个`;
      const rows = list
        .map((a) => {
          const st = a.status || {};
          const usage = a.usage || {};
          return `
        <div class="acc-row">
          <div class="acc-main">
            <div class="acc-name">${esc(a.userName || a.name || a.id)}
              <span class="small muted mono">UID ${esc(a.uid || '-')}</span>
              ${a.vip ? '<span class="tag">VIP</span>' : ''}
              <span class="tag ${st.state === 'normal' ? '' : 'warn'}">${esc(ACC_STATE_TEXT[st.state] || st.state || '-')}</span>
            </div>
            <div class="small muted acc-meta">
              今日 ${fmtSize(usage.today || 0)}${usage.limit ? ` / ${fmtSize(usage.limit)}` : ' / 不限'}
              ${st.reason ? ` · ${esc(st.reason)}` : ''}
              ${a.lastError ? ` · ${esc(a.lastError)}` : ''}
            </div>
          </div>
          <button type="button" class="btn small" data-acc-test="${esc(a.id)}">测试</button>
          <button type="button" class="btn small danger-outline" data-acc-del="${esc(a.id)}">删除</button>
        </div>`;
        })
        .join('');
      accEls.list.innerHTML = rows || '<div class="settings-empty"><div class="settings-empty-ic">' + icon('user') + '</div><div class="small muted">还没有辅助账号，把一个小号的 Cookie 粘在下方即可添加</div></div>';
      const main = data.main || {};
      const mUsage = main.usage || {};
      const mState = (main.status && main.status.state) || 'normal';
      if (accEls.day) {
        accEls.day.textContent = `主账号今日 ${fmtSize(mUsage.today || 0)}${mUsage.limit ? ` / ${fmtSize(mUsage.limit)}` : ''} · ${ACC_STATE_TEXT[mState] || mState}`;
      }
    };

    const loadAccounts = async () => {
      if (!accEls.list) return;
      try {
        const data = await api('/api/accounts');
        const p = data.policy || {};
        if (accEls.mode && p.mode) accEls.mode.value = p.mode;
        if (accEls.limit && p.dailyLimitGB) accEls.limit.value = p.dailyLimitGB;
        if (accEls.speed && p.throttleMBps) accEls.speed.value = p.throttleMBps;
        if (accEls.cooldown && p.cooldownHours) accEls.cooldown.value = p.cooldownHours;
        if (accEls.del) accEls.del.checked = p.deleteAfterDownload === false ? false : true;
        if (accEls.fallback) accEls.fallback.checked = p.shareFallback === false ? false : true;
        renderAccounts(data);
        state.accounts = data;
        const batches = data.transfer && Array.isArray(data.transfer.batches) ? data.transfer.batches : [];
        const doing = batches.filter((b) => b.state === 'running' || b.state === 'queued');
        if (accEls.usage) {
          accEls.usage.textContent = doing.length
            ? `秒传批次：${doing
                .map((b) => `${b.state === 'running' ? '进行中' : '排队'} ${b.done || 0}/${b.total || 0}`)
                .join(' · ')} · 共 ${(data.accounts || []).length} 个辅助账号`
            : `当前没有转存任务 · 共 ${(data.accounts || []).length} 个辅助账号`;
        }
      } catch (err) {
        if (accEls.usage) accEls.usage.textContent = `读取失败：${err.message}`;
      }
    };
    loadAccounts();

    if (accEls.list) {
      accEls.list.addEventListener('click', async (ev) => {
        const btn = ev.target.closest('button');
        if (!btn) return;
        try {
          if (btn.dataset.accTest) {
            btn.disabled = true;
            await api(`/api/accounts/${encodeURIComponent(btn.dataset.accTest)}/test`, { method: 'POST', body: {} });
            toast('登录正常', 'ok');
            await loadAccounts();
          } else if (btn.dataset.accDel) {
            const ok = await confirmDialog('删除辅助账号', '删除后这个账号将不再用于转存，它的 Cookie 也会从 NAS 上移除。');
            if (!ok) return;
            await api(`/api/accounts/${encodeURIComponent(btn.dataset.accDel)}`, { method: 'DELETE' });
            toast('已删除');
            await loadAccounts();
          }
        } catch (err) {
          toast(err.message, 'err');
        } finally {
          btn.disabled = false;
        }
      });
    }

    if (accEls.save) {
      accEls.save.addEventListener('click', async () => {
        const body = {
          mode: accEls.mode ? accEls.mode.value : 'auto',
          dailyLimitGB: Number(accEls.limit ? accEls.limit.value : 600),
          throttleMBps: Number(accEls.speed ? accEls.speed.value : 10),
          cooldownHours: Number(accEls.cooldown ? accEls.cooldown.value : 6),
          deleteAfterDownload: accEls.del ? Boolean(accEls.del.checked) : true,
          shareFallback: accEls.fallback ? Boolean(accEls.fallback.checked) : true,
        };
        if (!Number.isFinite(body.dailyLimitGB) || body.dailyLimitGB < 300 || body.dailyLimitGB > 1024) {
          return toast('每日用量参考请填 300–1024 GB', 'err');
        }
        if (!Number.isFinite(body.throttleMBps) || body.throttleMBps < 1 || body.throttleMBps > 100) {
          return toast('限速阈值请填 1–100 MB/s', 'err');
        }
        try {
          await api('/api/accounts/policy', { method: 'POST', body });
          toast('策略已保存', 'ok');
          await loadAccounts();
        } catch (err) {
          toast(err.message, 'err');
        }
      });
    }

    if (accEls.add) {
      accEls.add.addEventListener('click', async () => {
        const cookie = accEls.cookie ? accEls.cookie.value.trim() : '';
        if (!cookie) return toast('请先粘贴辅助账号的 Cookie', 'err');
        accEls.add.disabled = true;
        try {
          await api('/api/accounts', { method: 'POST', body: { cookie, name: accEls.name ? accEls.name.value.trim() : '' } });
          toast('辅助账号已添加', 'ok');
          if (accEls.cookie) accEls.cookie.value = '';
          if (accEls.name) accEls.name.value = '';
          await loadAccounts();
        } catch (err) {
          toast(err.message, 'err');
        } finally {
          accEls.add.disabled = false;
        }
      });
    }

    if (accEls.diag) {
      accEls.diag.addEventListener('click', async () => {
        const task = (state.downloads || []).find((t) => t && t.fileId);
        if (!task) return toast('先有一个带 file_id 的下载任务，才能拿它做秒传自检', 'err');
        accEls.diag.disabled = true;
        if (accEls.diagOut) accEls.diagOut.textContent = '正在自检…';
        try {
          const r = await api('/api/accounts/diag-rapid', { method: 'POST', body: { taskId: task.id } });
          const lines = (r.steps || []).map((s) => {
            const d = s.detail || {};
            const extra = Object.keys(d)
              .filter((k) => k !== 'raw')
              .map((k) => `${k}=${JSON.stringify(d[k])}`)
              .join(' ');
            return `${s.ok ? icon('check') : icon('x')} ${s.step}${extra ? '：' + extra : ''}`;
          });
          if (r.error) lines.push(`结论：${r.error}`);
          else lines.push('结论：秒传可用');
          if (accEls.diagOut) accEls.diagOut.textContent = lines.join('\n');
        } catch (err) {
          if (accEls.diagOut) accEls.diagOut.textContent = `自检失败：${err.message}`;
        } finally {
          accEls.diag.disabled = false;
        }
      });
    }

    const logout = $('#logoutBtn');
    if (logout) {
      logout.addEventListener('click', async () => {
        if (!(await confirmDialog('退出登录', '退出后需要重新扫码或粘贴 Cookie。'))) return;
        await api('/api/logout', { method: 'POST', body: {} }).catch(() => {});
        location.reload();
      });
    }

    // ------------------------------------------------------------ NAS 下载
    // 缓存目录只在「数据位置」卡片里设置（那里有飞牛目录选择器和迁移按钮），
    // 这里不再重复一份，避免两处不同步、改了一处另一处又改回去。
    const dlEls = {
      dir: $('#dlDir'),
      night: $('#dlNight'),
    segments: $('#dlSegments'),
    budget: $('#dlBudget'),
    segMin: $('#dlSegMin'),
    concurrency: $('#dlConcurrency'),
    multiSource: $('#dlMultiSource'),
      usage: $('#dlUsage'),
      save: $('#dlSave'),
      pick: $('#dlPick'),
      hint: $('#dlDirHint'),
    };
    if (dlEls.save) {
      let hostPicker = false;
      const loadNas = async () => {
        try {
          const st = await api('/api/nas/settings');
          if (!dlEls.dir) return;
          hostPicker = Boolean(st.hostPicker);
          // 有系统选择器时目录只能“选”，避免手输的路径没经过授权、下载时被拒。
          if (hostPicker) {
            dlEls.dir.readOnly = true;
            dlEls.dir.placeholder = '点「选择目录…」在文件管理器里选';
            if (dlEls.pick) dlEls.pick.hidden = false;
            if (dlEls.hint) dlEls.hint.textContent = '用飞牛自带的目录选择器选择，选中后系统会自动授权给本应用。';
          }
          if (document.activeElement !== dlEls.dir) dlEls.dir.value = st.dir || '';
          if (dlEls.night && document.activeElement !== dlEls.night) dlEls.night.value = st.nightStart || '';
          if (dlEls.segments && document.activeElement !== dlEls.segments) dlEls.segments.value = st.segments || 2;
          if (dlEls.budget && document.activeElement !== dlEls.budget) dlEls.budget.value = st.connBudget || 4;
          if (dlEls.segMin && document.activeElement !== dlEls.segMin) dlEls.segMin.value = Math.round((st.segmentMinBytes || 0) / 1048576);
          // 同时下载数：唯一入口就在这张卡片里，值来自 limits.downloadConcurrency。
          if (dlEls.concurrency && document.activeElement !== dlEls.concurrency) dlEls.concurrency.value = st.concurrency || 3;
          // 开关是即时生效的：轮询回来时不要把手动刚切的值顶回去（否则看起来像「自动关闭」）。
          if (dlEls.multiSource && document.activeElement !== dlEls.multiSource && !state.multiSourceDirty) {
            dlEls.multiSource.value = st.multiSource === true ? '1' : '0';
          }
          if (dlEls.usage) {
            const perTask = Math.max(1, Math.floor((st.connBudget || 4) / Math.max(1, st.running || 1)));
            dlEls.usage.textContent = `当前每任务 ${st.running ? perTask : st.segments || 2} 段 · 运行中 ${st.running || 0} · 排队 ${st.queued || 0}`;
          }
        } catch (err) {
          if (dlEls.usage) dlEls.usage.textContent = `读取失败：${err.message}`;
        }
      };
      loadNas();
      if (dlEls.pick) {
        dlEls.pick.addEventListener('click', async () => {
          const dir = await pickDownloadDir(dlEls.dir.value.trim());
          if (dir === null) return;
          dlEls.dir.value = dir;
          try {
            await api('/api/nas/settings', { method: 'POST', body: { dir } });
            toast('保存目录已更新');
            loadNas();
          } catch (err) {
            handleError(err);
          }
        });
      }
      // 同时下载数随底部「保存设置」一起提交（/api/limits downloadConcurrency），不再单独即时保存。
      // 并行下载开关：切了就立刻生效并写盘，不依赖下面「保存」按钮。
      // 以前只在保存时提交，轮询刷回服务端旧值，看起来就是「切了没反应、自己关掉」。
      if (dlEls.multiSource) {
        dlEls.multiSource.addEventListener('change', async () => {
          const multiSource = dlEls.multiSource.value === '1';
          state.multiSourceDirty = true;
          try {
            const st = await api('/api/nas/settings', { method: 'POST', body: { multiSource } });
            toast(multiSource ? '已开启并行下载：主账号和辅助账号各下一部分' : '已关闭并行下载：整条走辅助账号（推荐）', 'ok');
            state.multiSourceDirty = false;
            dlEls.multiSource.value = st.multiSource === true ? '1' : '0';
            loadNas();
          } catch (err) {
            // 1.5.1：服务端没存成功时直接说清楚，并把开关恢复到实际生效的值（不再静默回滚）。
            state.multiSourceDirty = false;
            // 显式退回切换前的值：loadNas 会跳过有焦点的下拉框，不能只靠它。
            dlEls.multiSource.value = multiSource ? '0' : '1';
            toast(`并行下载没有保存成功：${err.message}（开关已恢复）`, 'error');
            loadNas();
          }
        });
      }
      dlEls.save.addEventListener('click', async () => {
        const nightStart = String(dlEls.night.value || '').trim();
        if (nightStart && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(nightStart)) {
          return toast('夜间开始时间请用 HH:MM 格式，例如 02:00', 'error');
        }
        try {
          const concurrency = Number(dlEls.concurrency ? dlEls.concurrency.value : 3);
          if (!Number.isFinite(concurrency) || concurrency < 1 || concurrency > 6) return toast('同时下载数请填 1–6', 'error');
          const segments = Number(dlEls.segments ? dlEls.segments.value : 2);
          if (!Number.isFinite(segments) || segments < 1 || segments > 4) return toast('分段数请填 1–4', 'error');
          const segmentMinMB = Number(dlEls.segMin ? dlEls.segMin.value : 256);
          if (!Number.isFinite(segmentMinMB) || segmentMinMB < 0) return toast('分段阈值不能为负', 'error');
          const connBudget = Number(dlEls.budget ? dlEls.budget.value : 4);
          if (!Number.isFinite(connBudget) || connBudget < 1 || connBudget > 8) return toast('连接预算请填 1–8', 'error');
          const multiSource = dlEls.multiSource ? dlEls.multiSource.value !== '0' : false;
          const body = { nightStart, segments, segmentMinMB, connBudget, multiSource };
          // 系统选择器模式下目录已经授权并保存过，不再把手输值提交上去。
          if (!hostPicker) body.dir = dlEls.dir.value.trim();
          const st = await api('/api/nas/settings', { method: 'POST', body });
          await api('/api/limits', { method: 'POST', body: { downloadConcurrency: Math.round(concurrency) } }).catch(() => {});
          toast('已保存');
          if (dlEls.usage) {
            const perTask = Math.max(1, Math.floor((st.connBudget || 4) / Math.max(1, st.running || 1)));
            dlEls.usage.textContent = `当前每任务 ${st.running ? perTask : st.segments || 2} 段 · 运行中 ${st.running || 0} · 排队 ${st.queued || 0}`;
          }
          loadNas();
        } catch (err) {
          handleError(err);
        }
      });
    }

    // ------------------------------------------------------------ 本地索引
    const indexEls = {
      state: $('#indexState'),
      usage: $('#indexUsage'),
      keep: $('#idxKeep'),
      barWrap: $('#indexBarWrap'),
      bar: $('#indexBar'),
      build: $('#indexBuild'),
      cancel: $('#indexCancel'),
      clear: $('#indexClear'),
      schedule: $('#idxSchedule'),
      depth: $('#idxDepth'),
      auto: $('#idxAuto'),
      mode: $('#idxMode'),
      hours: $('#idxHours'),
      time: $('#idxTime'),
      watch: $('#idxWatch'),
      hoursWrap: $('#idxHoursWrap'),
      timeWrap: $('#idxTimeWrap'),
      saveSchedule: $('#idxScheduleSave'),
    };
    if (!indexEls.build) return;

    // 定时更新的编辑态：只在用户没在编辑时用服务端数据回填，避免轮询打断输入。
    const editingSchedule = () =>
      [indexEls.depth, indexEls.auto, indexEls.mode, indexEls.hours, indexEls.time, indexEls.watch].includes(document.activeElement);

    const syncModeFields = () => {
      const daily = indexEls.mode.value === 'daily';
      if (indexEls.hoursWrap) indexEls.hoursWrap.hidden = daily;
      if (indexEls.timeWrap) indexEls.timeWrap.hidden = !daily;
    };
    indexEls.mode.addEventListener('change', syncModeFields);

    const paintSchedule = (schedule) => {
      if (!schedule || !indexEls.schedule) return;
      if (!editingSchedule()) {
        if (indexEls.depth) indexEls.depth.value = String(schedule.maxDepth ?? 20);
        if (indexEls.auto) indexEls.auto.checked = Boolean(schedule.enabled);
        if (indexEls.mode) indexEls.mode.value = schedule.mode === 'daily' ? 'daily' : 'interval';
        if (indexEls.hours) indexEls.hours.value = String(schedule.hours ?? 24);
        if (indexEls.time) indexEls.time.value = schedule.time || '03:00';
        syncModeFields();
      }
      if (!schedule.enabled) {
        indexEls.schedule.textContent = '定时更新：未开启（可在这里开启，服务重启后仍然生效）';
        return;
      }
      const next = schedule.nextScanAt ? new Date(schedule.nextScanAt).toLocaleString() : '待计算';
      const depth = schedule.maxDepth ? `前 ${schedule.maxDepth} 层` : '不限深度';
      indexEls.schedule.textContent = `定时更新：${schedule.description || ''} · ${depth} · 下次 ${next}`;
    };

    if (indexEls.saveSchedule) {
      indexEls.saveSchedule.addEventListener('click', async () => {
        const payload = {
          enabled: Boolean(indexEls.auto.checked),
          mode: indexEls.mode.value === 'daily' ? 'daily' : 'interval',
          maxDepth: Number(indexEls.depth.value),
        };
        if (payload.mode === 'daily') payload.time = indexEls.time.value || '03:00';
        else payload.hours = Number(indexEls.hours.value);
        if (indexEls.watch) payload.watchSeconds = Number(indexEls.watch.value);
        if (payload.mode === 'interval' && (!Number.isFinite(payload.hours) || payload.hours < 1 || payload.hours > 168)) {
          return toast('间隔请填 1..168 小时', 'error');
        }
        if (payload.mode === 'daily' && !/^\d{1,2}:\d{2}$/.test(payload.time)) {
          return toast('请填写有效时间（HH:MM）', 'error');
        }
        try {
          indexEls.saveSchedule.disabled = true;
          const data = await api('/api/index/settings', { method: 'POST', body: payload });
          paintSchedule(data.schedule);
          paintIndex(data);
          toast('索引设置已保存，立即生效');
        } catch (err) {
          handleError(err);
        } finally {
          indexEls.saveSchedule.disabled = false;
        }
      });
    }

    let indexTimer = null;
    const paintIndex = (data) => {
      if (!indexEls.usage || !indexEls.usage.isConnected) return;
      state.index = data || {};
      paintSchedule(data.schedule);
      // 自动核对间隔（0 = 关闭）：全局只影响「正在看的目录」这一条轮询。
      state.indexWatch = Number(data.watchSeconds) || 0;
      if (state.indexWatch > 0) state.watchNextAt = Date.now() + state.indexWatch * 1000;
      if (indexEls.watch && document.activeElement !== indexEls.watch) {
        const allowed = ['0', '15', '30', '60'];
        const value = String(state.indexWatch);
        indexEls.watch.value = allowed.includes(value) ? value : '15';
      }
      const scanning = data.state === 'scanning';
      const p = data.progress || {};
      if (indexEls.state) indexEls.state.className = scanning ? 'tag warn' : data.ready ? 'tag ok' : 'tag plain';
      if (scanning) {
        const done = Number(p.dirs) || 0;
        const pending = Number(p.queue) || 0;
        const pct = done + pending > 0 ? Math.round((done / (done + pending)) * 100) : 0;
        indexEls.state.textContent = `扫描中 ${pct}%`;
        const speed = Number(p.speed) || 0;
        const eta = Number(p.etaSec) || 0;
        indexEls.usage.textContent =
          `已扫目录 ${done} · 排队 ${pending} · 文件 ${Number(p.files) || 0}` +
          `${speed ? ` · ${speed} 目录/秒` : ''}` +
          `${eta ? ` · 约剩 ${fmtDuration(eta)}` : ''}` +
          `${p.current ? ` · 当前 ${p.current}` : ''}`;
        indexEls.barWrap.hidden = false;
        indexEls.bar.style.width = `${pct}%`;
      } else if (data.ready) {
        const when = data.scannedAt ? new Date(data.scannedAt).toLocaleString() : '未知';
        indexEls.state.textContent = '已就绪';
        indexEls.usage.textContent = `${data.total} 项 · ${data.dirs} 目录 / ${data.files} 文件${data.error ? ` · 有错误：${data.error}` : ''}${data.scannedAt ? ` · 建立于 ${when}` : ''}`;
        // 索引文件在数据目录里，升级应用、退出/重新登录都会沿用；只有「重建索引」才会覆盖。
        const keep = data.loadedFrom && data.file && data.loadedFrom !== data.file
          ? ` · 本次沿用 ${String(data.loadedFrom).split(/[\\/]/).pop()}`
          : '';
        if (indexEls.keep) {
          indexEls.keep.textContent = data.file || '—';
          indexEls.keep.title = `索引文件：${data.file || '-'}（升级应用、重新登录都会保留，只有「重建索引」才会覆盖）${keep}`;
        }
        indexEls.barWrap.hidden = true;
      } else {
        indexEls.state.textContent = '未建立';
        indexEls.usage.textContent = data.staleReason
          ? `${data.staleReason}：点「建立索引」重建一次即可（旧数据里文件夹和文件混在一起，不能继续用）。`
          : data.error
            ? `上次建立失败：${data.error}（可重新尝试）`
            : '还没有本地索引，浏览和搜索仍然走 115 接口（较慢，也更容易触发风控）。';
        if (indexEls.keep) {
          if (data.file) {
            indexEls.keep.textContent = data.file;
            indexEls.keep.title = `索引文件会存在 ${data.file}，升级应用、退出或重新登录都不会删；只有「重建索引」才会覆盖它。`;
          } else {
            indexEls.keep.textContent = '—';
            indexEls.keep.title = '';
          }
        }
        indexEls.barWrap.hidden = true;
      }
      indexEls.build.textContent = data.ready ? '重建索引' : '建立索引';
      indexEls.cancel.hidden = !scanning;
      indexEls.build.disabled = scanning;
      if (scanning && !indexTimer) {
        indexTimer = setInterval(() => loadIndexStatus(), 1000);
      } else if (!scanning && indexTimer) {
        clearInterval(indexTimer);
        indexTimer = null;
      }
    };

    async function loadIndexStatus() {
      if (state.view !== 'settings') {
        if (indexTimer) {
          clearInterval(indexTimer);
          indexTimer = null;
        }
        return;
      }
      try {
        paintIndex(await api('/api/index'));
      } catch (err) {
        if (indexEls.usage) indexEls.usage.textContent = `读取失败：${err.message}`;
      }
    }

    indexEls.build.addEventListener('click', async () => {
      try {
        indexEls.build.disabled = true;
        await api('/api/index/scan', { method: 'POST', body: { cid: state.cid || '0' } });
        toast('已开始建立索引，可继续使用其它功能');
        loadIndexStatus();
      } catch (err) {
        handleError(err);
        indexEls.build.disabled = false;
      }
    });
    indexEls.cancel.addEventListener('click', async () => {
      try {
        await api('/api/index/cancel', { method: 'POST', body: {} });
        toast('已取消，已扫描的部分会保留');
        loadIndexStatus();
      } catch (err) {
        handleError(err);
      }
    });
    indexEls.clear.addEventListener('click', async () => {
      if (!(await confirmDialog('清空本地索引', '删除后浏览和搜索会重新走 115 接口。'))) return;
      try {
        await api('/api/index', { method: 'DELETE' });
        toast('索引已清空');
        loadIndexStatus();
      } catch (err) {
        handleError(err);
      }
    });
    loadIndexStatus();
  }

  // ------------------------------------------------------- STRM 媒体库视图

  const STRM_MODE_TEXT = { proxy: '代理（NAS 中转）', redirect: '302 跳转（直连 CDN）' };

  async function loadStrm() {
    try {
      const tasks = [api('/api/strm')];
      if (state.view === 'play302') tasks.push(api('/api/media-proxy/settings').catch(() => null));
      const [strm, mediaProxy] = await Promise.all(tasks);
      state.strm = strm;
      if (state.view === 'play302' && mediaProxy) state.mediaProxy = mediaProxy;
    } catch (err) {
      if (state.view === 'playback' || state.view === 'play302') {
        $('#content').innerHTML = `<div class="card"><div class="empty">${esc(err.message)}</div></div>`;
      }
      return;
    }
    if (state.view === 'playback') {
      if (state.strmDirty) updatePlaybackRuntime();
      else renderPlayback();
    } else if (state.view === 'play302') {
      if (state.playDirty) refreshPlayRunPanel();
      else renderPlay302();
    }
    syncStrmTimer();
  }

  function syncStrmTimer() {
    const running = Boolean(state.strm && state.strm.state === 'running');
    if (running && !state.strmTimer) {
      state.strmTimer = setInterval(() => {
        if (state.view !== 'playback' && state.view !== 'play302') {
          clearInterval(state.strmTimer);
          state.strmTimer = null;
          return;
        }
        loadStrm();
      }, 1500);
    } else if (!running && state.strmTimer) {
      clearInterval(state.strmTimer);
      state.strmTimer = null;
    }
  }

  function strmDraftFromSettings(s) {
    const src = s || {};
    const cids = Array.isArray(src.cids) ? src.cids.map(String) : [];
    const cidItems = Array.isArray(src.cidItems) && src.cidItems.length
      ? src.cidItems.map((it) => ({ id: String(it.id), name: String(it.name || it.id), path: String(it.path || it.name || it.id) }))
      : cids.map((id) => ({ id, name: id, path: id }));
    return {
      dir: String(src.dir || ''),
      cids,
      cidItems,
      enabled: src.enabled !== false,
      intervalMinutes: Number(src.intervalMinutes) || 30,
      fullIntervalHours: Number(src.fullIntervalHours) || 24,
      concurrency: Number(src.concurrency) || 3,
      minSizeMB: Number(src.minSizeMB) || 0,
      extensions: Array.isArray(src.extensions) ? src.extensions.join(',') : '',
      excludes: Array.isArray(src.excludes) ? src.excludes.join(',') : '',
    };
  }

  function strmDraftFromDom() {
    const d = state.strmDraft || strmDraftFromSettings((state.strm && state.strm.settings) || {});
    const val = (sel) => ($(sel) || {}).value;
    const num = (sel) => Number(val(sel));
    return {
      ...d,
      dir: String(val('#strmDir') || '').trim(),
      enabled: ($('#strmAuto') || {}).checked !== false,
      intervalMinutes: num('#strmInterval'),
      fullIntervalHours: num('#strmFullEvery'),
      concurrency: num('#strmConc'),
      minSizeMB: num('#strmMinMB'),
      extensions: String(val('#strmExts') || '').trim(),
      excludes: String(val('#strmExcludes') || '').trim(),
    };
  }

  function strmFiltersSummary(d) {
    const excludes = String((d && d.excludes) || '').split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean).length;
    const minSize = Number(d && d.minSizeMB) || 0;
    const conc = Number(d && d.concurrency) || 3;
    return `并发 ${conc} · ${minSize > 0 ? `≥${minSize}MB` : '不限体积'} · ${excludes} 个排除词`;
  }

  function strmPreviewLineHtml(st) {
    const dry = st && st.lastDryRun;
    if (!dry) return '<span class="muted small">还没有预览结果；点「预览变更」查看本次会新建 / 更新 / 删除哪些文件</span>';
    const stats = dry.stats || {};
    const n = (v) => Number(v) || 0;
    const tag = (label, value, tone) => `<span class="strm-diff${value > 0 ? ' ' + tone : ''}">${label} ${value}</span>`;
    return `<span class="muted small">上次预览 ${esc(fmtDateTime(dry.at))}</span>
      ${tag('新建', n(stats.create), 'ok')}
      ${tag('更新', n(stats.update), 'info')}
      ${tag('删除', n(stats.remove), 'danger')}
      <span class="strm-diff">未变 ${n(stats.unchanged)}</span>`;
  }

  function strmRunPanelHtml(st) {
    const running = st.state === 'running';
    const p = st.progress || {};
    const totalFiles = Number(p.totalFiles) || Number(st.total) || 0;
    const done = Number(p.done) || 0;
    const pct = totalFiles ? Math.min(100, Math.round((done / totalFiles) * 100)) : 0;
    const lastRun = st.lastRunAt ? fmtDateTime(st.lastRunAt) : '还没有生成过';
    const modeBadge = st.lastMode === 'full'
      ? '<span class="strm-mini full">全量</span>'
      : st.lastMode === 'incremental' ? '<span class="strm-mini inc">增量</span>' : '';
    const scheduleOn = st.schedule && st.schedule.enabled;
    return `
      <div class="strm-run-top">
        <div class="strm-run-head">
          <div class="strm-title-row">
            <h3>STRM 媒体库</h3>
            <span class="strm-help" tabindex="0" title="把本地索引里的视频写成一行播放地址的 .strm 文件（/p/文件id?sig=…），Emby / Jellyfin / Infuse 扫描目录即可播放；115 直链在播放时现场换，不写进文件也不会过期。">?</span>
          </div>
          <div class="strm-run-sub">将索引视频生成 .strm 文件供 Emby / Jellyfin / Infuse 扫描，播放时实时换取直链</div>
        </div>
        <div class="strm-run-actions">
          <button type="button" class="btn primary" id="strmScan" ${running ? 'disabled' : ''} title="仅比对本地索引，不请求 115">${icon('bolt')}增量生成</button>
          <button type="button" class="btn" id="strmPreview">${icon('eye')}预览变更</button>
          <div class="strm-more">
            <button type="button" class="btn icon-only" id="strmMoreBtn" title="更多操作" aria-label="更多操作" aria-haspopup="true" aria-expanded="false">${icon('more')}</button>
            <div class="strm-more-menu" id="strmMoreMenu" hidden>
              <button type="button" id="strmRebuild" ${running ? 'disabled' : ''}>
                <b>全量重建</b>
                <span>清空清单并按本地索引重新生成，清理云端已删除文件；生成中不可用</span>
              </button>
            </div>
          </div>
          ${running ? `<button type="button" class="btn danger" id="strmCancel">${icon('x')}取消任务</button>` : ''}
        </div>
      </div>

      <div class="strm-kpis">
        <div class="strm-kpi">
          <div class="strm-kpi-k">已生成</div>
          <div class="strm-kpi-v">${fmtCount(st.total || 0)}<span>个</span></div>
        </div>
        <div class="strm-kpi">
          <div class="strm-kpi-k">上次运行</div>
          <div class="strm-kpi-v sm">${esc(lastRun)} ${modeBadge}</div>
        </div>
        <div class="strm-kpi">
          <div class="strm-kpi-k">下次增量</div>
          <div class="strm-kpi-v sm">${scheduleOn ? esc(fmtDateTime(st.schedule.nextIncrementalAt || 0)) : '已关闭自动同步'}</div>
        </div>
        <div class="strm-kpi">
          <div class="strm-kpi-k">下次全量</div>
          <div class="strm-kpi-v sm">${scheduleOn ? esc(fmtDateTime(st.schedule.nextFullAt || 0)) : '—'}</div>
        </div>
      </div>

      <div class="strm-progress-row">
        <div class="progress strm-progress" id="strmBarWrap"><span id="strmBar" style="width:${pct}%"></span></div>
        <span class="strm-progress-text mono" id="strmProgressText">${pct}% · ${done}/${totalFiles}</span>
      </div>
      <div class="strm-last" id="strmLast">${strmPreviewLineHtml(st)}</div>
      ${st.error ? `<div class="strm-error small">${esc(st.error)}</div>` : ''}
      ${running && p.current ? `<div class="small muted">当前：${esc(p.current)}</div>` : ''}`;
  }

  function renderPlayback() {
    const st = state.strm || {};
    const s = st.settings || {};
    if (!state.strmDirty || !state.strmDraft) state.strmDraft = strmDraftFromSettings(s);
    const d = state.strmDraft;
    const playBase = String(st.playUrl || '').replace(/\/p$/, '');
    const playPreview = playBase ? `${playBase}/p/<文件id>?sig=...` : '未设置（前往「302 播放」填写本机 IP）';
    const scopeItems = Array.isArray(d.cidItems) ? d.cidItems : [];
    const secretConfigured = Boolean(s.hasSecret);

    $('#content').innerHTML = `
      <div class="strm-page">
        <section class="card strm-run" id="strmRunPanel">${strmRunPanelHtml(st)}</section>

        ${s.migrationRequired ? '<div class="banner warn">安装端口/播放地址和旧版本不一致，旧 STRM 里的端口已失效；应用正在自动重建一次。如果一直失败，请点右上角更多里的「全量重建」。</div>' : ''}

        <div class="strm-config">
          <div class="card strm-card">
            <div class="strm-card-head">
              <div>
                <h3>目录与播放联动</h3>
                <div class="strm-card-sub">设置 STRM 输出位置、同步范围与播放地址</div>
              </div>
            </div>

            <div class="strm-field">
              <label for="strmDir">输出目录</label>
              <div class="strm-input-row">
                <input id="strmDir" class="mono" value="${esc(d.dir)}" placeholder="例如 /vol2/1000/media/strm" autocomplete="off" />
                <button type="button" class="btn" id="strmPick">${icon('folder')}选择文件夹</button>
              </div>
              <div class="hint">需位于数据共享盘或已授权目录，留空则不生成</div>
            </div>

            <div class="strm-field">
              <label>同步目录</label>
              <div class="strm-scope-row">
                <div class="strm-scope-chips" id="strmScopeChips">
                  ${scopeItems.length
                    ? scopeItems.map((item) => `<span class="chip strm-scope-chip" title="路径：${esc(item.path || item.name)}">${icon('folder')}<span class="strm-scope-path">${esc(item.path || item.name)}</span><button type="button" class="chip-x" data-scope-remove="${esc(item.id)}" title="移除" aria-label="移除">×</button></span>`).join('')
                    : '<span class="strm-scope-empty">当前范围：整个网盘</span>'}
                </div>
                <div class="strm-scope-btns">
                  <button type="button" class="btn" id="strmScopePick">${icon('folderPlus')}选择目录</button>
                  ${scopeItems.length ? '<button type="button" class="btn ghost btn-text" id="strmScopeClear">清空</button>' : ''}
                </div>
              </div>
              <div class="hint">仅同步所选目录及其子目录，留空同步整个网盘；修改后点「增量生成」生效</div>
            </div>

            <div class="strm-linkbar">
              <div class="strm-linkbar-ic">${icon('play')}</div>
              <div class="strm-linkbar-main">
                <div class="strm-linkbar-url mono" title="${esc(playPreview)}">播放地址：${esc(playPreview)}</div>
                <div class="strm-linkbar-sub">IP、直链模式与代理回退请在「302 播放」页统一配置</div>
              </div>
              <a class="strm-linkbar-go" href="?view=play302" data-go="play302">前往 302 播放配置 ${icon('arrowRight')}</a>
            </div>
          </div>

          <div class="card strm-card">
            <div class="strm-card-head">
              <div>
                <h3>定时自动同步</h3>
                <div class="strm-card-sub">增量仅扫本地索引，全量自动清理云端已删文件</div>
              </div>
              <label class="switch" title="开启 / 关闭自动同步">
                <input type="checkbox" id="strmAuto" ${d.enabled ? 'checked' : ''} aria-label="定时自动同步" />
                <span class="switch-track"></span>
              </label>
            </div>
            <div class="strm-grid2${d.enabled ? '' : ' is-disabled'}" id="strmScheduleFields">
              <div class="strm-field">
                <label for="strmInterval">增量间隔</label>
                <div class="strm-input-unit">
                  <input id="strmInterval" type="number" min="5" max="1440" value="${Number(d.intervalMinutes) || 30}" ${d.enabled ? '' : 'disabled'} />
                  <span>分钟</span>
                </div>
              </div>
              <div class="strm-field">
                <label for="strmFullEvery">全量间隔</label>
                <div class="strm-input-unit">
                  <input id="strmFullEvery" type="number" min="1" max="168" value="${Number(d.fullIntervalHours) || 24}" ${d.enabled ? '' : 'disabled'} />
                  <span>小时</span>
                </div>
              </div>
            </div>
          </div>

          <div class="card strm-card strm-collapsible${state.strmFiltersOpen ? ' open' : ''}" id="strmFiltersCard">
            <div class="strm-card-head strm-collapse-head" id="strmFiltersToggle" role="button" tabindex="0" aria-expanded="${state.strmFiltersOpen ? 'true' : 'false'}">
              <div>
                <h3>筛选与性能规则</h3>
                <div class="strm-card-sub">控制换链并发、体积门槛、扩展名与排除词</div>
              </div>
              <div class="strm-collapse-right">
                <span class="strm-summary" id="strmFiltersSummary">${esc(strmFiltersSummary(d))}</span>
                <span class="strm-chevron">${icon('chevronDown')}</span>
              </div>
            </div>
            <div class="strm-collapse-body" id="strmFiltersBody" ${state.strmFiltersOpen ? '' : 'hidden'}>
              <div class="strm-grid2">
                <div class="strm-field">
                  <label for="strmConc">同时换链</label>
                  <div class="strm-input-unit"><input id="strmConc" type="number" min="1" max="8" value="${Number(d.concurrency) || 3}" /><span>个</span></div>
                </div>
                <div class="strm-field">
                  <label for="strmMinMB">最小体积</label>
                  <div class="strm-input-unit"><input id="strmMinMB" type="number" min="0" value="${Number(d.minSizeMB) || 0}" /><span>MB</span></div>
                  <div class="hint">0 不限</div>
                </div>
                <div class="strm-field">
                  <label for="strmExts">视频扩展名</label>
                  <input id="strmExts" value="${esc(d.extensions)}" placeholder="mkv,mp4,ts" autocomplete="off" />
                  <div class="hint">留空使用内置列表</div>
                </div>
                <div class="strm-field">
                  <label for="strmExcludes">排除词</label>
                  <input id="strmExcludes" value="${esc(d.excludes)}" placeholder="sample,trailer,预告" autocomplete="off" />
                  <div class="hint">文件名包含则跳过</div>
                </div>
              </div>
            </div>
          </div>

          <div class="card strm-card strm-danger-zone">
            <div class="strm-secure-row">
              <div class="strm-secure-main">
                <div class="strm-secure-title">签名密钥与安全
                  <span class="chip ${secretConfigured ? 'ok' : 'warn'}">${secretConfigured ? '已配置密钥' : '尚未配置密钥'}</span>
                </div>
                <div class="hint">更换密钥会导致已生成的全部 .strm 播放地址立即失效，需重新生成；第一次生成时会自动创建密钥。</div>
              </div>
              <button type="button" class="btn danger-outline" id="strmRotate">${icon('key')}更换密钥</button>
            </div>
          </div>
        </div>

        <div class="strm-savebar" id="strmSaveBar" ${state.strmDirty ? '' : 'hidden'}>
          <div class="strm-savebar-info"><span class="strm-save-dot"></span>配置已修改，尚未保存</div>
          <div class="strm-savebar-actions">
            <button type="button" class="btn ghost" id="strmDiscard">放弃更改</button>
            <button type="button" class="btn primary" id="strmSave">保存设置</button>
          </div>
        </div>
      </div>`;
  }

  function updatePlaybackRuntime() {
    const panel = $('#strmRunPanel');
    if (!panel) return;
    panel.innerHTML = strmRunPanelHtml(state.strm || {});
  }

  function markStrmDirty() {
    state.strmDirty = true;
    const bar = $('#strmSaveBar');
    if (bar) bar.hidden = false;
  }

  function onStrmFormChange() {
    state.strmDraft = strmDraftFromDom();
    markStrmDirty();
    const auto = $('#strmAuto');
    const fields = $('#strmScheduleFields');
    if (auto && fields) {
      const on = auto.checked;
      fields.classList.toggle('is-disabled', !on);
      for (const sel of ['#strmInterval', '#strmFullEvery']) {
        const el = $(sel);
        if (el) el.disabled = !on;
      }
    }
    const summary = $('#strmFiltersSummary');
    if (summary) summary.textContent = strmFiltersSummary(state.strmDraft);
  }

  function discardStrmChanges() {
    state.strmDirty = false;
    state.strmDraft = null;
    renderPlayback();
  }

  // ------------------------------------------------------------ 302 播放

  function playDraftFromState() {
    const st = state.strm || {};
    const s = st.settings || {};
    const mp = (state.mediaProxy && state.mediaProxy.emby) || {};
    return {
      baseUrl: String(s.baseUrl || '').replace(/^https?:\/\//, '').replace(/:\d+$/, ''),
      mode: ['auto', 'redirect', 'proxy'].includes(s.mode) ? s.mode : 'auto',
      probeEnabled: s.probeEnabled !== false,
      probeTimeoutMs: Number(s.probeTimeoutMs) || 4000,
      linkCacheSeconds: Number(s.linkCacheSeconds) || 120,
      allowServerUaFallback: s.allowServerUaFallback !== false,
      mpEnabled: Boolean(mp.enabled),
      mpUpstream: String(mp.upstream || ''),
    };
  }

  function playDraftFromDom() {
    const d = state.playDraft || playDraftFromState();
    const checked = document.querySelector('input[name="play302Mode"]:checked');
    const val = (sel) => ($(sel) || {}).value;
    return {
      ...d,
      baseUrl: String(val('#play302Base') || '').trim(),
      mode: checked ? checked.value : d.mode,
      probeEnabled: ($('#play302Probe') || {}).checked !== false,
      probeTimeoutMs: Number(val('#play302ProbeTimeout')),
      linkCacheSeconds: Number(val('#play302Cache')),
      allowServerUaFallback: ($('#play302AllowFallback') || {}).checked !== false,
      mpEnabled: Boolean(($('#mpEnabled') || {}).checked),
      mpUpstream: String(val('#mpUpstream') || '').trim(),
    };
  }

  function playPort() {
    const s = (state.strm && state.strm.settings) || {};
    const mp = state.mediaProxy || {};
    return Number(s.port) || Number(mp.mainPort) || 8099;
  }

  function playAdvSummary(d) {
    const on = (v) => (v ? '开' : '关');
    return `匿名探测${on(d.probeEnabled)} · 服务端兜底${on(d.allowServerUaFallback)} · ${Number(d.probeTimeoutMs) || 4000}ms / ${Number(d.linkCacheSeconds) || 120}s`;
  }

  function playBasePreviewText(host, port) {
    const h = String(host || '').trim();
    if (!h) return '还没设置播放地址';
    if (!isLanIpInput(h)) return '地址格式不对，只填本机 IP，例如 192.168.1.10';
    return `STRM 写入格式：http://${h}:${port}/p/<文件id>?sig=...`;
  }

  function playRunPanelHtml(st) {
    const s = (st && st.settings) || {};
    const ps = (st && st.playStats) || {};
    const mps = (st && st.mediaPlayStats) || {};
    const redirect = Number(ps.redirect) || 0;
    const proxy = Number(ps.proxy) || 0;
    const error = Number(ps.error) || 0;
    const retry = Number(ps.retry) || 0;
    const fallback = Number(ps.fallback) || 0;
    const total = redirect + proxy + error;
    const rate = total ? `${Math.round((redirect / total) * 1000) / 10}%` : '—';
    const mediaRedirect = Number(mps.redirect) || 0;
    const mediaFallback = Number(mps.fallback) || 0;
    const mode = ['auto', 'redirect', 'proxy'].includes(s.mode) ? s.mode : 'auto';
    const modeLabel = mode === 'redirect' ? '严格 302' : mode === 'auto' ? '自动回退' : '始终代理';
    const modeTone = mode === 'redirect' ? 'warn' : mode === 'auto' ? 'ok' : '';
    const playUrl = String((st && st.playUrl) || '');
    const last = [
      Number(ps.lastAt) ? { at: Number(ps.lastAt), mode: ps.lastMode } : null,
      Number(mps.lastAt) ? { at: Number(mps.lastAt), mode: 'media' } : null,
    ].filter(Boolean).sort((a, b) => b.at - a.at)[0];
    const lastModeText = !last ? '' : last.mode === 'media' ? (mps.lastMode === 'redirect' ? '媒体反代 302' : '媒体反代 回退') : last.mode === 'redirect' ? '302 直连' : last.mode === 'proxy' ? '代理播放' : (last.mode || '播放');
    const lastText = last ? `${lastModeText} · ${fmtDateTime(last.at)}` : '—';
    const probeTimeoutMs = Number(s.probeTimeoutMs) || 4000;
    const linkCacheSeconds = Number(s.linkCacheSeconds) || 120;
    return `
      <div class="play-run-top">
        <div class="play-run-head">
          <div class="play-title-row">
            <h3>302 播放</h3>
            <span class="chip ${modeTone}">${modeLabel}</span>
            <span class="play-url-pill" title="${esc(playUrl || '播放地址未设置')}">
              <span class="mono">${esc(playUrl || '未设置播放地址')}</span>
              ${playUrl ? `<button type="button" class="play-copy" data-copy="${esc(playUrl)}" title="复制服务入口" aria-label="复制服务入口">${icon('copy')}</button>` : ''}
            </span>
          </div>
          <div class="play-run-sub">只负责把 <code>/p/&lt;文件id&gt;</code> 换成 115 直链并 302 给播放器；不生成 STRM，也不会在严格 302 失败时偷偷降级代理。</div>
        </div>
        <div class="play-run-actions">
          <a class="btn" href="?view=playback" data-go="playback">${icon('film')}去 STRM 媒体库${icon('arrowRight')}</a>
          <button type="button" class="btn ghost" id="playChainToggle" aria-expanded="${state.playChainOpen ? 'true' : 'false'}">${icon('info')}查看播放链路</button>
        </div>
      </div>

      <div class="play-chain" id="playChainBox" ${state.playChainOpen ? '' : 'hidden'}>
        <span class="play-step">STRM 文件</span><span class="play-arrow">→</span>
        <span class="play-step mono">GET /p/&lt;文件id&gt;</span><span class="play-arrow">→</span>
        <span class="play-step">校验签名</span><span class="play-arrow">→</span>
        <span class="play-step">播放器 UA 换链</span><span class="play-arrow">→</span>
        <span class="play-step">匿名探测</span><span class="play-arrow">→</span>
        <span class="play-step">302 Location</span>
        <div class="play-chain-note">严格模式任意一步失败都会返回 502，不会自动走代理。</div>
      </div>

      <div class="strm-kpis play-kpis">
        <div class="strm-kpi">
          <div class="strm-kpi-k">直链成功率</div>
          <div class="strm-kpi-v">${esc(rate)}</div>
          <div class="strm-kpi-sub">${total ? `最近 ${fmtCount(total)} 次播放` : '暂无记录'}</div>
        </div>
        <div class="strm-kpi">
          <div class="strm-kpi-k">302 直连</div>
          <div class="strm-kpi-v">${fmtCount(redirect)}<span>次</span></div>
        </div>
        <div class="strm-kpi">
          <div class="strm-kpi-k">媒体反代 302</div>
          <div class="strm-kpi-v">${fmtCount(mediaRedirect)}<span>次</span></div>
          <div class="strm-kpi-sub">回退 ${fmtCount(mediaFallback)}</div>
        </div>
        <div class="strm-kpi">
          <div class="strm-kpi-k">代理播放</div>
          <div class="strm-kpi-v">${fmtCount(proxy)}<span>次</span></div>
          <div class="strm-kpi-sub">降级 ${fmtCount(fallback)}</div>
        </div>
        <div class="strm-kpi" title="403 重换 / 播放失败">
          <div class="strm-kpi-k">重试 / 失败</div>
          <div class="strm-kpi-v">${fmtCount(retry)} / ${fmtCount(error)}</div>
        </div>
      </div>

      <div class="play-run-foot">
        <span>最近播放：${esc(lastText)}</span>
        <span>当前生效：${esc(mode)} · 探测 ${probeTimeoutMs}ms · 缓存 ${linkCacheSeconds}s</span>
      </div>`;
  }

  function refreshPlayRunPanel() {
    const panel = $('#playRunPanel');
    if (panel) panel.innerHTML = playRunPanelHtml(state.strm || {});
  }

  function updatePlayDerived() {
    const d = state.playDraft || playDraftFromState();
    const port = playPort();
    const host = String(d.baseUrl || '').trim();
    const preview = $('#play302BasePreview');
    if (preview) preview.textContent = playBasePreviewText(host, port);
    const mpInput = $('#mpPlayerUrl');
    if (mpInput) {
      const valid = isLanIpInput(host);
      mpInput.value = valid ? `http://${host}:${port}` : (host ? `http://${host}:${port}` : `http://<本机IP>:${port}`);
      const btn = mpInput.parentElement && mpInput.parentElement.querySelector('[data-copy]');
      if (btn) {
        if (valid) {
          btn.setAttribute('data-copy', `http://${host}:${port}`);
          btn.disabled = false;
        } else {
          btn.removeAttribute('data-copy');
          btn.disabled = true;
        }
      }
    }
  }

  function syncPlayModeUi() {
    const d = state.playDraft || playDraftFromState();
    for (const card of $$('.play-mode')) {
      const radio = card.querySelector('input[name="play302Mode"]');
      card.classList.toggle('active', Boolean(radio && radio.checked));
    }
    const enabled = d.mode === 'auto';
    const fb = $('#play302AllowFallback');
    const row = $('#playFallbackRow');
    const hint = $('#playFallbackHint');
    if (fb) fb.disabled = !enabled;
    if (row) row.classList.toggle('is-disabled', !enabled);
    if (hint) {
      hint.textContent = enabled
        ? '关闭后更严格：播放器 UA 换链失败直接报错，避免「看起来成功、播放器却 403」的假 302'
        : '仅「自动回退代理」模式可切换';
    }
  }

  function onPlayFormChange() {
    state.playDraft = playDraftFromDom();
    state.playDirty = true;
    const bar = $('#playSaveBar');
    if (bar) bar.hidden = false;
    syncPlayModeUi();
    const mpEnabled = $('#mpEnabled');
    const mpBody = $('#mpBody');
    if (mpEnabled && mpBody) mpBody.hidden = !mpEnabled.checked;
    updatePlayDerived();
    const sum = $('#playAdvSummary');
    if (sum) sum.textContent = playAdvSummary(state.playDraft);
  }

  function discardPlay302Changes() {
    state.playDirty = false;
    state.playDraft = null;
    renderPlay302();
  }

  async function copyToClipboard(text) {
    const value = String(text || '');
    if (!value) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        toast('已复制', 'ok');
        return;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('已复制', 'ok');
    } catch {
      toast(`复制失败，请手动复制：${value}`, 'error');
    }
  }

  async function refreshPlay302Stats() {
    if (state.view !== 'play302' || !$('#playRunPanel')) {
      if (state.play302Timer) {
        clearInterval(state.play302Timer);
        state.play302Timer = null;
      }
      return;
    }
    try {
      const fresh = await api('/api/strm');
      if (state.view !== 'play302') return;
      state.strm = fresh;
      refreshPlayRunPanel();
    } catch {
      // 统计刷新失败不影响页面，下一轮再试。
    }
  }

  function syncPlay302StatsTimer() {
    if (state.view === 'play302') {
      if (!state.play302Timer) state.play302Timer = setInterval(refreshPlay302Stats, 3000);
      return;
    }
    if (state.play302Timer) {
      clearInterval(state.play302Timer);
      state.play302Timer = null;
    }
  }

  function renderPlay302() {
    const st = state.strm || {};
    const s = st.settings || {};
    const mp = state.mediaProxy || {};
    if (!state.playDirty || !state.playDraft) state.playDraft = playDraftFromState();
    const d = state.playDraft;
    const port = Number(s.port) || Number(mp.mainPort) || 8099;
    const mpError = ((mp.status || {}).errors || {}).emby || '';
    const host = String(d.baseUrl || '').trim();
    const mpPlayerUrl = isLanIpInput(host) ? `http://${host}:${port}` : '';
    const modes = [
      { key: 'redirect', label: '严格 302', desc: '失败直接返回 502，绝不降级代理。', badge: '' },
      { key: 'auto', label: '自动回退代理', desc: '优先 302；探测失败或 UA 不可用时自动走 NAS 中转，兼容性最好。', badge: '推荐' },
      { key: 'proxy', label: '始终代理', desc: '不走 302，全部流量经 NAS 中转，最稳但占用 NAS 带宽。', badge: '' },
    ];
    $('#content').innerHTML = `
      <div class="play-page">
        <section class="card play-run" id="playRunPanel">${playRunPanelHtml(st)}</section>

        <div class="strm-config">
          <div class="card strm-card">
            <div class="strm-card-head">
              <div>
                <h3>播放地址与失败策略</h3>
                <div class="strm-card-sub">地址与模式决定播放时如何换取 115 直链</div>
              </div>
            </div>

            <div class="strm-field">
              <label for="play302Base">播放地址（本机 IP）</label>
              <div class="play-url-input">
                <span class="play-affix">http://</span>
                <input id="play302Base" class="mono" value="${esc(d.baseUrl)}" placeholder="例如 192.168.1.10" inputmode="decimal" autocomplete="off" />
                <span class="play-affix locked" title="端口来自 fnOS 安装配置，应用内只读">:${port}</span>
              </div>
              <div class="hint mono" id="play302BasePreview">${esc(playBasePreviewText(host, port))}</div>
            </div>

            <div class="strm-field">
              <label>失败策略</label>
              <div class="play-modes" role="radiogroup" aria-label="失败策略">
                ${modes.map((m) => `
                  <label class="play-mode${d.mode === m.key ? ' active' : ''}">
                    <input type="radio" name="play302Mode" value="${m.key}" ${d.mode === m.key ? 'checked' : ''} />
                    <span class="play-mode-dot" aria-hidden="true"></span>
                    <span class="play-mode-head"><b>${m.label}</b>${m.badge ? `<span class="play-rec">${m.badge}</span>` : ''}</span>
                    <span class="play-mode-desc">${m.desc}</span>
                  </label>`).join('')}
              </div>
            </div>
          </div>

          <div class="card strm-card strm-collapsible${state.playAdvOpen ? ' open' : ''}" id="playAdvCard">
            <div class="strm-card-head strm-collapse-head" id="playAdvToggle" role="button" tabindex="0" aria-expanded="${state.playAdvOpen ? 'true' : 'false'}">
              <div>
                <h3>探测与换链高级参数</h3>
                <div class="strm-card-sub">决定 302 前的匿名探测与链接缓存行为</div>
              </div>
              <div class="strm-collapse-right">
                <span class="strm-summary" id="playAdvSummary">${esc(playAdvSummary(d))}</span>
                <span class="strm-chevron">${icon('chevronDown')}</span>
              </div>
            </div>
            <div class="strm-collapse-body" id="playAdvBody" ${state.playAdvOpen ? '' : 'hidden'}>
              <div class="play-switch-list">
                <div class="play-switch-row">
                  <div class="play-switch-main">
                    <div class="play-switch-title">匿名探测 CDN 直链（推荐）</div>
                    <div class="hint">换链后用播放器 UA 匿名请求一次，确认无需 Cookie 再 302（关闭后 403 风险由客户端承担）</div>
                  </div>
                  <label class="switch" title="匿名探测 CDN 直链">
                    <input type="checkbox" id="play302Probe" ${d.probeEnabled ? 'checked' : ''} aria-label="匿名探测 CDN 直链" />
                    <span class="switch-track"></span>
                  </label>
                </div>
                <div class="play-switch-row${d.mode === 'auto' ? '' : ' is-disabled'}" id="playFallbackRow">
                  <div class="play-switch-main">
                    <div class="play-switch-title">播放器 UA 不可用时允许服务端 UA 兜底</div>
                    <div class="hint" id="playFallbackHint">${d.mode === 'auto' ? '关闭后更严格：播放器 UA 换链失败直接报错，避免「看起来成功、播放器却 403」的假 302' : '仅「自动回退代理」模式可切换'}</div>
                  </div>
                  <label class="switch" title="允许服务端 UA 兜底">
                    <input type="checkbox" id="play302AllowFallback" ${d.allowServerUaFallback ? 'checked' : ''} ${d.mode === 'auto' ? '' : 'disabled'} aria-label="允许服务端 UA 兜底" />
                    <span class="switch-track"></span>
                  </label>
                </div>
              </div>
              <div class="strm-grid2" style="margin-top:12px">
                <div class="strm-field">
                  <label for="play302ProbeTimeout">探测超时</label>
                  <div class="strm-input-unit">
                    <input id="play302ProbeTimeout" type="number" min="1000" max="15000" step="500" value="${Number(d.probeTimeoutMs) || 4000}" />
                    <span>ms</span>
                  </div>
                </div>
                <div class="strm-field">
                  <label for="play302Cache">换链缓存</label>
                  <div class="strm-input-unit">
                    <input id="play302Cache" type="number" min="10" max="600" value="${Number(d.linkCacheSeconds) || 120}" />
                    <span>秒</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="card strm-card">
            <div class="strm-card-head">
              <div>
                <h3>媒体服务器 302 反代（Emby / Jellyfin）</h3>
                <div class="strm-card-sub">在播放器与媒体服务器之间拦截并 302 换链</div>
              </div>
              <label class="switch" title="开启 / 关闭媒体服务器 302 反代">
                <input type="checkbox" id="mpEnabled" ${d.mpEnabled ? 'checked' : ''} aria-label="媒体服务器 302 反代" />
                <span class="switch-track"></span>
              </label>
            </div>
            ${mp.available === false ? '<div class="banner warn">端口模式已关闭；媒体反代和播放都不可用。</div>' : ''}
            <div class="mp-body" id="mpBody" ${d.mpEnabled ? '' : 'hidden'}>
              <div class="strm-grid2">
                <div class="strm-field">
                  <label for="mpUpstream">上游地址</label>
                  <input id="mpUpstream" class="mono" value="${esc(d.mpUpstream)}" placeholder="http://10.0.0.135:8096" autocomplete="off" />
                  <div class="hint">填原来的 Emby / Jellyfin 地址</div>
                </div>
                <div class="strm-field">
                  <label for="mpPlayerUrl">播放器填写地址</label>
                  <div class="play-readonly">
                    <input id="mpPlayerUrl" class="mono" readonly tabindex="-1" value="${esc(mpPlayerUrl || `http://<本机IP>:${port}`)}" />
                    <button type="button" class="btn icon-only" data-copy="${esc(mpPlayerUrl)}" ${mpPlayerUrl ? '' : 'disabled'} title="复制播放器地址" aria-label="复制播放器地址">${icon('copy')}</button>
                  </div>
                  <div class="hint">把客户端服务器地址改成这个</div>
                </div>
              </div>
              ${mpError ? `<div class="banner danger">${esc(mpError)}</div>` : ''}
              <div class="play-tip">${icon('info')}<span>请将 Emby / Jellyfin 客户端服务器地址改为右侧 <code>${port}</code> 地址（飞牛影音直连 <code>/p/</code> 无需开启）；2.3.0 起已弃用 8098 独立端口。</span></div>
            </div>
          </div>
        </div>

        <div class="strm-savebar" id="playSaveBar" ${state.playDirty ? '' : 'hidden'}>
          <div class="strm-savebar-info"><span class="strm-save-dot"></span><span>有未保存的更改（策略修改即时生效，仅 IP 变更时自动重写 STRM）</span></div>
          <div class="strm-savebar-actions">
            <button type="button" class="btn ghost" id="playDiscard">放弃更改</button>
            <button type="button" class="btn primary" id="playSaveAll">保存全部设置</button>
          </div>
        </div>
      </div>`;
    syncPlay302StatsTimer();
  }

  /** 只接受本机 IPv4；端口/协议/路径都不让用户填，统一由安装端口拼接。 */
  function isLanIpInput(value) {
    const raw = String(value || '').trim();
    if (!raw || raw.includes('/') || raw.includes('://')) return false;
    const parts = raw.split('.');
    if (parts.length !== 4) return false;
    return parts.every((part) => part !== '' && /^\d{1,3}$/.test(part) && Number(part) <= 255);
  }

  async function savePlay302All() {
    const d = state.playDraft || playDraftFromDom();
    const baseUrl = String(d.baseUrl || '').trim();
    if (baseUrl && !isLanIpInput(baseUrl)) {
      return toast('播放地址只填本机 IP（例如 192.168.1.10），不要带端口、http:// 或路径', 'error');
    }
    const probeTimeoutMs = Number(d.probeTimeoutMs);
    const linkCacheSeconds = Number(d.linkCacheSeconds);
    if (!(probeTimeoutMs >= 1000 && probeTimeoutMs <= 15000)) return toast('探测超时要在 1000–15000 毫秒之间', 'error');
    if (!(linkCacheSeconds >= 10 && linkCacheSeconds <= 600)) return toast('换链缓存要在 10–600 秒之间', 'error');
    const upstream = String(d.mpUpstream || '').trim();
    if (d.mpEnabled) {
      if (!upstream) return toast('开启媒体服务器反代前先填上游地址', 'error');
      if (!/^https?:\/\//i.test(upstream)) return toast('上游地址要填 http:// 或 https:// 开头的完整地址', 'error');
    }
    try {
      const savedStrm = await api('/api/strm/settings', {
        method: 'POST',
        body: {
          baseUrl,
          mode: d.mode,
          probeEnabled: d.probeEnabled !== false,
          probeTimeoutMs,
          linkCacheSeconds,
          allowServerUaFallback: d.allowServerUaFallback !== false,
        },
      });
      const savedMp = await api('/api/media-proxy/settings', {
        method: 'POST',
        body: { emby: { enabled: Boolean(d.mpEnabled), upstream } },
      });
      state.mediaProxy = savedMp;
      const errors = Object.values((savedMp.status || {}).errors || {}).filter(Boolean);
      if (errors.length) toast(`设置已保存，但端口监听失败：${errors[0]}`, 'error');
      else toast(savedStrm && savedStrm.regenerating ? '已保存，正在按新地址重写 STRM' : '设置已保存', 'ok');
      state.playDirty = false;
      state.playDraft = null;
      await loadStrm();
      if (savedStrm && savedStrm.regenerating) syncStrmTimer();
    } catch (err) {
      toast(`保存失败：${err.message}`, 'error');
    }
  }

  function strmScopeItems() {
    const fromDraft = state.strmDraft && Array.isArray(state.strmDraft.cidItems) ? state.strmDraft.cidItems : null;
    if (fromDraft) return fromDraft.map((it) => ({ id: String(it.id), name: String(it.name || it.id), path: String(it.path || it.name || it.id) }));
    return strmDraftFromSettings((state.strm && state.strm.settings) || {}).cidItems;
  }

  function setStrmScope(items) {
    state.strmDraft = strmDraftFromDom();
    const list = (Array.isArray(items) ? items : []).map((it) => ({
      id: String(it.id),
      name: String(it.name || it.id),
      path: String(it.path || it.name || it.id),
    }));
    state.strmDraft.cidItems = list;
    state.strmDraft.cids = list.map((it) => it.id);
    markStrmDirty();
    renderPlayback();
  }

  async function pickStrmScope() {
    const picked = await pickStrmScopeFolders(strmScopeItems());
    if (!picked) return;
    setStrmScope(picked);
  }

  function clearStrmScope() {
    setStrmScope([]);
  }

  function removeStrmScope(id) {
    setStrmScope(strmScopeItems().filter((item) => String(item.id) !== String(id)));
  }

  async function pickStrmDir() {
    const current = ($('#strmDir') || {}).value || '';
    const picked = await pickDownloadDir(current, {
      purpose: 'strm',
      remember: false,
      title: '选择 STRM 输出目录',
    });
    if (!picked) return;
    state.strmDraft = strmDraftFromDom();
    state.strmDraft.dir = picked;
    markStrmDirty();
    renderPlayback();
  }

  async function saveStrmSettings() {
    const d = state.strmDraft || strmDraftFromDom();
    const values = {
      dir: String(d.dir || '').trim(),
      concurrency: Number(d.concurrency),
      minSizeMB: Number(d.minSizeMB),
      extensions: String(d.extensions || '').trim(),
      excludes: String(d.excludes || '').trim(),
      enabled: d.enabled !== false,
      intervalMinutes: Number(d.intervalMinutes),
      fullIntervalHours: Number(d.fullIntervalHours),
      cids: Array.isArray(d.cids) ? d.cids.slice() : [],
    };
    if (!(values.concurrency >= 1 && values.concurrency <= 8)) return toast('同时换链要在 1–8 之间', 'error');
    if (!(values.minSizeMB >= 0)) return toast('最小体积不能是负数', 'error');
    if (!(values.intervalMinutes >= 5 && values.intervalMinutes <= 1440)) return toast('增量间隔要在 5–1440 分钟之间', 'error');
    if (!(values.fullIntervalHours >= 1 && values.fullIntervalHours <= 168)) return toast('全量间隔要在 1–168 小时之间', 'error');
    if (values.dir && !values.dir.startsWith('/')) return toast('输出目录要填绝对路径（以 / 开头）', 'error');
    try {
      const saved = await api('/api/strm/settings', { method: 'POST', body: values });
      toast(saved && saved.regenerating ? '已保存，正在按新地址重写 STRM' : '已保存');
      state.strmDirty = false;
      state.strmDraft = null;
      await loadStrm();
      if (saved && saved.regenerating) {
        // 重写是后台任务：把状态卡刷成“正在生成”，并开始轮询进度。
        syncStrmTimer();
      }
    } catch (err) {
      toast(`保存失败：${err.message}`, 'error');
    }
  }

  function pickStrmScopeFolders(initial = []) {
    return new Promise((resolve) => {
      const box = openModal(`
        <header><h2>选择要同步的 115 目录</h2><button class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
        <div class="body">
          <div class="small muted" id="spPath" style="margin-bottom:8px">全部文件</div>
          <div class="dirlist" id="spList"><div class="empty">加载中…</div></div>
          <div class="small muted" style="margin:10px 0 6px">已选目录</div>
          <div id="spChosen"></div>
          <div class="hint" style="margin-top:8px">进入目录后点「添加当前目录」，可多选；不选任何目录即同步整个网盘。</div>
        </div>
        <footer>
          <button class="btn" id="spUp">返回上一级</button>
          <button class="btn" data-close>取消</button>
          <button class="btn" id="spAdd">添加当前目录</button>
          <button class="btn primary" id="spDone">完成</button>
        </footer>`);
      modalResolve = resolve;

      const trail = [{ id: '0', name: '全部文件' }];
      const picked = new Map();
      for (const item of Array.isArray(initial) ? initial : []) {
        if (item && item.id) picked.set(String(item.id), { id: String(item.id), name: String(item.name || item.id), path: String(item.path || item.name || item.id) });
      }
      const currentDir = () => trail[trail.length - 1];

      const paintChosen = () => {
        const cur = currentDir();
        const addBtn = $('#spAdd', box);
        if (addBtn) {
          const atRoot = cur.id === '0';
          const already = picked.has(cur.id);
          addBtn.disabled = atRoot || already;
          addBtn.textContent = atRoot ? '先进入一个文件夹' : already ? '当前目录已选择' : '添加当前目录';
        }
        const chosen = $('#spChosen', box);
        if (!chosen) return;
        chosen.innerHTML = picked.size
          ? `<div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-start">${[...picked.values()]
              .map((item) => `<span class="chip strm-scope-chip" title="路径：${esc(item.path || item.name)}">${icon('folder')}<span class="strm-scope-path">${esc(item.path || item.name)}</span><button class="btn ghost small" data-sp-remove="${esc(item.id)}" title="移除" style="padding:0 4px;height:auto;line-height:1.2">×</button></span>`)
              .join('')}</div>`
          : '<span class="hint">还没有选择目录</span>';
        for (const button of chosen.querySelectorAll('[data-sp-remove]')) {
          button.addEventListener('click', () => {
            picked.delete(button.getAttribute('data-sp-remove'));
            paintChosen();
          });
        }
      };

      const paintTrail = () => {
        const el = $('#spPath', box);
        if (el) el.textContent = trail.map((item) => item.name).join(' / ');
        const up = $('#spUp', box);
        if (up) up.disabled = trail.length <= 1;
      };

      const load = async (nextCid) => {
        paintTrail();
        paintChosen();
        const list = $('#spList', box);
        list.innerHTML = '<div class="empty">加载中…</div>';
        try {
          const page = await api(`/api/index/tree?cid=${encodeURIComponent(nextCid)}&limit=200&showDir=1`);
          const dirs = (page.files || []).filter((file) => file.isDir);
          if (!dirs.length) {
            list.innerHTML = '<div class="empty">这里没有子文件夹</div>';
            return;
          }
          list.innerHTML = dirs.map((dir) => `
            <button class="dir-row" data-dir="${esc(dir.id)}">
              <span>${icon('folder')} ${esc(dir.name)}</span>
              <span class="small muted" style="margin-left:auto">${picked.has(String(dir.id)) ? '已选择 · ' : ''}进入 →</span>
            </button>`).join('');
          for (const row of list.querySelectorAll('[data-dir]')) {
            row.addEventListener('click', () => {
              const dir = dirs.find((item) => item.id === row.dataset.dir);
              trail.push({ id: row.dataset.dir, name: dir ? dir.name : row.dataset.dir });
              load(row.dataset.dir);
            });
          }
        } catch (err) {
          list.innerHTML = `<div class="empty">加载失败：${esc(err.message)}</div>`;
        }
      };

      $('#spUp', box).addEventListener('click', () => {
        if (trail.length <= 1) return;
        trail.pop();
        load(currentDir().id);
      });
      $('#spAdd', box).addEventListener('click', () => {
        const cur = currentDir();
        if (cur.id === '0') return;
        const path = trail.map((item) => item.name).filter((name) => name !== '全部文件').join(' / ');
        picked.set(cur.id, { id: cur.id, name: cur.name, path: path || cur.name });
        paintChosen();
      });
      $('#spDone', box).addEventListener('click', () => {
        closeModal([...picked.values()].map((item) => ({ id: item.id, name: item.name, path: item.path })));
      });
      load('0');
    });
  }

  async function previewStrm() {
    const button = $('#strmPreview');
    if (button) button.disabled = true;
    try {
      const baseUrl = (state.strm && state.strm.settings && state.strm.settings.baseUrl) || '';
      const plan = await api('/api/strm/preview', { method: 'POST', body: { baseUrl } });
      const stats = plan.stats || {};
      const items = plan.items || [];
      if (state.strm) {
        state.strm.lastDryRun = { at: Date.now(), stats, sample: items.slice(0, 20) };
        const panel = $('#strmRunPanel');
        if (panel) panel.innerHTML = strmRunPanelHtml(state.strm);
      }
      openModal(`
        <header><h2>预览：会写 ${stats.create || 0} 个、更新 ${stats.update || 0} 个、删除 ${stats.remove || 0} 个</h2><button type="button" class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
        <div class="body">
          <p class="muted small" style="margin:0">未变化 ${stats.unchanged || 0} 个，被过滤 ${stats.filtered || 0} 个。播放前缀：<code>${esc(plan.baseUrl || '（未设置）')}</code></p>
          ${plan.baseUrl ? '' : '<div class="banner warn" style="margin:0">还没填「访问地址」，生成出来的 strm 会没有前缀，播放器打不开。</div>'}
          <div class="strm-preview-list">
            ${items.length ? items.map((item) => `<div class="mono small">${esc(item.relPath)}</div>`).join('') : '<div class="empty">没有需要新建或更新的文件</div>'}
          </div>
        </div>
        <footer>
          <button type="button" class="btn" data-close>关闭</button>
          <button type="button" class="btn primary" id="strmConfirmScan">确认生成</button>
        </footer>`);
      const confirm = $('#strmConfirmScan');
      if (confirm) {
        confirm.addEventListener('click', () => {
          closeModal(null);
          startStrm(false, 'incremental');
        });
      }
    } catch (err) {
      toast(`预览失败：${err.message}`, 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function startStrm(dryRun, mode = 'incremental') {
    const baseUrl = (state.strm && state.strm.settings && state.strm.settings.baseUrl) || '';
    try {
      await api('/api/strm/scan', { method: 'POST', body: { dryRun: Boolean(dryRun), baseUrl, mode } });
      toast(dryRun ? '试运行完成（没有写文件）' : '已开始增量生成，可以离开这个页面');
      await loadStrm();
    } catch (err) {
      toast(`生成失败：${err.message}`, 'error');
    }
  }

  async function cancelStrm() {
    try {
      await api('/api/strm/cancel', { method: 'POST' });
      toast('已请求取消，正在收尾');
      await loadStrm();
    } catch (err) {
      toast(`取消失败：${err.message}`, 'error');
    }
  }

  async function rebuildStrm() {
    const ok = await confirmDialog('全量重建 STRM', '全量重建会先清空已生成的清单，再按本地索引重新生成；已经存在的 strm 文件会被覆盖或删除。继续吗？');
    if (!ok) return;
    try {
      await api('/api/strm/rebuild', { method: 'POST' });
      toast('已开始全量重建');
      await loadStrm();
    } catch (err) {
      toast(`全量重建失败：${err.message}`, 'error');
    }
  }

  async function rotateStrm() {
    const ok = await confirmDialog('更换密钥', '更换密钥后，所有已生成的 strm 播放地址都会失效，需要重建一次。继续吗？');
    if (!ok) return;
    try {
      await api('/api/strm/rotate', { method: 'POST' });
      toast('已更换密钥，记得重建 STRM');
      await loadStrm();
    } catch (err) {
      toast(`更换失败：${err.message}`, 'error');
    }
  }

  // ----------------------------------------------------------------- render

  // ------------------------------------------------------------------- sync

  const SYNC_DIRECTION_TEXT = {
    both: '双向同步（本地 ⇄ 网盘）',
    up: '只上传（本地 → 网盘）',
    down: '只下载（网盘 → 本地）',
  };
  const SYNC_ACTION_TEXT = { upload: '上传', download: '下载', deleteLocal: '删除本地', deleteCloud: '删除网盘' };
  // 与后端 lib/sync.js 的 DEFAULT_EXCLUDES 保持一致
  const DEFAULT_SYNC_EXCLUDES = ['.DS_Store', 'Thumbs.db', 'desktop.ini', '@eaDir', '#recycle', '$RECYCLE.BIN', '.partial', '.part', '.tmp', '.crdownload'];

  const SYNC_POLICY_TEXT = { mirror: '镜像（一边删另一边也删）', keep: '保守（从另一边恢复）' };

  function syncDirText(path) {
    const text = String(path || '').trim();
    return text || '—';
  }

  function syncStatusTag(task) {
    if (task.paused) return '<span class="tag warn">已暂停</span>';
    if (task.status === 'running') return '<span class="tag ok">同步中</span>';
    if (task.status === 'cancelled') return '<span class="tag warn">已取消</span>';
    if (task.status === 'error') return '<span class="tag warn">出错</span>';
    return '<span class="tag plain">空闲</span>';
  }

  function syncTaskRow(task) {
    const s = task.settings || {};
    const progress = task.progress || {};
    const total = Number(progress.total) || 0;
    const done = Number(progress.done) || 0;
    const pct = task.status === 'running' && total ? Math.min(100, Math.round((done / total) * 100)) : 0;
    const interval = Number(s.intervalMinutes) || 30;
    const schedule = s.enabled ? `每 ${interval} 分钟` : '不定时';
    const last = task.lastRunAt ? fmtDateTime(task.lastRunAt) : '—';
    const running = task.status === 'running';
    const percent = Number(progress.percent) || 0;
    const speed = Number(progress.speed) || 0;
    const eta = Number(progress.etaSec) || 0;
    const bytes = Number(progress.bytes) || 0;
    const totalBytes = Number(progress.totalBytes) || 0;
    const planAgo = Number(progress.planAt) ? Math.max(0, Math.round((Date.now() - Number(progress.planAt)) / 60000)) : 0;
    const verifyDirs = Number(progress.verifyDirs) || 0;
    const verifyFiles = Number(progress.verifyFiles) || 0;
    const showBar = running || task.paused;
    const bar = showBar
      ? `<div class="progress" style="margin-top:6px"><span style="width:${percent}%"></span></div>
         <div class="small muted">
           ${percent}% · ${done}/${total || '?'} 个文件
           ${totalBytes ? ` · ${fmtSize(bytes)} / ${fmtSize(totalBytes)}` : ''}
           ${speed ? ` · ${fmtSpeed(speed)}` : ''}
           ${eta ? ` · 剩余 ${fmtDuration(eta)}` : ''}
           · 失败 ${Number(progress.failed) || 0}${Number(progress.pending) ? ` · 在途 ${Number(progress.pending)} 个下载` : ''}
         </div>
         <div class="small" style="margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(progress.current || '')}">
           ${task.paused
             ? '已暂停 · 点「继续」从断点接着同步，已经同步过的文件不会重复处理'
             : progress.current
               ? `正在处理：${esc(progress.current)}`
               : progress.phase === 'planning'
                 ? (progress.scanPhase === 'cloud'
                   ? `正在对比网盘目录…（本地 ${Number(progress.scanFiles).toLocaleString()} 个文件 · 网盘已扫 ${Number(progress.cloudDirs).toLocaleString()} 个目录 / ${Number(progress.cloudFiles).toLocaleString()} 个文件）`
                   : `正在对比本地目录…${Number(progress.scanFiles) ? `（已扫描 ${Number(progress.scanFiles).toLocaleString()} 个文件）` : ''}`)
                 : progress.planReused
                   ? '沿用刚才「预览」的对比结果，直接开始'
                   : progress.verifyState === 'running'
                     ? `按上次对比先开工 · 后台核对中（网盘已扫 ${verifyDirs.toLocaleString()} 个目录 / ${verifyFiles.toLocaleString()} 个文件）`
                     : progress.cacheStart
                       ? `按上次对比先开工（${planAgo ? `${planAgo} 分钟前` : `刚刚`}对比）· 后台核对${progress.verifyState === 'error' ? '失败，下轮再来' : '完成，没有新的变化'}`
                       : '准备中…'}
         </div>`
      : '';
    return `
      <tr>
        <td>
          <div class="mono">${esc(s.name || '同步任务')}</div>
          <div class="small muted">${esc(s.direction === 'up' ? '只上传' : s.direction === 'down' ? '只下载' : '双向')} · ${esc(s.deletePolicy === 'keep' ? '保守' : '镜像')} · 同时处理 ${Number(s.concurrency) || 2} 个目录</div>
        </td>
        <td class="mono">${esc(syncDirText(s.localDir))}</td>
        <td class="mono">${esc(syncDirText(s.cloudPath || (s.cloudCid && s.cloudCid !== '0' ? `#${s.cloudCid}` : '/（全部文件）')))}</td>
        <td>${esc(schedule)}</td>
        <td>${esc(last)}</td>
        <td>${syncStatusTag(task)}</td>
        <td class="ops">
          <button class="btn small" data-sync-preview="${esc(task.id)}">预览</button>
          ${running ? `<button class="btn small" data-sync-pause="${esc(task.id)}">暂停</button>
                        <button class="btn small ghost" data-sync-cancel="${esc(task.id)}">取消</button>`
                    : task.paused
                      ? `<button class="btn small primary" data-sync-resume="${esc(task.id)}">继续</button>`
                      : `<button class="btn small primary" data-sync-run="${esc(task.id)}">开始</button>`}
          <button class="btn small" data-sync-edit="${esc(task.id)}">编辑</button>
          <button class="btn small" data-sync-remove="${esc(task.id)}">删除</button>
        </td>
      </tr>
      ${bar ? `<tr class="sync-progress-row"><td colspan="7">${bar}</td></tr>` : ''}`;
  }

  function syncActionRows(actions) {
    if (!actions || !actions.length) return '<tr><td colspan="4" class="muted">没有差异。</td></tr>';
    return actions.map((action) => {
      const conflict = action.conflict ? ' <span class="tag warn">两边都改过</span>' : '';
      return `
        <tr>
          <td>${esc(SYNC_ACTION_TEXT[action.type] || action.type)}</td>
          <td class="mono">${esc(action.rel)}</td>
          <td>${action.size ? esc(fmtSize(action.size)) : '—'}</td>
          <td class="muted">${esc(action.reason || '')}${conflict}</td>
        </tr>`;
    }).join('');
  }

  function renderSyncPlan(plan) {
    const stats = plan.stats || {};
    const busy = Number(stats.skippedBusy) || 0;
    const bits = [
      `上传 ${Number(stats.uploads) || 0}`,
      `下载 ${Number(stats.downloads) || 0}`,
      `删除 ${Number(stats.deletions) || 0}`,
      `跳过 ${(Number(stats.skipped) || 0) + busy}${busy ? `（其中 ${busy} 个正在下载）` : ''}`,
    ];
    if (Number(stats.conflicts)) bits.push(`冲突 ${stats.conflicts}`);
    return `
      <div class="row" style="gap:12px;flex-wrap:wrap;margin-bottom:6px">
        <strong>${esc(plan.taskName || '')}</strong>
        <span class="muted small">${esc(bits.join(' · '))}</span>
      </div>
      <div class="small muted" style="margin-bottom:8px">
        本地 ${fmtCount(Number(plan.localFiles) || 0)} 个文件 · 网盘 ${fmtCount(Number(plan.cloudFiles) || 0)} 个文件${plan.localTruncated || plan.cloudTruncated ? '（数量太多，只对比了一部分）' : ''}
      </div>
      <div class="table-wrap">
        <table class="file-table">
          <thead><tr><th>动作</th><th>相对路径</th><th>大小</th><th>原因</th></tr></thead>
          <tbody>${syncActionRows(plan.actions)}</tbody>
        </table>
      </div>`;
  }

  function renderSync() {
    const tasks = state.syncTasks || [];
    const running = tasks.filter((t) => t.status === 'running').length;
    return `
      <div class="card">
        <div class="row" style="justify-content:space-between;align-items:flex-start;gap:12px">
          <div>
            <h3 style="margin:0 0 4px">目录同步</h3>
            <div class="muted small">
              把 NAS 上的一个目录和 115 上的一个目录配对；可以建多个任务，各自有方向、删除策略与定时。
              同步记录存在应用数据目录，用来分辨「新增」和「删除」。
            </div>
          </div>
          <button class="btn primary" id="syncNew">新建任务</button>
        </div>
        ${tasks.length
          ? `<div class="small muted" style="margin-top:10px">共 ${tasks.length} 个任务${running ? `，${running} 个正在运行` : ''}</div>
             <div class="table-wrap" style="margin-top:6px">
               <table class="file-table sync-table">
                 <thead><tr><th>任务</th><th>本地目录</th><th>网盘目录</th><th>定时</th><th>上次</th><th>状态</th><th>操作</th></tr></thead>
                 <tbody>${tasks.map(syncTaskRow).join('')}</tbody>
               </table>
             </div>`
          : `<div class="empty" style="padding:28px 0">还没有同步任务。点右上角「新建任务」，选好本地目录和网盘目录就能开始。</div>`}
      </div>
      <div class="card" style="margin-top:12px">
        ${state.syncPlan
          ? renderSyncPlan(state.syncPlan)
          : '<div class="empty">点任务行的「预览」查看差异；确认后再点「开始」。</div>'}
      </div>`;
  }

  async function loadSync() {
    try {
      const data = await api('/api/sync');
      state.syncTasks = Array.isArray(data.tasks) ? data.tasks : [];
      state.syncDirs = Array.isArray(data.dirs) ? data.dirs : [];
    } catch (err) {
      if (err.status !== 401) toast(`读取同步状态失败：${err.message}`, 'error');
    }
  }

  function refreshSyncView() {
    if (state.view !== 'sync') return;
    if (document.querySelector('#modalMask.open')) return;
    const box = $('#content');
    if (box) box.innerHTML = renderSync();
  }

  function startSyncPolling() {
    if (state.syncPoll) return;
    state.syncPoll = setInterval(async () => {
      if (state.view !== 'sync') return;
      await loadSync();
      refreshSyncView();
    }, 1000);
  }

  function stopSyncPolling() {
    if (!state.syncPoll) return;
    clearInterval(state.syncPoll);
    state.syncPoll = null;
  }

  function syncFieldValue(id) {
    const el = $(id);
    return el ? String(el.value || '').trim() : '';
  }

  function openSyncEditor(task) {
    const s = (task && task.settings) || {
      name: '',
      localDir: '',
      cloudCid: '0',
      cloudPath: '全部文件',
      direction: 'both',
      deletePolicy: 'mirror',
      intervalMinutes: 30,
      concurrency: 2,
      maxFileMB: 0,
      excludes: (DEFAULT_SYNC_EXCLUDES || []).join('\n'),
      enabled: true,
    };
    state.syncEditing = task || null;
    const merged = s;
    const excludes = Array.isArray(merged.excludes) ? merged.excludes.join('\n') : String(merged.excludes || '');
    const box = openModal(`
      <header><h2>${task ? '编辑同步任务' : '新建同步任务'}</h2><button class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
      <div class="body">
        <div class="field">
          <label>任务名称</label>
          <input id="edSyncName" value="${esc(merged.name || '')}" placeholder="例如：照片备份" />
        </div>
        <div class="field">
          <label>本地目录（NAS）</label>
          <div class="row" style="gap:6px">
            <input id="edSyncLocal" value="${esc(merged.localDir || '')}" placeholder="/vol1/1000/照片" style="flex:1" />
            <button class="btn" id="edSyncPickLocal">选择目录…</button>
          </div>
          <div class="hint">必须落在数据共享盘或已授权目录里；也可以直接粘路径（如 /vol2/媒体）。</div>
        </div>
        <div class="field">
          <label>网盘目录</label>
          <div class="row" style="gap:6px">
            <input id="edSyncCloud" value="${esc(merged.cloudPath || '')}" readonly style="flex:1" placeholder="全部文件" />
            <button class="btn" id="edSyncPickCloud">浏览网盘…</button>
          </div>
          <input type="hidden" id="edSyncCloudCid" value="${esc(merged.cloudCid || '0')}" />
          <div class="hint">点「浏览网盘」选目录；留「全部文件」表示同步整个网盘根。</div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label>同步方向</label>
            <select id="edSyncDirection">
              <option value="both" ${merged.direction === 'both' ? 'selected' : ''}>双向同步（本地 ⇄ 网盘）</option>
              <option value="up" ${merged.direction === 'up' ? 'selected' : ''}>只上传（本地 → 网盘）</option>
              <option value="down" ${merged.direction === 'down' ? 'selected' : ''}>只下载（网盘 → 本地）</option>
            </select>
          </div>
          <div class="field">
            <label>删除策略</label>
            <select id="edSyncDeletePolicy">
              <option value="mirror" ${merged.deletePolicy === 'mirror' ? 'selected' : ''}>镜像：一边删了另一边也删</option>
              <option value="keep" ${merged.deletePolicy === 'keep' ? 'selected' : ''}>保守：哪边删了就从另一边恢复</option>
            </select>
          </div>
        </div>
        <div class="grid-3">
          <div class="field">
            <label>定时检测（分钟）</label>
            <input id="edSyncInterval" type="number" min="5" max="1440" value="${Number(merged.intervalMinutes) || 30}" />
          </div>
          <div class="field">
            <label>同时处理的目录数</label>
            <input id="edSyncConcurrency" type="number" min="1" max="4" step="1" value="${Number(merged.concurrency) || 2}" />
            <div class="hint">默认 2，上限 4；它只管处理速度，下载数由「设置 → 下载与转存 → 同时下载数」统一控制</div>
          </div>
          <div class="field">
            <label>最大文件（MB，0 不限）</label>
            <input id="edSyncMaxFile" type="number" min="0" value="${Number(merged.maxFileMB) || 0}" />
          </div>
        </div>
        <label class="check-inline" style="margin-bottom:10px">
          <input type="checkbox" id="edSyncEnabled" ${merged.enabled === false ? '' : 'checked'} /> 开启定时检测
        </label>
        <div class="field">
          <label>排除（文件名或 *.后缀，逗号/换行分隔）</label>
          <textarea id="edSyncExcludes" rows="3" placeholder=".DS_Store, Thumbs.db, *.tmp">${esc(excludes)}</textarea>
        </div>
      </div>
      <div class="row" style="justify-content:flex-end;gap:8px;margin-top:6px">
        <button class="btn" data-close>取消</button>
        <button class="btn primary" id="edSyncSave">${task ? '保存修改' : '创建任务'}</button>
      </div>
    `);

    box.classList.add('wide');

    bindSyncEditor(task);
  }

  function snapshotSyncEditor(box) {
    const values = {};
    box.querySelectorAll('input[id], select[id], textarea[id]').forEach((el) => {
      values[el.id] = el.type === 'checkbox' ? el.checked : el.value;
    });
    return { html: box.innerHTML, values };
  }

  function restoreSyncEditor(box, snapshot) {
    box.innerHTML = snapshot.html;
    Object.entries(snapshot.values || {}).forEach(([id, value]) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.type === 'checkbox') el.checked = Boolean(value);
      else el.value = value;
    });
    $('#modalMask').classList.add('open');
  }

  // 「选择目录 / 浏览网盘」会再开一个模态框，把编辑器的 DOM 冲掉。
  // 做法：点之前把编辑器 HTML 存下来，选完（或取消）原样放回去，只改被选中的字段。
  function bindSyncEditor(task) {
    const box = $('#modalBox');
    if (!box) return;
    const pickLocal = $('#edSyncPickLocal', box);
    if (pickLocal) {
      pickLocal.addEventListener('click', async () => {
        const snapshot = snapshotSyncEditor(box);
        const picked = await pickDownloadDir($('#edSyncLocal', box).value, { title: '选择要同步的本地目录', lenient: true });
        restoreSyncEditor(box, snapshot);
        if (picked) $('#edSyncLocal', box).value = picked;
        bindSyncEditor(task);
      });
    }
    const pickCloud = $('#edSyncPickCloud', box);
    if (pickCloud) {
      pickCloud.addEventListener('click', async () => {
        const snapshot = snapshotSyncEditor(box);
        const picked = await pickCloudDir($('#edSyncCloudCid', box).value || '0');
        restoreSyncEditor(box, snapshot);
        if (picked) {
          const cid = $('#edSyncCloudCid', box);
          const pathInput = $('#edSyncCloud', box);
          if (cid) cid.value = picked.cid;
          if (pathInput) pathInput.value = picked.path;
        }
        bindSyncEditor(task);
      });
    }
    const save = $('#edSyncSave', box);
    if (save) save.addEventListener('click', () => saveSyncEditor(task));
  }

  async function syncEditorDraft() {
    return {
      name: syncFieldValue('#edSyncName'),
      localDir: syncFieldValue('#edSyncLocal'),
      cloudCid: syncFieldValue('#edSyncCloudCid') || '0',
      cloudPath: syncFieldValue('#edSyncCloud') || '全部文件',
      direction: syncFieldValue('#edSyncDirection') || 'both',
      deletePolicy: syncFieldValue('#edSyncDeletePolicy') || 'mirror',
      intervalMinutes: Number(syncFieldValue('#edSyncInterval')) || 30,
      concurrency: Math.max(1, Math.min(4, Number(syncFieldValue('#edSyncConcurrency')) || 2)),
      maxFileMB: Number(syncFieldValue('#edSyncMaxFile')) || 0,
      excludes: syncFieldValue('#edSyncExcludes'),
      enabled: Boolean($('#edSyncEnabled') && $('#edSyncEnabled').checked),
    };
  }

  async function saveSyncEditor(task) {
    const body = {
      name: syncFieldValue('#edSyncName'),
      localDir: syncFieldValue('#edSyncLocal'),
      cloudCid: syncFieldValue('#edSyncCloudCid') || '0',
      cloudPath: syncFieldValue('#edSyncCloud'),
      direction: syncFieldValue('#edSyncDirection') || 'both',
      deletePolicy: syncFieldValue('#edSyncDeletePolicy') || 'mirror',
      intervalMinutes: Number(syncFieldValue('#edSyncInterval')) || 30,
      concurrency: Math.max(1, Math.min(4, Number(syncFieldValue('#edSyncConcurrency')) || 2)),
      maxFileMB: Number(syncFieldValue('#edSyncMaxFile')) || 0,
      excludes: syncFieldValue('#edSyncExcludes'),
      enabled: Boolean($('#edSyncEnabled') && $('#edSyncEnabled').checked),
    };
    if (!body.localDir) {
      toast('先选一个本地目录', 'error');
      return;
    }
    if (body.intervalMinutes < 5 || body.intervalMinutes > 1440) {
      toast('定时间隔要在 5–1440 分钟之间', 'error');
      return;
    }
    if (body.concurrency < 1 || body.concurrency > 4) {
      toast('设置不合法', 'error');
      return;
    }
    try {
      const saved = task
        ? await api(`/api/sync/tasks/${encodeURIComponent(task.id)}`, { method: 'PATCH', body })
        : await api('/api/sync/tasks', { method: 'POST', body });
      toast(task ? '已保存同步任务' : '已创建同步任务');
      // 先用保存接口返回的清单刷新（GET 失败也不至于让用户看不到刚建的任务）
      if (saved && Array.isArray(saved.tasks)) state.syncTasks = saved.tasks;
      state.syncError = '';
      closeModal(null);
      refreshSyncView();
      await loadSync();
      refreshSyncView();
    } catch (err) {
      const hint = err.code === 'OUT_OF_SCOPE' ? '（只能选数据盘/已授权目录）' : '';
      const code = err.code ? ` [${err.code}]` : '';
      toast(`保存失败：${err.message || err}${code}${hint}`, 'error');
    }
  }

  async function previewSyncTask(id) {
    const task = (state.syncTasks || []).find((item) => item.id === id);
    try {
      toast('正在对比差异…');
      const plan = await api(`/api/sync/tasks/${encodeURIComponent(id)}/preview`, { method: 'POST' });
      state.syncPlan = { ...plan, taskName: task ? task.settings.name : '' };
      refreshSyncView();
    } catch (err) {
      toast(`预览失败：${err.message}`, 'error');
    }
  }

  async function runSyncTask(id) {
    try {
      await api(`/api/sync/tasks/${encodeURIComponent(id)}/run`, { method: 'POST', body: { dryRun: false } });
      toast('已开始同步');
      await loadSync();
      refreshSyncView();
      startSyncPolling();
    } catch (err) {
      toast(`启动失败：${err.message}`, 'error');
    }
  }

  async function pauseSyncTask(id) {
    try {
      const res = await api(`/api/sync/tasks/${encodeURIComponent(id)}/pause`, { method: 'POST' });
      if (res && res.task) {
        const list = state.syncTasks || [];
        state.syncTasks = list.map((item) => (item.id === id ? res.task : item));
      }
      toast('已暂停，已同步的文件不会重做');
      refreshSyncView();
      await loadSync();
      refreshSyncView();
    } catch (err) {
      toast(`暂停失败：${err.message}`, 'error');
    }
  }

  async function resumeSyncTask(id) {
    try {
      const res = await api(`/api/sync/tasks/${encodeURIComponent(id)}/resume`, { method: 'POST' });
      if (res && res.task) {
        const list = state.syncTasks || [];
        state.syncTasks = list.map((item) => (item.id === id ? res.task : item));
      }
      toast('已继续同步');
      refreshSyncView();
      startSyncPolling();
      await loadSync();
      refreshSyncView();
    } catch (err) {
      toast(`继续失败：${err.message}`, 'error');
    }
  }

  async function cancelSyncTask(id) {
    try {
      await api(`/api/sync/tasks/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
      toast('已请求取消');
      await loadSync();
      refreshSyncView();
    } catch (err) {
      toast(`取消失败：${err.message}`, 'error');
    }
  }

  async function removeSyncTask(id) {
    const ok = await confirmDialog('删除同步任务', '只删除任务和同步记录，不会删除本地或网盘上的文件。继续吗？');
    if (!ok) return;
    try {
      await api(`/api/sync/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast('已删除任务');
      await loadSync();
      refreshSyncView();
    } catch (err) {
      toast(`删除失败：${err.message}`, 'error');
    }
  }

  async function pickCloudDir(startCid = '0', options = {}) {
    const title = options.title || '选择要同步的网盘目录';
    const okText = options.okText || '同步这个目录';
    const hint = options.hint || '';
    return new Promise((resolve) => {
      const trail = [];
      let current = String(startCid || '0');
      const box = openModal(`
        <header><h2>${esc(title)}</h2><button class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
        <div class="body">
          ${hint ? `<div class="hint" style="margin-bottom:8px">${esc(hint)}</div>` : ''}
          <div class="dirbar">
            <button class="btn small" id="spUp">上一级</button>
            <span class="dirpath" id="spPath">全部文件</span>
          </div>
          <div class="dirlist" id="spList"><div class="empty">加载中…</div></div>
        </div>
        <footer>
          <button type="button" class="btn" data-close>取消</button>
          <button type="button" class="btn primary" id="spOk">${esc(okText)}</button>
        </footer>
      `);
      modalResolve = resolve;

      const paintTrail = () => {
        $('#spPath', box).textContent = trail.length ? trail.map((item) => item.name).join(' / ') : '全部文件';
        $('#spUp', box).disabled = trail.length === 0;
      };

      const load = async (cid) => {
        try {
          const page = await api(`/api/index/tree?cid=${encodeURIComponent(cid)}&limit=500`);
          current = cid;
          const dirs = (page.files || []).filter((file) => file.isDir);
          const list = $('#spList', box);
          list.innerHTML = dirs.length
            ? dirs.map((dir) => `<button class="dir-row" data-cid="${esc(dir.id)}">${esc(dir.name)}</button>`).join('')
            : '<div class="empty">这个目录下没有子目录。</div>';
          paintTrail();
        } catch (err) {
          $('#spList', box).innerHTML = `<div class="empty">${esc(err.message)}</div>`;
        }
      };

      $('#spList', box).addEventListener('click', (event) => {
        const row = event.target.closest('[data-cid]');
        if (!row) return;
        trail.push({ id: current, name: row.textContent });
        load(row.dataset.cid);
      });
      $('#spUp', box).addEventListener('click', () => {
        const parent = trail.pop();
        load(parent ? parent.id : '0');
      });
      $('#spOk', box).addEventListener('click', () => {
        const path = trail.length ? trail.map((item) => item.name).join('/') : '全部文件';
        closeModal({ cid: current, path });
      });
      load(current);
    });
  }

  // 同步页的按钮用文档级委托：任务表每次轮询都会重绘，绑在行上会丢。
  document.addEventListener('click', (event) => {
    const openNew = event.target.closest('#syncNew');
    if (openNew) {
      openSyncEditor(null);
      return;
    }
    const preview = event.target.closest('[data-sync-preview]');
    if (preview) {
      previewSyncTask(preview.dataset.syncPreview);
      return;
    }
    const run = event.target.closest('[data-sync-run]');
    if (run) {
      runSyncTask(run.dataset.syncRun);
      return;
    }
    const pause = event.target.closest('[data-sync-pause]');
    if (pause) {
      pauseSyncTask(pause.dataset.syncPause);
      return;
    }
    const resume = event.target.closest('[data-sync-resume]');
    if (resume) {
      resumeSyncTask(resume.dataset.syncResume);
      return;
    }
    const cancel = event.target.closest('[data-sync-cancel]');
    if (cancel) {
      cancelSyncTask(cancel.dataset.syncCancel);
      return;
    }
    const edit = event.target.closest('[data-sync-edit]');
    if (edit) {
      const task = (state.syncTasks || []).find((item) => item.id === edit.dataset.syncEdit);
      if (task) openSyncEditor(task);
      return;
    }
    const remove = event.target.closest('[data-sync-remove]');
    if (remove) {
      removeSyncTask(remove.dataset.syncRemove);
    }
  });

  function render() {
    renderCrumbs();
    renderToolbar();
    if (state.view === 'home') renderHome();
    else if (state.view === 'files') renderFiles();
    else if (state.view === 'offline') renderOffline();
    else if (state.view === 'downloads') renderDownloads();
    else if (state.view === 'share') renderShare();
    else if (state.view === 'junk') renderJunk();
    else if (state.view === 'playback') renderPlayback();
    else if (state.view === 'play302') renderPlay302();
    else if (state.view === 'sync') renderSync();
    else if (state.view === 'organize') renderOrganize();
    else if (state.view === 'settings') renderSettings();
    const activeTabs = { home: 'home', files: 'files', offline: 'offline', downloads: 'downloads' };
    $$('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
    $$('#tabBar button').forEach((b) => {
      const view = b.dataset.view;
      b.classList.toggle('active', Boolean(view) && (view === state.view || (view === activeTabs[state.view])));
    });
  }

  // --------------------------------------------------------------- download

  /**
   * 下载前确定目标目录：
   * 之前选过就直接沿用（省得每次弹系统选择器），没选过才弹。
   * 沿用的目录如果已经失去授权（换账号、在系统里撤销），后端会回 403，
   * 调用方再弹一次选择器重新授权即可。
   */
  async function pickDirForDownload(fallback) {
    const remembered = savedDownloadDir();
    if (remembered) return remembered;
    return pickDownloadDir(fallback || (state.downloadStatus || {}).dir || '');
  }

  function isScopeError(err) {
    return Boolean(err) && (err.status === 403 || err.code === 'OUT_OF_SCOPE' || err.code === 'NOT_AUTHORIZED');
  }

  /** 把一个或多个目标（文件或文件夹）交给后端下载队列，dir 由调用方先选好。 */
  async function postNasDownload(target, dir, options = {}) {
    return api('/api/nas/download', {
      method: 'POST',
      body: {
        id: target.pickCode ? '' : String(target.id || ''),
        pickCode: target.pickCode || '',
        name: target.name,
        size: target.size,
        dir,
        // 批量下载时按网盘原结构落盘，单个文件保持「直接放到选择的目录」。
        cwd: String(state.cid || '0'),
        keepPath: Boolean(options.keepPath),
      },
    });
  }

  /**
   * 下载到 NAS：把文件交给后端的下载队列落盘（带进度、可断点续传），
   * 浏览器不再参与传输 —— 程序跑在 NAS 上，文件就该落在 NAS 里。
   */
  async function nasDownload(file) {
    if (!file) return;
    if (file.isDir) {
      // 文件夹：交给批量下载，由后端展开成里面的文件。
      return downloadMany([downloadTarget(file)].filter(Boolean));
    }
    if (!file.pickCode && (!file.id || file.id === '0')) {
      return toast('这个条目缺少文件 id，刷新目录后重试', 'error');
    }
    let dir = await pickDirForDownload((state.downloadStatus || {}).dir || '');
    if (dir === null) return;
    try {
      try {
        await postNasDownload(file, dir);
      } catch (err) {
        if (!isScopeError(err)) throw err;
        // 记住的目录没有授权了：让别人重新选一次，再重试。
        const again = await pickDownloadDir(dir);
        if (again === null) return;
        dir = again;
        await postNasDownload(file, dir);
      }
      toast(`已加入 NAS 下载：${file.name}`, 'ok');
      state.view = 'downloads';
      render();
      loadDownloads();
      startDownloadPolling();
    } catch (err) {
      handleError(err);
    }
  }

  function downloadTarget(file) {
    // 文件夹也能下载：后端会把里面的文件展开成任务，目录结构照原样建在 NAS 上。
    if (!file) return null;
    if (!file.id || String(file.id) === '0') return null;
    if (file.isDir) return { id: String(file.id), name: file.name, size: 0, isDir: true };
    if (file.pickCode) return { pickCode: file.pickCode, name: file.name, size: file.size };
    return { id: String(file.id), name: file.name, size: file.size };
  }

  async function downloadMany(targets) {
    const seen = new Set();
    const list = [];
    for (const target of targets || []) {
      if (!target) continue;
      const key = target.pickCode ? `p:${target.pickCode}` : `i:${target.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(target);
    }
    if (!list.length) return toast('没有可下载的文件', 'error');
    const folderCount = list.filter((t) => t.isDir).length;
    if (!folderCount && list.length > 20) return toast('一次最多 20 个文件，请分批操作', 'error');
    let dir = await pickDirForDownload((state.downloadStatus || {}).dir || '');
    if (dir === null) return;
    let ok = 0;
    let files = 0;
    let truncated = false;
    for (const target of list) {
      try {
        const result = await postNasDownload(target, dir, { keepPath: true });
        ok += 1;
        files += Number(result && result.added) || (target.isDir ? 0 : 1);
        truncated = truncated || Boolean(result && result.truncated);
      } catch (err) {
        if (isScopeError(err) && ok === 0) {
          // 记住的目录失效：重新选一次，后面的文件都用新目录。
          const again = await pickDownloadDir(dir);
          if (again === null) return;
          dir = again;
          try {
            const result = await postNasDownload(target, dir, { keepPath: true });
            ok += 1;
            files += Number(result && result.added) || (target.isDir ? 0 : 1);
            truncated = truncated || Boolean(result && result.truncated);
            continue;
          } catch (retryErr) {
            handleError(retryErr);
            break;
          }
        }
        handleError(err);
        break;
      }
    }
    if (!ok) return;
    toast(files > 1 ? `已加入 ${files} 个下载任务` : '已加入 NAS 下载', 'ok');
    if (truncated) toast('文件夹太大，只加入了前 500 个文件，建议进入子目录分批下载', 'error');
    state.view = 'downloads';
    render();
    loadDownloads();
    startDownloadPolling();
  }

  // ---------------------------------------------------------------- actions

  function selectedIds() {
    return Array.from(state.selection);
  }

  async function removeSelected() {
    const ids = selectedIds();
    if (!ids.length) return;
    if (!(await confirmDialog('删除文件', `确定把选中的 ${ids.length} 个文件移到回收站吗？`))) return;
    try {
      await api('/api/remove', { method: 'POST', body: { ids } });
      toast('已移到回收站', 'ok');
      refreshCurrent();
    } catch (err) {
      handleError(err);
    }
  }

  async function renameSelected() {
    const ids = selectedIds();
    if (ids.length !== 1) return toast('请选择单个文件重命名', 'error');
    const file = currentFiles().find((f) => f.id === ids[0]);
    const name = await askText({ title: '重命名', label: '新名称', value: file ? file.name : '', confirmText: '保存' });
    if (name === null) return;
    if (!name.trim()) return toast('名称不能为空', 'error');
    try {
      await api('/api/rename', { method: 'POST', body: { id: ids[0], name: name.trim() } });
      toast('已重命名', 'ok');
      refreshCurrent();
    } catch (err) {
      handleError(err);
    }
  }

  async function moveSelected(isCopy) {
    const ids = selectedIds();
    if (!ids.length) return;
    const pid = await askText({
      title: isCopy ? '复制到' : '移动到',
      label: '目标文件夹 ID（0 = 根目录）',
      value: '0',
      confirmText: isCopy ? '复制' : '移动',
    });
    if (pid === null) return;
    const target = pid.trim();
    if (!/^\d+$/.test(target)) return toast('目标文件夹 ID 必须是数字', 'error');
    try {
      await api(isCopy ? '/api/copy' : '/api/move', { method: 'POST', body: { ids, pid: target } });
      toast(isCopy ? '已复制' : '已移动', 'ok');
      if (!isCopy) refreshCurrent();
    } catch (err) {
      handleError(err);
    }
  }

  async function starSelected() {
    const ids = selectedIds();
    if (!ids.length) return;
    try {
      for (const id of ids.slice(0, 20)) {
        await api('/api/star', { method: 'POST', body: { id, star: true } });
      }
      toast('已加星标', 'ok');
      refreshCurrent();
    } catch (err) {
      handleError(err);
    }
  }

  async function showInfo() {
    const ids = selectedIds();
    const files = currentFiles().filter((f) => ids.includes(f.id));
    if (!files.length) return;
    const rows = files
      .map((f) => `
        <tr><td>${esc(f.name)}</td><td class="small muted">${fmtSize(f.size)}</td><td class="small muted">${f.pickCode ? 'pickcode ' + esc(f.pickCode) : '文件夹'}</td></tr>`)
      .join('');
    const box = openModal(`
      <header><h2>文件详情</h2><button class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
      <div class="body"><table class="file-table"><tbody>${rows}</tbody></table></div>
      <footer><button class="btn" data-close>关闭</button></footer>`);
    $$('[data-close]', box).forEach((b) => b.addEventListener('click', () => closeModal()));
  }

  async function mkdir() {
    const name = await askText({ title: '新建文件夹', label: '文件夹名称', confirmText: '创建' });
    if (name === null) return;
    if (!name.trim()) return toast('名称不能为空', 'error');
    try {
      await api('/api/mkdir', { method: 'POST', body: { pid: state.cid, name: name.trim() } });
      toast('已创建', 'ok');
      refreshCurrent();
    } catch (err) {
      handleError(err);
    }
  }

  // ---------------------------------------------------------------- upload

  const UPLOAD_CONCURRENCY = 2;
  const uploadQueue = [];
  let uploadRunning = 0;
  let uploadRefreshTimer = null;

  function enqueueUpload(file, dirId) {
    uploadQueue.push({ file, dirId });
    pumpUploads();
  }

  function pumpUploads() {
    while (uploadRunning < UPLOAD_CONCURRENCY && uploadQueue.length) {
      const job = uploadQueue.shift();
      uploadRunning++;
      uploadSingle(job.file, job.dirId)
        .catch(() => {})
        .finally(() => {
          uploadRunning--;
          pumpUploads();
          if (!uploadRunning && !uploadQueue.length) scheduleUploadRefresh();
        });
    }
    updateUploadBadge();
  }

  function updateUploadBadge() {
    const waiting = uploadQueue.length + uploadRunning;
    const el = $('#uploadBadge');
    if (!el) return;
    el.textContent = waiting ? `上传中 ${uploadRunning} · 排队 ${uploadQueue.length}` : '';
    el.hidden = waiting === 0;
  }

  function scheduleUploadRefresh() {
    if (uploadRefreshTimer) clearTimeout(uploadRefreshTimer);
    uploadRefreshTimer = setTimeout(() => {
      uploadRefreshTimer = null;
      if (state.view === 'files') refreshCurrent();
    }, 600);
  }

  function uploadFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const dirId = state.cid;
    toast(`已加入上传队列：${files.length} 个文件`);
    for (const file of files) enqueueUpload(file, dirId);
  }

  function uploadSingle(file, dirId) {
    return new Promise((resolve) => {
      const item = document.createElement('div');
      item.className = 'upload-item';
      item.innerHTML = `
        <div class="row"><span class="name">${esc(file.name)}</span><span class="pct">0%</span></div>
        <div class="progress"><span style="width:0%"></span></div>`;
      $('#uploads').appendChild(item);
      const bar = $('.progress span', item);
      const pct = $('.pct', item);
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        item.remove();
        updateUploadBadge();
        resolve();
      };

      const xhr = new XMLHttpRequest();
      xhr.open('PUT', `${ROOT}api/upload?name=${enc(file.name)}&dirId=${enc(dirId)}`);
      xhr.setRequestHeader('X-Requested-With', '115drive');
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        const p = Math.round((e.loaded / e.total) * 100);
        bar.style.width = `${p}%`;
        pct.textContent = `${p}%`;
      };
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
        if (xhr.status >= 200 && xhr.status < 300 && !data.error) {
          bar.style.width = '100%';
          pct.textContent = data.rapid ? '秒传' : '完成';
          toast(`${file.name} 上传完成${data.rapid ? '（秒传）' : ''}`, 'ok');
          setTimeout(finish, 600);
          return;
        }
        pct.textContent = '失败';
        if (data.needLogin) showLogin();
        else toast(`${file.name} 上传失败：${data.error || `HTTP ${xhr.status}`}`, 'error');
        finish();
      };
      xhr.onerror = () => {
        pct.textContent = '失败';
        toast(`${file.name} 上传失败（网络错误）`, 'error');
        finish();
      };
      xhr.onabort = () => {
        pct.textContent = '已取消';
        finish();
      };
      xhr.ontimeout = () => {
        pct.textContent = '超时';
        toast(`${file.name} 上传超时`, 'error');
        finish();
      };
      xhr.send(file);
    });
  }

  // ------------------------------------------------------------------ shell

  function bindShell() {
    // 缓存目录只有「数据位置」卡片一个入口（#strgCachePick），这里统一委派。
    document.addEventListener('click', (event) => {
      const btn = event.target.closest('#strgCachePick');
      if (!btn) return;
      event.preventDefault();
      pickCacheDir();
    });
    if (state.shellBound) return; // 重新登录会再次 boot()，这里必须幂等
    state.shellBound = true;
    bindOrganizeEvents();


    $('#nav').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-view]');
      if (!btn) return;
      closeDrawer();
      gotoView(btn.dataset.view);
    });

    const tabBar = $('#tabBar');
    if (tabBar) {
      tabBar.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        if (btn.dataset.more) {
          openDrawer();
          return;
        }
        if (btn.dataset.view) {
          closeDrawer();
          gotoView(btn.dataset.view);
        }
      });
    }
    const menuBtn = $('#menuBtn');
    if (menuBtn) menuBtn.addEventListener('click', () => {
      const sidebar = $('#sidebar');
      if (sidebar && sidebar.classList.contains('open')) closeDrawer();
      else openDrawer();
    });
    const navMask = $('#navMask');
    if (navMask) navMask.addEventListener('click', closeDrawer);
    const themeBtn = $('#themeBtn');
    if (themeBtn) themeBtn.addEventListener('click', toggleTheme);
    document.addEventListener('click', (e) => {
      const choice = e.target.closest('[data-theme-choice]');
      if (choice) {
        setThemePref(choice.dataset.themeChoice);
        closeThemePop();
        return;
      }
      if (e.target.closest('#themeBtn')) return;
      if (!e.target.closest('.theme-wrap')) closeThemePop();
    });
    const searchToggle = $('#searchToggle');
    if (searchToggle) {
      searchToggle.addEventListener('click', () => {
        const topbar = $('.topbar');
        if (!topbar) return;
        const open = topbar.classList.toggle('search-open');
        if (open) {
          const input = $('#searchInput');
          if (input) setTimeout(() => input.focus(), 30);
        }
      });
    }

    // STRM 媒体库页：操作与表单统一事件委派（顶栏运行面板会按需局部重绘）
    $('#content').addEventListener('click', (e) => {
      if (!e.target.closest('.strm-page')) return;
      const el = e.target.closest('#strmSave,#strmDiscard,#strmScan,#strmPreview,#strmCancel,#strmRebuild,#strmRotate,#strmPick,#strmScopePick,#strmScopeClear,#strmMoreBtn,#strmFiltersToggle,[data-scope-remove]');
      if (!el) return;
      if (el.id === 'strmSave') return saveStrmSettings();
      if (el.id === 'strmDiscard') return discardStrmChanges();
      if (el.id === 'strmScan') return startStrm(false, 'incremental');
      if (el.id === 'strmPreview') return previewStrm();
      if (el.id === 'strmCancel') return cancelStrm();
      if (el.id === 'strmRebuild') {
        const menu = $('#strmMoreMenu');
        if (menu) menu.hidden = true;
        return rebuildStrm();
      }
      if (el.id === 'strmRotate') return rotateStrm();
      if (el.id === 'strmPick') return pickStrmDir();
      if (el.id === 'strmScopePick') return pickStrmScope();
      if (el.id === 'strmScopeClear') return clearStrmScope();
      if (el.id === 'strmMoreBtn') {
        const menu = $('#strmMoreMenu');
        if (!menu) return;
        menu.hidden = !menu.hidden;
        el.setAttribute('aria-expanded', String(!menu.hidden));
        return;
      }
      if (el.id === 'strmFiltersToggle') {
        state.strmFiltersOpen = !state.strmFiltersOpen;
        const card = $('#strmFiltersCard');
        const body = $('#strmFiltersBody');
        if (card) card.classList.toggle('open', state.strmFiltersOpen);
        if (body) body.hidden = !state.strmFiltersOpen;
        el.setAttribute('aria-expanded', String(state.strmFiltersOpen));
        return;
      }
      if (el.hasAttribute('data-scope-remove')) return removeStrmScope(el.getAttribute('data-scope-remove'));
    });

    document.addEventListener('click', (e) => {
      if (e.target.closest('#strmMoreBtn') || e.target.closest('#strmMoreMenu')) return;
      const menu = $('#strmMoreMenu');
      if (menu && !menu.hidden) {
        menu.hidden = true;
        const btn = $('#strmMoreBtn');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      }
    });

    $('#content').addEventListener('input', (e) => {
      if (e.target.closest('.strm-page') && e.target.matches('input')) onStrmFormChange();
    });
    $('#content').addEventListener('change', (e) => {
      if (e.target.closest('.strm-page') && e.target.matches('input')) onStrmFormChange();
    });

    // 302 播放页：统一事件委派（复制、链路折叠、高级参数折叠、保存/放弃）
    $('#content').addEventListener('click', (e) => {
      if (!e.target.closest('.play-page')) return;
      const copyEl = e.target.closest('[data-copy]');
      if (copyEl) {
        if (copyEl.disabled) return;
        return copyToClipboard(copyEl.getAttribute('data-copy'));
      }
      const el = e.target.closest('#playSaveAll,#playDiscard,#playChainToggle,#playAdvToggle');
      if (!el) return;
      if (el.id === 'playSaveAll') return savePlay302All();
      if (el.id === 'playDiscard') return discardPlay302Changes();
      if (el.id === 'playChainToggle') {
        state.playChainOpen = !state.playChainOpen;
        const box = $('#playChainBox');
        if (box) box.hidden = !state.playChainOpen;
        el.setAttribute('aria-expanded', String(state.playChainOpen));
        return;
      }
      if (el.id === 'playAdvToggle') {
        state.playAdvOpen = !state.playAdvOpen;
        const card = $('#playAdvCard');
        const body = $('#playAdvBody');
        if (card) card.classList.toggle('open', state.playAdvOpen);
        if (body) body.hidden = !state.playAdvOpen;
        el.setAttribute('aria-expanded', String(state.playAdvOpen));
      }
    });
    $('#content').addEventListener('input', (e) => {
      if (e.target.closest('.play-page') && e.target.matches('input')) onPlayFormChange();
    });
    $('#content').addEventListener('change', (e) => {
      if (e.target.closest('.play-page') && e.target.matches('input')) onPlayFormChange();
    });

    // 页面内的“去 302 播放 / 去 STRM 媒体库”入口，不整页刷新。
    $('#content').addEventListener('click', (e) => {
      const go = e.target.closest('[data-go]');
      if (!go) return;
      e.preventDefault();
      gotoView(go.dataset.go);
    });

    // 首页卡片上的快捷入口
    $('#content').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-home]');
      if (!btn) return;
      const action = btn.dataset.home;
      if (action === 'upload') {
        gotoView('files');
        setTimeout(() => $('#filePicker').click(), 60);
        return;
      }
      if (action === 'index') {
        gotoView('settings');
        setTimeout(() => {
          const card = $('#indexBuild');
          if (card && card.scrollIntoView) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }, 60);
        return;
      }
      gotoView(action);
    });

    $('#toolbar').addEventListener('click', (e) => {
      const crumb = e.target.closest('[data-cid]');
      if (crumb) {
        loadFiles(crumb.dataset.cid);
        return;
      }
      if (e.target.closest('[data-root]')) {
        loadFiles('0');
        return;
      }
      const viewBtn = e.target.closest('[data-files-view]');
      if (viewBtn) {
        const next = viewBtn.dataset.filesView === 'grid' ? 'grid' : 'list';
        if (state.filesView !== next) {
          state.filesView = next;
          try { localStorage.setItem('driveFilesView', next); } catch {}
          renderToolbar();
          renderFiles();
        }
        return;
      }
      const action = e.target.closest('[data-action]');
      if (!action) return;
      const name = action.dataset.action;
      if (name === 'upload') $('#filePicker').click();
      else if (name === 'mkdir') mkdir();
      else if (name === 'refresh') refreshCurrent();
      else if (name === 'verify') verifyDir();
      else if (name === 'remove') removeSelected();
      else if (name === 'rename') renameSelected();
      else if (name === 'move') moveSelected(false);
      else if (name === 'copy') moveSelected(true);
      else if (name === 'star') starSelected();
      else if (name === 'info') showInfo();
      else if (name === 'clear-selection') {
        state.selection.clear();
        renderToolbar();
        renderFiles();
      } else if (name === 'download') {
        const ids = new Set(selectedIds());
        // 勾选的文件夹同样可以下载：后端会把它展开成里面的文件。
        const targets = currentFiles()
          .filter((f) => ids.has(f.id))
          .map(downloadTarget)
          .filter(Boolean);
        if (!targets.length) return toast('请先勾选要下载的文件或文件夹', 'error');
        downloadMany(targets);
      }
    });

    $('#toolbar').addEventListener('change', (e) => {
      if (e.target && e.target.id === 'fileSort') {
        const [key, dir] = String(e.target.value || '').split(':');
        if (!key) return;
        state.order = key;
        state.asc = dir !== 'desc';
        state.selection.clear();
        if (state.search) doSearch(state.search);
        else loadFiles(state.cid);
        return;
      }
      if (e.target && e.target.id === 'selectAllGrid') {
        const checked = e.target.checked;
        state.selection.clear();
        if (checked) currentFiles().forEach((f) => state.selection.add(f.id));
        $$('#content [data-id]').forEach((row) => {
          row.classList.toggle('selected', checked);
          const box = $('[data-select]', row);
          if (box) box.checked = checked;
        });
        syncSelectAll();
        renderToolbar();
      }
    });

    $('#content').addEventListener('click', (e) => {
      const sortCell = e.target.closest('th[data-sort]');
      if (sortCell) {
        const key = sortCell.dataset.sort;
        // 点同一列翻转方向；换列时名称默认升序、大小/时间默认降序（符合直觉）。
        state.asc = state.order === key ? !state.asc : key === 'file_name';
        state.order = key;
        state.selection.clear();
        if (state.search) doSearch(state.search);
        else loadFiles(state.cid);
        return;
      }
      if (e.target.closest('[data-more]')) {
        loadMore();
        return;
      }
      const offlineFilterBtn = e.target.closest('[data-offline-filter]');
      if (offlineFilterBtn) {
        state.offlineFilter = offlineFilterBtn.dataset.offlineFilter || 'all';
        loadOffline();
        return;
      }
      const row = e.target.closest('[data-id]');
      if (e.target.matches('[data-select]') && row) {
        const id = row.dataset.id;
        if (e.target.checked) state.selection.add(id);
        else state.selection.delete(id);
        row.classList.toggle('selected', e.target.checked);
        syncSelectAll();
        renderToolbar();
        return;
      }
      if (e.target.id === 'selectAll' || e.target.id === 'selectAllGrid') {
        const checked = e.target.checked;
        state.selection.clear();
        if (checked) currentFiles().forEach((f) => state.selection.add(f.id));
        $$('#content [data-id]').forEach((item) => {
          item.classList.toggle('selected', checked);
          const box = $('[data-select]', item);
          if (box) box.checked = checked;
        });
        syncSelectAll();
        renderToolbar();
        return;
      }
      if (e.target.closest('[data-play-file]') && row) {
        const fileId = e.target.closest('[data-play-file]').dataset.playFile;
        api(`/api/strm/play-url?fileId=${enc(fileId)}`)
          .then((data) => {
            if (data && data.url) window.open(data.url, '_blank', 'noopener');
            else toast('没有拿到播放地址', 'error');
          })
          .catch(handleError);
        return;
      }
      if (e.target.matches('[data-nas]') && row) {
        const file = currentFiles().find((f) => f.id === row.dataset.id);
        nasDownload(file);
        return;
      }
      if (e.target.closest('[data-open]') && row) {
        const file = currentFiles().find((f) => f.id === row.dataset.id);
        if (file && file.isDir) loadFiles(file.id);
        return;
      }
      // 点名称区域：文件夹进入，文件不做任何事（文件只能点行尾按钮）。
      if (e.target.closest('td.name') && row) {
        if (e.target.closest('button')) return;
        const file = currentFiles().find((f) => f.id === row.dataset.id);
        if (file && file.isDir) loadFiles(file.id);
        return;
      }
      const dlCopyEl = e.target.closest('[data-dl-copy]');
      if (dlCopyEl) {
        const val = dlCopyEl.getAttribute('data-dl-copy') || '';
        if (val && val !== '-') copyToClipboard(val);
        return;
      }
      const dlGotoEl = e.target.closest('[data-dl-goto]');
      if (dlGotoEl) {
        if (dlGotoEl.dataset.dlGoto === 'download') state.settingsTab = 'download';
        gotoView('settings');
        return;
      }
      const dlOpenEl = e.target.closest('[data-dl-open]');
      if (dlOpenEl) {
        openDownloadDir(dlOpenEl.dataset.dlOpen || '');
        return;
      }
      const dlDiagEl = e.target.closest('[data-dl-diag]');
      if (dlDiagEl) {
        const pickCode = dlDiagEl.dataset.dlDiag;
        api(`/api/debug/download/${enc(pickCode)}`)
          .then((r) => {
            const lines = [
              `换链：${r.linkOk ? '成功（' + r.via + '）' : '失败'}`,
              r.linkError ? `换链错误：${r.linkError}` : '',
              r.appLinkError ? `备用接口：${r.appLinkError}` : '',
              r.host ? `直链域名：${r.host}` : '',
              r.status ? `CDN 响应：HTTP ${r.status}` : '',
              r.error ? `网络错误：${r.error}` : '',
              r.headers && r.headers['content-type'] ? `类型：${r.headers['content-type']}` : '',
              r.snippet ? `正文：${r.snippet.slice(0, 160)}` : '',
            ].filter(Boolean);
            openModal(`
              <header><h2>下载诊断</h2><button type="button" class="btn ghost" data-close title="关闭" aria-label="关闭">${icon('x')}</button></header>
              <div class="body"><pre class="small" style="white-space:pre-wrap;word-break:break-all;margin:0">${esc(lines.join('\n'))}</pre></div>
              <footer><button type="button" class="btn primary" data-close>知道了</button></footer>`);
          })
          .catch(handleError);
        return;
      }
      if (e.target.closest('[data-dl-tab]')) {
        const tab = e.target.closest('[data-dl-tab]').dataset.dlTab;
        if (DL_GROUPS[tab]) {
          state.dlFilter = tab;
          renderDownloads();
        }
        return;
      }
      if (e.target.closest('[data-dl-cancel]')) {
        const id = e.target.closest('[data-dl-cancel]').dataset.dlCancel;
        api(`/api/nas/downloads/${enc(id)}/cancel`, { method: 'POST' })
          .then(() => { toast('已取消', 'ok'); loadDownloads(); })
          .catch(handleError);
        return;
      }
      if (e.target.closest('[data-dl-retry]')) {
        const id = e.target.closest('[data-dl-retry]').dataset.dlRetry;
        api(`/api/nas/downloads/${enc(id)}/retry`, { method: 'POST' })
          .then(() => { toast('已继续下载', 'ok'); loadDownloads(); })
          .catch(handleError);
        return;
      }
      if (e.target.closest('[data-dl-relogin]')) {
        toast('请退出登录后重新扫码 / 粘贴 Cookie，之前中断的任务会自动续传', 'info');
        showLogin();
        return;
      }
      if (e.target.closest('[data-dl-transfer]')) {
        const transferBtn = e.target.closest('[data-dl-transfer]');
        const id = transferBtn.dataset.dlTransfer;
        transferBtn.disabled = true;
        api('/api/accounts/transfer', { method: 'POST', body: { taskId: id } })
          .then((data) => {
            toast('已提交秒传：辅助账号建好记录后会用辅助账号接着下（已下载的部分续传）', 'ok');
            if (data && data.transfer) state.transfers = data.transfer;
            loadDownloads();
            // 转存失败以前只写在批次里，界面上看不出来；这里盯 25 秒，把结果显示出来。
            watchTransfer(id);
          })
          .catch((err) => {
            transferBtn.disabled = false;
            toast(err.message, 'err');
          });
        return;
      }
      if (e.target.closest('[data-dl-remove]')) {
        const id = e.target.closest('[data-dl-remove]').dataset.dlRemove;
        api(`/api/nas/downloads/${enc(id)}`, { method: 'DELETE' })
          .then(() => { toast('已删除任务', 'ok'); loadDownloads(); })
          .catch(handleError);
        return;
      }
      if (e.target.closest('[data-dl-dir]')) {
        pickDownloadDir((state.downloadStatus || {}).dir || '').then((dir) => {
          if (dir === null) return;
          api('/api/nas/settings', { method: 'POST', body: { dir } })
            .then(() => { toast('保存目录已更新', 'ok'); loadDownloads(); })
            .catch(handleError);
        });
        return;
      }
      if (e.target.closest('[data-dl-sweep]')) {
        api('/api/nas/downloads/reconcile', { method: 'POST' })
          .then((data) => {
            const moved = Number(data.moved) || 0;
            const failed = Number(data.failed) || 0;
            toast(
              moved || failed ? `已整理 ${moved} 个文件${failed ? `，${failed} 个失败（详见日志）` : ''}` : '缓存目录里没有需要整理的文件',
              moved || failed ? 'ok' : 'info',
            );
            loadDownloads();
          })
          .catch(handleError);
        return;
      }
      if (e.target.closest('[data-dl-clear]')) {
        api('/api/nas/downloads/clear', { method: 'POST' })
          .then((data) => { toast(`已清理 ${data.removed || 0} 个任务`, 'ok'); loadDownloads(); })
          .catch(handleError);
        return;
      }
      if (e.target.matches('[data-offline-del]')) {
        const hash = e.target.dataset.offlineDel;
        api('/api/offline/delete', { method: 'POST', body: { hashes: [hash] } })
          .then(() => { toast('已删除', 'ok'); loadOffline(); })
          .catch(handleError);
      }
    });

    $('#filePicker').addEventListener('change', (e) => {
      uploadFiles(e.target.files);
      e.target.value = '';
    });

    // 双击：只用于进入文件夹；文件不响应双击（避免误触下载，文件用行尾按钮）。
    $('#content').addEventListener('dblclick', (e) => {
      if (e.target.closest('input,button,[data-select]')) return;
      const row = e.target.closest('[data-id]');
      if (!row) return;
      const file = currentFiles().find((f) => f.id === row.dataset.id);
      if (file && file.isDir) loadFiles(file.id);
    });

    const doSearchInput = () => doSearch($('#searchInput').value.trim());
    $('#searchBtn').addEventListener('click', doSearchInput);
    $('#searchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearchInput(); });
    $('#refreshBtn').addEventListener('click', refreshView);

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const mask = $('#modalMask');
      if (!mask || !mask.classList.contains('open')) return;
      // 在输入框里按 Esc 不关闭对话框，避免误丢输入
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      closeModal();
    });
    $('#modalMask').addEventListener('click', (e) => {
      if (e.target.id === 'modalMask') closeModal();
    });

    // drag & drop upload
    const content = $('#content');
    content.addEventListener('dragover', (e) => { e.preventDefault(); });
    content.addEventListener('drop', (e) => {
      e.preventDefault();
      if (state.view !== 'files') return;
      if (e.dataTransfer && e.dataTransfer.files) uploadFiles(e.dataTransfer.files);
    });
  }

  bindLogin();
  boot();
})();
