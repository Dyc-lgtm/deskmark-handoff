'use strict';
// 测试清单执行器（DM-005）。收紧口径学 1042：只允许 node + 仓库内相对路径 + 存在 + 有上限。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, readJson, report } = require('./lib.cjs');

function loadManifest() {
  return readJson('tools/gate/test-manifest.json');
}

function sanity(manifest) {
  const errors = [];
  const tests = (manifest && manifest.tests) || [];
  if (!tests.length) errors.push('DM-005：test-manifest.json 是空的——空测试清单不得 PASS');
  if (tests.length > (manifest.maxTests || 60)) errors.push('DM-005：测试条目 ' + tests.length + ' 超过上限');
  tests.forEach((t) => {
    if (!t || typeof t.file !== 'string') return errors.push('DM-005：条目缺 file');
    if (path.isAbsolute(t.file)) return errors.push('DM-005：' + t.file + ' 必须是仓库内相对路径');
    if (t.file.indexOf('..') >= 0) return errors.push('DM-005：' + t.file + ' 疑似路径穿越');
    if (!/\.(cjs|mjs|js)$/.test(t.file)) return errors.push('DM-005：' + t.file + ' 不是脚本');
    if (!fs.existsSync(path.join(ROOT, t.file))) return errors.push('DM-005：登记的测试文件不存在：' + t.file);
    if ((t.timeoutMs || 0) > (manifest.maxTimeoutMs || 120000)) errors.push('DM-005：' + t.file + ' timeoutMs 超上限');
  });
  return errors;
}

function run(manifest) {
  const errors = [];
  const readings = [];
  ((manifest && manifest.tests) || []).forEach((t) => {
    const started = Date.now();
    const r = spawnSync(process.execPath, [t.file], {
      cwd: ROOT,
      encoding: 'utf8',
      windowsHide: true,
      timeout: t.timeoutMs || 60000,
      maxBuffer: 4 * 1024 * 1024,
      env: Object.assign({}, process.env, { DESKMARK_TEST_TMP: path.join(ROOT, 'var', 'test-tmp') }),
    });
    const ms = Date.now() - started;
    const ok = r.status === 0;
    readings.push({ file: t.file, ok, ms, tail: String(r.stdout || '').split(/\r?\n/).filter(Boolean).pop() || String(r.stderr || '').slice(0, 200) });
    if (!ok) errors.push('测试红：' + t.file + '（exit ' + r.status + '，' + ms + 'ms）\n    ' + readings[readings.length - 1].tail.replace(/\n/g, '\n    '));
  });
  return { errors, readings };
}

function build(opts) {
  const o = opts || {};
  const manifest = loadManifest();
  const errors = sanity(manifest);
  if (errors.length) return [report('tests', errors, [])];
  if (o.skipTests) {
    return [report('tests', [], ['--fast：跳过 ' + manifest.tests.length + ' 条测试（正式检查必须跑全量）'])];
  }
  const r = run(manifest);
  return [report('tests', r.errors, [], { readings: r.readings })];
}

module.exports = { build, loadManifest, sanity, run };
