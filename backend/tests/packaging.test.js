'use strict';

/**
 * 打包产物对飞牛开发手册的合规性检查。
 *
 * 逐条对照 https://developer.fnnas.com 的 Manifest / 应用入口 / 统一网关 /
 * 环境变量 / 应用框架文档，保证 fpk 里每个必需文件和字段都在正确的位置上。
 *
 * 运行：node --test backend/tests/packaging.test.js
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..', '..');
const PACK = path.join(ROOT, 'packaging', '115drive');

function read(rel) {
  return fs.readFileSync(path.join(PACK, rel), 'utf8');
}

function parseManifest(text) {
  const fields = {};
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#') || line.trim().startsWith(';')) continue;
    const at = line.indexOf('=');
    assert.ok(at > 0, `manifest 行缺少等号: ${JSON.stringify(line)}`);
    fields[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return fields;
}

function pngSize(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.readUInt32BE(0), 0x89504e47, `${file} 不是 PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('manifest：字段齐备且编码干净', () => {
  const raw = fs.readFileSync(path.join(PACK, 'manifest'));
  assert.ok(!(raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf), 'manifest 不能带 UTF-8 BOM');
  assert.ok(!raw.includes(0x0d), 'manifest 应使用 LF 换行（CRLF 会让部分解析器读到 \\r）');

  const text = raw.toString('utf8');
  assert.ok(!text.includes('\uFFFD'), 'manifest 含替换字符，说明写入时编码被破坏');
  // 旧的 GBK 乱码会表现为“缃戠洏”这类常用字组合，这里直接约束关键字段。
  const fields = parseManifest(text);

  for (const key of ['appname', 'version', 'display_name', 'desc', 'source', 'platform', 'maintainer', 'ctl_stop']) {
    assert.ok(fields[key], `manifest 缺少必需字段 ${key}`);
  }
  assert.equal(fields.source, 'thirdparty');
  assert.ok(['x86', 'arm', 'all'].includes(fields.platform), `platform 只能是 x86/arm/all，实际 ${fields.platform}`);
  assert.match(fields.version, /^\d+\.\d+\.\d+$/, 'version 必须是三段式版本号');
  assert.equal(fields.display_name, '115 网盘助手');
  assert.equal(fields.maintainer, '胖啥胖');
  assert.equal(fields.maintainer_url, 'https://github.com/sdwsljy');
  assert.equal(fields.distributor, '胖啥胖');
  assert.equal(fields.distributor_url, 'https://github.com/sdwsljy');
  assert.equal(fields.ctl_stop, 'true');
  assert.equal(fields.desktop_uidir, 'ui');
  // 2.3.0：端口在安装向导里选择，manifest 用 ${wizard_port} 交给系统检查。
  assert.equal(fields.service_port, '${wizard_port}');
  assert.equal(fields.checkport, 'true');
  assert.equal(fields.os_min_version, '1.2.1200', 'service_port 向导变量需要 1.2.1200+');
  assert.match(fields.desc, /非官方/, '应用介绍要明确非官方，避免被当成官方客户端');
  assert.match(fields.desc, /影视整理/, '应用介绍要覆盖影视整理');
  assert.match(fields.desc, /302/, '应用介绍要覆盖 302 播放');
  assert.ok(!fields.desc.includes('github.com/sdwsljy'), '应用介绍里不要放 GitHub 地址，链接只放在开发者/发布者字段');
  assert.match(fields.changelog, /^2\.4\.6 /, '应用中心更新说明应以 2.4.6 开头');
  assert.match(fields.changelog, /下载任务/, '应用中心更新说明要包含下载任务页面重构');
  assert.match(fields.changelog, /目录选择器/, '应用中心更新说明要包含目录选择器取消修复');
  assert.ok(!/2\.4\.0\s*(新增|adds)/.test(fields.changelog), '2.4.0 说明必须合并进 2.4.1，不能单独列 2.4.0 段落');
});

test('应用入口：启动入口是网关 iframe，端口入口可选且是数字端口', () => {
  const fields = parseManifest(read('manifest'));
  const ui = JSON.parse(read('app/ui/config'));
  const entries = ui['.url'];
  assert.ok(entries && typeof entries === 'object', 'app/ui/config 需要 .url 对象');

  const launch = fields.desktop_applaunchname;
  assert.ok(launch, 'manifest 需要 desktop_applaunchname');
  const entry = entries[launch];
  assert.ok(entry, `app/ui/config 缺少入口 ${launch}`);

  // 默认入口用统一网关 iframe：这是经过真机验证能起来的形态
  assert.equal(entry.type, 'iframe');
  assert.equal(entry.gatewayPrefix, `/app/${fields.appname}`);
  assert.equal(entry.gatewaySocket, 'app.sock');
  assert.equal(path.basename(entry.gatewaySocket), entry.gatewaySocket, 'gatewaySocket 只能写文件名');
  assert.ok(entry.url.startsWith(entry.gatewayPrefix), 'url 必须在网关前缀下');
  assert.equal(entry.allUsers, false, '应用是全局单账号，入口只对管理员开放');
  assert.match(entry.icon, /icon_(\{0\}|\d+)\.png$/, 'icon 应使用 {0} 占位或具体尺寸');

  // 端口入口：服务端本来就同时监听 TCP，这里只作为“在浏览器里直接开”的可选入口
  for (const [id, e] of Object.entries(entries)) {
    if (e.type !== 'url') continue;
    assert.match(String(e.port), /^(\{port\}|\d+)$/, `入口 ${id} 的 port 必须是 {port} 或数字`);
    assert.ok(e.url.startsWith('/'), `入口 ${id} 的 url 必须以 / 开头`);
  }

  // 2.3.0：service_port 必须是安装向导变量，或纯数字（兼容旧包）
  if (fields.service_port) assert.match(fields.service_port, /^(\$\{wizard_port\}|\d+)$/);
});

test('安装/升级向导：wizard_port 默认 8099 且校验 1024-65535', () => {
  for (const name of ['install', 'upgrade']) {
    const file = path.join(PACK, 'wizard', name);
    assert.ok(fs.existsSync(file), `缺少 wizard/${name}`);
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!text.includes('\r'), `wizard/${name} 必须使用 LF`);
    const steps = JSON.parse(text);
    assert.ok(Array.isArray(steps) && steps.length > 0, `wizard/${name} 必须是非空步骤数组`);
    const items = steps.flatMap((step) => (Array.isArray(step.items) ? step.items : []));
    const port = items.find((item) => item.field === 'wizard_port');
    assert.ok(port, `wizard/${name} 缺少 wizard_port`);
    assert.equal(port.type, 'text');
    assert.equal(port.initValue, '8099');
    const portRules = port.rules || [];
    const ruleNames = portRules.map((rule) => Object.keys(rule)[0]);
    assert.ok(ruleNames.includes('required'), 'wizard_port 必填');
    // fnOS 的 min/max 在 text 字段上按长度解释，8099 会被误判为“小于 1024”。
    // 范围校验必须放在一条正则里，不能再用 min/max。
    assert.ok(!portRules.some((rule) => 'min' in rule || 'max' in rule), 'wizard_port 不能使用 min/max');
    const patterns = portRules.filter((rule) => rule.pattern).map((rule) => rule.pattern);
    assert.equal(patterns.length, 1, 'wizard_port 需要一条严格范围正则');
    const portRe = new RegExp(patterns[0]);
    for (const valid of ['1024', '1025', '8099', '8100', '9999', '10000', '10240', '65535']) {
      assert.ok(portRe.test(valid), `wizard_port 应接受 ${valid}`);
    }
    for (const invalid of ['0', '80', '1023', '65536', '99999', '8099a', '', ' 8099']) {
      assert.ok(!portRe.test(invalid), `wizard_port 应拒绝 ${invalid}`);
    }
  }
});

test('生命周期脚本：set -u 下不引用未赋值的变量（否则启动直接失败）', () => {
  const text = read('cmd/main');
  assert.ok(/^set -u$/m.test(text), 'cmd/main 应保持 set -u');

  // 脚本自己赋值的变量
  const assigned = new Set();
  for (const m of text.matchAll(/^\s*(?:local\s+)?([A-Z_][A-Z0-9_]*)=/gm)) assigned.add(m[1]);

  // fnOS 一定会注入的环境变量
  const injected = new Set([
    'TRIM_APPDEST', 'TRIM_PKGVAR', 'TRIM_PKGETC', 'TRIM_PKGTMP', 'TRIM_PKGHOME',
    'TRIM_TEMP_LOGFILE', 'TRIM_SERVICE_PORT', 'TRIM_RUN_USERNAME', 'TRIM_RUN_GROUPNAME',
    'TRIM_APPNAME', 'TRIM_APPVER', 'TRIM_DATA_SHARE_PATHS', 'TRIM_APP_STATUS',
  ]);

  const bad = [];
  for (const [i, line] of text.split('\n').entries()) {
    if (/^\s*#/.test(line)) continue;
    // 位置参数：$2 及以上必须带默认值（函数只传一个参数时 set -u 直接退出）；$1 按约定一定有
    for (const m of line.matchAll(/\$([2-9])(?![0-9])/g)) bad.push(`L${i + 1}: 位置参数 ${m[1]} 没有默认值`);
    for (const m of line.matchAll(/\$\{([2-9])\}/g)) bad.push(`L${i + 1}: 位置参数 \${${m[1]}} 没有默认值`);
    // 普通变量：必须以 :- 给默认，或脚本里赋过值，或 fnOS 注入
    for (const m of line.matchAll(/\$\{([A-Z_][A-Z0-9_]*)\}/g)) {
      const name = m[1];
      if (assigned.has(name) || injected.has(name) || ['PATH', 'HOME', 'PWD', 'IFS', 'OLDPWD', 'SHELL'].includes(name)) continue;
      bad.push(`L${i + 1}: \${${name}} 没有默认值也不是脚本自己赋的`);
    }
  }

  assert.deepEqual(bad, [], 'set -u 下有未赋值变量会让应用起不来：' + bad.join('; '));
});

test('生命周期脚本：启动等待期不按 cmdline 判死（fork/exec 竞态），且能识别僵尸', () => {
  const main = read('cmd/main');
  assert.match(main, /^is_dead\(\) \{/m, '需要 is_dead：只按进程是否存在/是否僵尸判死');
  assert.match(main, /if is_dead "\$\{pid\}"; then/, '启动等待循环和失败分支必须用 is_dead "${pid}"');
  assert.match(main, /\[ "\$\{state\}" = "Z" \]/, 'is_dead 要能识别僵尸进程（kill -0 对僵尸仍成功）');
  const start = main.slice(main.indexOf('while [ "${count}" -lt 20 ]'), main.indexOf('if [ "${ready}" != "1" ]'));
  assert.ok(start.length > 0, '找不到启动等待循环');
  assert.ok(!/is_running/.test(start), '刚 fork 还没 exec 时 /proc/<pid>/cmdline 还是脚本自己的路径，不能用 is_running 判死');
});

test('图标：包根 64/256，UI 目录同尺寸', () => {
  const root = pngSize(path.join(PACK, 'ICON.PNG'));
  const big = pngSize(path.join(PACK, 'ICON_256.PNG'));
  assert.deepEqual(root, { width: 64, height: 64 });
  assert.deepEqual(big, { width: 256, height: 256 });

  const uiDir = path.join(PACK, 'app', 'ui', 'images');
  assert.deepEqual(pngSize(path.join(uiDir, 'icon_64.png')), { width: 64, height: 64 });
  assert.deepEqual(pngSize(path.join(uiDir, 'icon_256.png')), { width: 256, height: 256 });
});

test('生命周期脚本：命令、退出码与环境变量', () => {
  const main = read('cmd/main');
  assert.ok(main.startsWith('#!/bin/bash'), 'cmd/main 需要 bash shebang');
  assert.ok(!main.includes('\r'), 'cmd/main 必须使用 LF 换行');
  for (const cmd of ['start', 'stop', 'status']) {
    assert.match(main, new RegExp(`\\b${cmd}\\)`), `cmd/main 缺少 ${cmd} 分支`);
  }
  assert.match(main, /exit 3/, 'status 未运行时必须 exit 3');
  assert.match(main, /exit 1/, '失败时必须 exit 1');
  assert.match(main, /TRIM_APPDEST/, '路径必须来自 TRIM_APPDEST');
  assert.match(main, /TRIM_PKGVAR/, '运行数据必须放在 TRIM_PKGVAR');
  assert.match(main, /TRIM_TEMP_LOGFILE/, '失败信息必须写入 TRIM_TEMP_LOGFILE');
  assert.match(main, /app\.sock/, 'socket 必须建在 TRIM_APPDEST/app.sock');

  for (const hook of ['install_init', 'install_callback', 'upgrade_init', 'upgrade_callback', 'uninstall_init', 'uninstall_callback', 'config_init', 'config_callback']) {
    const file = path.join(PACK, 'cmd', hook);
    assert.ok(fs.existsSync(file), `缺少生命周期钩子 cmd/${hook}`);
    const body = fs.readFileSync(file, 'utf8');
    assert.ok(body.startsWith('#!/bin/bash'), `cmd/${hook} 需要 bash shebang`);
    assert.ok(!body.includes('\r'), `cmd/${hook} 必须使用 LF 换行`);
  }
});

test('配置：privilege / resource 合法且最小权限', () => {
  const privilege = JSON.parse(read('config/privilege'));
  assert.equal(privilege.defaults['run-as'], 'package');
  assert.ok(!privilege.username || typeof privilege.username === 'string');

  const resource = JSON.parse(read('config/resource'));
  const shares = resource['data-share'].shares;
  assert.ok(Array.isArray(shares) && shares.length >= 1);
  assert.equal(shares[0].name, '115drive');
});

test('i18n：中英文都有 common 段', () => {
  for (const lang of ['zh-CN', 'en']) {
    const file = path.join(PACK, 'i18n', lang);
    assert.ok(fs.existsSync(file), `缺少 i18n/${lang}`);
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!text.includes('\r'), `i18n/${lang} 必须使用 LF 换行`);
    assert.match(text, /^\[common\]$/m, `i18n/${lang} 缺少 [common]`);
    assert.match(text, /^desc=".+?"$/m, `i18n/${lang} 缺少 desc`);
    const changelog = (text.match(/^changelog="(.+)"$/m) || [])[1] || '';
    assert.match(changelog, /^2\.4\.6 /, `i18n/${lang} 更新说明应以 2.4.6 开头`);
    assert.match(changelog, /影视整理|Media Organize/, `i18n/${lang} 更新说明要包含影视整理`);
    assert.ok(!/2\.4\.0\s+(新增|adds)/.test(changelog), `i18n/${lang} 的 2.4.0 说明应合并进 2.4.1`);
  }
});

test('更新说明：最新版本 2.4.6，2.4.0 已整合进 2.4.1 不再单独列 2.4.0', () => {
  const { CHANGELOG } = require('../lib/changelog');
  const versions = CHANGELOG.map((entry) => entry.version);
  assert.equal(versions[0], '2.4.6');
  assert.ok(!versions.includes('2.4.0'), '2.4.0 的更新说明应已合并进 2.4.1');
  const v241 = CHANGELOG.find((entry) => entry.version === '2.4.1');
  assert.ok(v241, '应保留 2.4.1 更新说明');
  assert.ok(v241.items.some((item) => item.includes('合并')), '2.4.1 最前面应说明 2.4.0 已合并');
  assert.ok(v241.items.some((item) => item.includes('影视整理')), '2.4.1 应包含影视整理功能说明');
  assert.ok(v241.items.some((item) => item.includes('应用中心')), '2.4.1 应保留应用中心信息更新说明');
  const first = CHANGELOG[0];
  assert.ok(first.items.some((item) => item.includes('下载任务')), '2.4.6 应包含下载任务页面重构');
  assert.ok(first.items.some((item) => item.includes('目录选择器')), '2.4.6 应包含目录选择器取消修复');
  assert.ok(first.items.some((item) => item.includes('离线下载')), '2.4.6 应包含离线下载改进');
  const v244 = CHANGELOG.find((entry) => entry.version === '2.4.4');
  assert.ok(v244, '应保留 2.4.4 更新说明');
  assert.ok(v244.items.some((item) => item.includes('弹窗')), '2.4.4 应包含弹窗修复');
  assert.ok(v244.items.some((item) => item.includes('同步目录')), '2.4.4 应包含同步目录路径区分');
  const v243 = CHANGELOG.find((entry) => entry.version === '2.4.3');
  assert.ok(v243, '应保留 2.4.3 更新说明');
  assert.ok(v243.items.some((item) => item.includes('主题')), '2.4.3 应包含三选一主题更新');
  const v242 = CHANGELOG.find((entry) => entry.version === '2.4.2');
  assert.ok(v242, '应保留 2.4.2 更新说明');
  assert.ok(v242.items.some((item) => item.includes('启动')), '2.4.2 应包含启动误报修复');
  assert.ok(v242.items.some((item) => item.includes('同步目录')), '2.4.2 应包含 STRM 同步目录更新');
});

test('micro_app：声明后前端才能用系统 JS SDK（目录选择器）', () => {
  const fields = parseManifest(read('manifest'));
  assert.equal(fields.micro_app, 'true', 'manifest 必须声明 micro_app = true');
});

test('api-scope：声明了读取用户授权目录的 scope', () => {
  const resource = JSON.parse(read('config/resource'));
  const scope = resource['api-scope'];
  assert.ok(Array.isArray(scope), 'config/resource 必须有 api-scope 数组');
  assert.ok(
    scope.includes('trim.file.userAccess'),
    'api-scope 必须包含 trim.file.userAccess，否则后端无法读取用户授权的目录',
  );
});

test('前端 SDK：vendored 的 @trimjs/web-app 产物跟随前端一起打包', () => {
  // 必须放在 web/ 下：fpk 里 web/ 会被拷到 $TRIM_APPDEST/web，
  // 前端用 `${ROOT}vendor/trim-web-app.js` 动态 import，走的正是这个静态目录。
  const vendor = path.join(ROOT, 'web', 'vendor', 'trim-web-app.js');
  assert.ok(fs.existsSync(vendor), '缺少 web/vendor/trim-web-app.js');
  const text = fs.readFileSync(vendor, 'utf8');
  assert.match(text, /export\s*\{[^}]*TrimApp/, 'vendor 产物必须导出 TrimApp');
  assert.match(text, /pickUserFile/, 'vendor 产物里应有 pickUserFile（系统文件选择器）');
});
