'use strict';

// 传输量统计：下载/上传的今日与累计字节数，按天自动滚动。
// 只记成功落盘/成功上传的字节，避免把失败重试算进去。

const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

function dayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

class TransferStats {
  constructor({ file, onError } = {}) {
    this.file = file || '';
    this.onError = onError || ((err) => console.error('[115drive] stats:', err && err.message ? err.message : err));
    this.day = dayKey();
    this.download = { today: 0, total: 0 };
    this.upload = { today: 0, total: 0 };
    // 最近若干天的每日流量（首页 7 天趋势图用）：{ 'YYYY-MM-DD': { download, upload } }
    this.history = {};
    this.loaded = false;
    this.saveTimer = null;
  }

  async load() {
    if (!this.file) {
      this.loaded = true;
      return this;
    }
    this.history = {};
    // 主文件读不出来时退到 .bak：升级/断电时宁可回到上一次快照，也不能从 0 开始。
    for (const file of [this.file, `${this.file}.bak`]) {
      try {
        const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
        this.day = typeof raw.day === 'string' ? raw.day : this.day;
        this.download = { today: num(raw.download && raw.download.today), total: num(raw.download && raw.download.total) };
        this.upload = { today: num(raw.upload && raw.upload.today), total: num(raw.upload && raw.upload.total) };
        this.history = {};
        const rawHistory = raw.history && typeof raw.history === 'object' ? raw.history : {};
        for (const [day, entry] of Object.entries(rawHistory)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !entry || typeof entry !== 'object') continue;
          this.history[day] = { download: num(entry.download), upload: num(entry.upload) };
        }
        break;
      } catch (err) {
        if (err.code !== 'ENOENT') this.onError(err);
      }
    }
    this.loaded = true;
    this.rollover();
    this.syncTodayHistory();
    return this;
  }

  rollover() {
    const today = dayKey();
    if (this.day !== today) {
      // 跨天前把前一天还记得的量留在 history 里，趋势图才不会缺昨天。
      const prev = this.history[this.day] || { download: 0, upload: 0 };
      prev.download = Math.max(num(prev.download), num(this.download.today));
      prev.upload = Math.max(num(prev.upload), num(this.upload.today));
      if (prev.download || prev.upload) this.history[this.day] = prev;
      this.day = today;
      this.download.today = 0;
      this.upload.today = 0;
      this.scheduleSave(0);
    }
  }

  syncTodayHistory() {
    const cur = this.history[this.day] || { download: 0, upload: 0 };
    cur.download = Math.max(num(cur.download), num(this.download.today));
    cur.upload = Math.max(num(cur.upload), num(this.upload.today));
    this.history[this.day] = cur;
    // 只保留最近 14 天，首页趋势取最近 7 天。
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 14);
    const minKey = dayKey(cutoff);
    for (const key of Object.keys(this.history)) if (key < minKey) delete this.history[key];
  }

  /** kind: 'download' | 'upload' */
  add(kind, bytes) {
    const size = num(bytes);
    if (!size) return this.snapshot();
    this.rollover();
    const bucket = kind === 'upload' ? this.upload : this.download;
    bucket.today += size;
    bucket.total += size;
    const entry = this.history[this.day] || { download: 0, upload: 0 };
    entry[kind === 'upload' ? 'upload' : 'download'] = num(entry[kind === 'upload' ? 'upload' : 'download']) + size;
    this.history[this.day] = entry;
    this.scheduleSave();
    return this.snapshot();
  }

  /** 最近 7 天（含今天），按日期升序。 */
  recentDays(count = 7) {
    const out = [];
    const now = new Date();
    for (let i = count - 1; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = dayKey(d);
      const entry = this.history[key] || { download: 0, upload: 0 };
      out.push({ day: key, download: num(entry.download), upload: num(entry.upload) });
    }
    return out;
  }

  snapshot() {
    return {
      day: this.day,
      download: { today: this.download.today, total: this.download.total },
      upload: { today: this.upload.today, total: this.upload.total },
      days: this.recentDays(7),
    };
  }

  scheduleSave(delay = 800) {
    if (!this.file) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.save().catch((err) => this.onError(err));
    }, delay);
    if (this.saveTimer.unref) this.saveTimer.unref();
  }

  async save() {
    if (!this.file) return;
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    // 双保险：写盘前和旧文件比一次。内存里如果是 0（旧版本启动没 load、或加载失败），
    // 也不能把已经累计的历史覆盖成 0；同一天内「今日」同样只增不减。
    await this.reconcileFromDisk();
    const tmp = `${this.file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ ...this.snapshot(), history: this.history }), { mode: 0o600 });
    // 上一份留成 .bak：主文件写坏时还能退回去。
    await fsp.rename(this.file, `${this.file}.bak`).catch(() => {});
    await fsp.rename(tmp, this.file);
  }

  async reconcileFromDisk() {
    try {
      const raw = JSON.parse(await fsp.readFile(this.file, 'utf8'));
      const sameDay = typeof raw.day === 'string' && raw.day === this.day;
      // 没 load 过说明内存里的数字只是本次启动后的增量：磁盘值当基数，加上增量。
      const additive = !this.loaded;
      for (const kind of ['download', 'upload']) {
        const old = raw[kind] || {};
        this[kind].total = additive ? num(old.total) + this[kind].total : Math.max(this[kind].total, num(old.total));
        if (sameDay) {
          this[kind].today = additive ? num(old.today) + this[kind].today : Math.max(this[kind].today, num(old.today));
        }
      }
      const oldHistory = raw.history && typeof raw.history === 'object' ? raw.history : {};
      for (const [day, entry] of Object.entries(oldHistory)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !entry || typeof entry !== 'object') continue;
        const cur = this.history[day] || { download: 0, upload: 0 };
        for (const kind of ['download', 'upload']) {
          cur[kind] = additive ? num(entry[kind]) + num(cur[kind]) : Math.max(num(cur[kind]), num(entry[kind]));
        }
        this.history[day] = cur;
      }
      this.syncTodayHistory();
      this.loaded = true;
    } catch {
      // 没有历史文件 / 读坏了：按内存里的值写，交给 .bak 兜底。
    }
  }

  stop() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }
}

module.exports = { TransferStats, dayKey };
