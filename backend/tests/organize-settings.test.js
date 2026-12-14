'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  defaultOrganizeSettings,
  normalizeTargetRoot,
  normalizeOrganizeSettings,
  publicOrganizeSettings,
  settingsSignature,
  maskSecret,
  maskProxy,
  validateMetadataUrls,
} = require('../lib/organize/settings');

test('organize settings: defaults are closed, safe and complete', () => {
  const s = defaultOrganizeSettings();
  assert.equal(s.mode, 'move');
  assert.equal(s.categoryEnabled, true);
  assert.equal(s.overwrite, false);
  assert.equal(s.auto.enabled, false);
  assert.equal(s.auto.mode, 'preview');
  assert.deepEqual(s.sourceFolders, []);
  assert.equal(s.maxItems, 2000);
  assert.ok(s.extensions.includes('.mkv'));
  assert.equal(s.metadata.tmdbBase, 'https://api.themoviedb.org/3');
  assert.deepEqual(s.targetRoot, { cid: '0', name: '网盘根目录', path: '/' });
});

test('organize settings: target root is selectable and malformed input falls back to root', () => {
  assert.deepEqual(normalizeTargetRoot({ cid: '42', name: '影视库', path: '/我的资源/影视库' }), {
    cid: '42',
    name: '影视库',
    path: '/我的资源/影视库',
  });
  assert.deepEqual(normalizeTargetRoot({ cid: '42', path: '/我的资源/影视库' }), {
    cid: '42',
    name: '影视库',
    path: '/我的资源/影视库',
  });
  assert.deepEqual(normalizeTargetRoot({ cid: '0', name: '根', path: '/x' }), { cid: '0', name: '网盘根目录', path: '/' });
  assert.deepEqual(normalizeTargetRoot({ cid: '../bad', path: '/x' }), { cid: '0', name: '网盘根目录', path: '/' });
  assert.deepEqual(normalizeTargetRoot(null), { cid: '0', name: '网盘根目录', path: '/' });
  const s = normalizeOrganizeSettings({ targetRoot: { cid: '42', name: '影视库', path: '/我的资源/影视库' } });
  assert.equal(publicOrganizeSettings(s).targetRoot.path, '/我的资源/影视库');
});

test('organize settings: normalize source folders, extensions and numeric limits', () => {
  const s = normalizeOrganizeSettings({
    sourceFolders: [
      { cid: '100', name: '待整理', path: '/待整理' },
      { cid: '100', name: 'dup', path: '/dup' },
      { cid: '../bad', name: 'bad' },
      { cid: '200' },
      null,
    ],
    extensions: ['MKV', '.mp4', 'bad ext', '.mp4', 123],
    excludeWords: 'sample，trailer\nsample',
    minSizeMB: -5,
    maxDepth: 999,
    maxItems: 0,
    mode: 'weird',
    mediaTypes: 'weird',
  });
  assert.deepEqual(s.sourceFolders.map((f) => f.cid), ['100', '200']);
  assert.deepEqual(s.sourceFolders[0], { cid: '100', name: '待整理', path: '/待整理' });
  assert.deepEqual(s.extensions, ['.mkv', '.mp4']);
  assert.deepEqual(s.excludeWords, ['sample', 'trailer']);
  assert.equal(s.minSizeMB, 0);
  assert.equal(s.maxDepth, 30);
  assert.equal(s.maxItems, 1);
  assert.equal(s.mode, 'move');
  assert.equal(s.mediaTypes, 'all');
});

test('organize settings: new installations default to empty and malformed input does not throw', () => {
  assert.deepEqual(normalizeOrganizeSettings(null).sourceFolders, []);
  assert.deepEqual(normalizeOrganizeSettings('bad').sourceFolders, []);
  const s = normalizeOrganizeSettings({ auto: { enabled: true, mode: 'execute-high-confidence', schedule: { mode: 'interval', hours: 999, time: '99:99' } } });
  assert.equal(s.auto.enabled, true);
  assert.equal(s.auto.mode, 'execute-high-confidence');
  assert.equal(s.auto.schedule.mode, 'interval');
  assert.equal(s.auto.schedule.hours, 168);
  assert.equal(s.auto.schedule.time, '03:00');
});

test('organize settings: public view keeps TMDB key secret and returns proxy in plaintext (2.4.1)', () => {
  const raw = {
    metadata: {
      tmdbKey: 'super-secret-key-123456',
      tmdbProxy: 'http://user:pass@127.0.0.1:7890',
    },
  };
  const pub = publicOrganizeSettings(raw);
  const text = JSON.stringify(pub);
  assert.equal(text.includes('super-secret-key-123456'), false);
  assert.equal(pub.metadata.tmdbKeyConfigured, true);
  assert.equal(pub.metadata.tmdbKeyMasked, '••••••••');
  assert.equal(pub.metadata.tmdbProxyConfigured, true);
  assert.equal(pub.metadata.tmdbProxy, 'http://user:pass@127.0.0.1:7890');
  assert.equal(pub.metadata.tmdbProxyMasked, undefined);
  assert.equal(maskSecret(''), '');
  assert.equal(maskProxy('not a url'), '••••••••');
});

test('organize settings: signature covers planning fields but not overwrite/auto', () => {
  const base = normalizeOrganizeSettings({
    sourceFolders: [{ cid: '1', name: '待整理', path: '/待整理' }],
    metadata: { tmdbKey: 'abc', tmdbProxy: 'http://127.0.0.1:7890' },
  });
  const sig = settingsSignature(base);
  assert.equal(settingsSignature({ ...base, overwrite: true }), sig);
  assert.equal(settingsSignature({ ...base, auto: { enabled: true, mode: 'preview' } }), sig);
  assert.notEqual(settingsSignature({ ...base, movieTemplate: '{{title}}{{fileExt}}' }), sig);
  assert.notEqual(settingsSignature({ ...base, metadata: { ...base.metadata, tmdbKey: 'abcd' } }), sig);
  assert.notEqual(settingsSignature({ ...base, metadata: { ...base.metadata, tmdbBase: 'https://example.com/3' } }), sig);
  assert.equal(settingsSignature(base), sig);
});

test('organize settings: metadata URL validation only allows http/https and no proxy path', () => {
  assert.deepEqual(validateMetadataUrls({ tmdbBase: 'https://api.themoviedb.org/3' }), []);
  const errors = validateMetadataUrls({ tmdbBase: 'ftp://x', tmdbProxy: 'socks5://127.0.0.1:1080' });
  assert.equal(errors.length, 2);
  assert.equal(errors.some((e) => e.field === 'tmdbBase'), true);
  assert.equal(errors.some((e) => e.field === 'tmdbProxy'), true);
  const pathErr = validateMetadataUrls({ tmdbBase: 'https://api.themoviedb.org/3', tmdbProxy: 'http://127.0.0.1:7890/path' });
  assert.equal(pathErr.length, 1);
  assert.equal(pathErr[0].field, 'tmdbProxy');
});
