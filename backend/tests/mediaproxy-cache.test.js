'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createMediaProxy } = require('../lib/mediaproxy');

test('media proxy: clearCache drops remembered MediaSource paths after organize moves', () => {
  const logs = [];
  const proxy = createMediaProxy({
    getConfig: () => ({ emby: { enabled: true, upstream: 'http://127.0.0.1:1' } }),
    getApi: () => ({}),
    logger: { info: (m) => logs.push(m), warn() {} },
  });
  proxy._rememberPlaybackInfo(
    'emby',
    JSON.stringify({
      ItemId: 'item1',
      MediaSources: [{ Id: 'm1', Path: 'http://nas:8099/p/42?sig=s&exp=1' }],
    }),
    { headers: { 'user-agent': 'TestPlayer/1.0' } },
  );
  assert.equal(proxy._sources.emby.size, 2);
  assert.equal(proxy._sources.fntv.size, 0);
  assert.equal(proxy.clearCache('organize'), true);
  assert.equal(proxy._sources.emby.size, 0);
  assert.equal(proxy.clearCache(''), true);
  assert.equal(logs.some((m) => m.includes('缓存已清理')), true);
});
