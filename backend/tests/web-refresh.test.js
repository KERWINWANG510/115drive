'use strict';

// 顶部刷新按钮的静态回归：它必须刷新当前页，不能借 refreshCurrent() 的
// loadFiles() 把用户从首页/下载/同步等页面带回文件页。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const APP = fs.readFileSync(path.join(ROOT, 'web', 'app.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');

test('刷新按钮：刷新当前页，不切回文件首页', () => {
  assert.match(APP, /function refreshView\(\)\s*\{[\s\S]{0,600}?state\.view === 'files'[\s\S]{0,300}?gotoView\(state\.view\)/, 'refreshView 应先处理文件页，其它页面重新进入当前 view');
  assert.match(APP, /\$\('#refreshBtn'\)\.addEventListener\('click', refreshView\)/, '顶部刷新按钮必须绑定 refreshView');
  assert.doesNotMatch(APP, /\$\('#refreshBtn'\)\.addEventListener\('click', refreshCurrent\)/, '顶部刷新按钮不能再直接绑定 refreshCurrent');
});

test('影视整理页面：导航/刷新依赖的函数必须全部定义', () => {
  // 2.4.0 曾因 gotoView 里调用 stopOrganizePolling 但该函数未定义，
  // 导致点击任何导航/刷新都抛 ReferenceError，表现为“刷新按钮不生效”。
  for (const name of [
    'stopOrganizePolling',
    'startOrganizePolling',
    'loadOrganize',
    'renderOrganize',
    'orgPreviewHtml',
    'orgHistoryHtml',
    'bindOrganizeEvents',
  ]) {
    assert.ok(APP.includes(`function ${name}(`), `缺少函数定义：${name}`);
  }
  assert.match(APP, /if \(view === 'organize'\)\s*\{\s*loadOrganize\(\);\s*startOrganizePolling\(\);/, '导航到 organize 必须加载并启动轮询');
  assert.match(APP, /if \(state\.view === 'organize'\)\s*\{\s*loadOrganize\(\{ forceStrategy: true \}\);\s*startOrganizePolling\(\);/, '在整理页点刷新必须留在整理页并重新加载');
  assert.match(APP, /bindOrganizeEvents\(\);/, '必须在启动时绑定整理页事件');
  assert.match(INDEX, /data-view="organize"/, '左侧导航必须包含整理入口');
});
