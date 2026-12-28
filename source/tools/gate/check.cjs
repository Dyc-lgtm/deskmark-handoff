'use strict';
// 一键闸门（DM-*）。判据实现分散在 checks-*.cjs，本文件只做注册、执行、举证。
// 注册表 HANDLERS 是 rules.json 的对照真源：登记了 handler 却没在这里出现 = 假账（DM-012）。
const fs = require('fs');
const path = require('path');
const { ROOT, readJson, branchName, head, report } = require('./lib.cjs');
const staticChecks = require('./checks-static.cjs');
const contractChecks = require('./checks-contract.cjs');
const testsChecks = require('./checks-tests.cjs');
const sizeAudit = require('./size-audit.cjs');

// [DM-SELF] 这里出现的名字必须与 rules.json 的 handler 一一对应
const HANDLERS = new Set([
  'secret-scan',
  'ps-encoding',
  'ps-param-shadow',
  'overlay-fields',
  'paths',
  'ownership',
  'deps',
  'schema-live',
  'relocate',
  'rules-consistency',
  'adr',
  'lessons',
  'commit-msg',
  'tests',
  'size-caps',
  'gate-selftest',
]);

function sizeCaps() {
  const files = staticChecks.sourceFiles();
  const r = sizeAudit.audit(files);
  return r.over.map((x) => 'DM-002：' + x.file + ' = ' + x.lines + ' 行，超过硬顶 ' + x.hard + '（档 ' + x.role + '）——按职责拆，别抬线');
}

function gateSelftest() {
  const file = path.join(ROOT, 'tests', 'gate-selftest.cjs');
  if (!fs.existsSync(file)) return ['DM-014：缺 tests/gate-selftest.cjs——闸门没有反例就等于没闸门'];
  const r = require('child_process').spawnSync(process.execPath, [file], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 90000 });
  if (r.status !== 0) {
    return ['DM-014：闸门反演失败（判据被绕过）：\n    ' + String(r.stdout || r.stderr || '').split(/\r?\n/).filter(Boolean).slice(-6).join('\n    ')];
  }
  return [];
}

function collect(opts) {
  const o = opts || {};
  const results = [];
  results.push(...staticChecks.build());
  const sizeReport = report('size-caps', sizeCaps(), []);
  results.push(sizeReport);
  results.push(...contractChecks.build(HANDLERS, { message: o.message }));
  results.push(...testsChecks.build({ skipTests: !!o.fast }));
  if (!o.fast) results.push(report('gate-selftest', gateSelftest(), []));
  return results;
}

function print(results) {
  let fail = 0;
  let warn = 0;
  results.forEach((r) => {
    const mark = r.ok ? '[绿]' : '[红]';
    if (!r.ok) fail += r.errors.length;
    warn += r.warnings.length;
    process.stdout.write(mark + ' ' + r.name + (r.ok ? '' : ' — ' + r.errors.length + ' 处') + '\n');
    r.errors.forEach((e) => process.stdout.write('      ! ' + e + '\n'));
    r.warnings.forEach((w) => process.stdout.write('      ~ ' + w + '\n'));
  });
  return { fail, warn };
}

function writeEvidence(results, counts, mode) {
  const dir = path.join(ROOT, 'var', 'out');
  try {
    fs.mkdirSync(dir, { recursive: true });
    const payload = {
      at: new Date().toISOString(),
      mode,
      branch: branchName(),
      head: head(),
      fail: counts.fail,
      warn: counts.warn,
      checks: results.map((r) => ({ name: r.name, ok: r.ok, errors: r.errors.length, readings: (r.meta && r.meta.readings) || undefined })),
      tool: 'deskmark gate v0.1',
    };
    fs.writeFileSync(path.join(dir, 'evidence-run.json'), JSON.stringify(payload, null, 2) + '\n', 'utf8');
  } catch (_e) {
    process.stdout.write('举证写入失败（不影响判据）\n');
  }
}

function main(argv) {
  const opts = {
    fast: argv.indexOf('--fast') >= 0,
    testsOnly: argv.indexOf('--tests-only') >= 0,
    quiet: argv.indexOf('--quiet') >= 0,
    message: undefined,
  };
  const mi = argv.findIndex((a) => a.startsWith('--msg='));
  if (mi >= 0) opts.message = argv[mi].slice(6);
  let results;
  if (opts.testsOnly) {
    results = testsChecks.build({});
  } else if (typeof opts.message === 'string') {
    // 只验提交信息：钩子里不许顺带跑全量（会把 commit 卡住，人就绕 --no-verify 了）
    results = [report('commit-msg', contractChecks.commitMsg({ message: opts.message }).errors, contractChecks.commitMsg({ message: opts.message }).warnings)];
  } else {
    results = collect(opts);
  }
  const counts = { fail: 0, warn: 0 };
  results.forEach((r) => {
    if (!r.ok) counts.fail += r.errors.length;
    counts.warn += r.warnings.length;
  });
  if (!opts.quiet) print(results);
  writeEvidence(results, counts, opts.testsOnly ? 'tests-only' : opts.fast ? 'fast' : 'full');
  if (!opts.quiet) {
    process.stdout.write('判据 ' + readJson('tools/gate/rules.json').rules.length + ' 条登记 / 本次跑 ' + results.length + ' 项\n');
  }
  process.stdout.write('RESULT: ' + (counts.fail ? 'FAIL' : 'PASS') + ' fail=' + counts.fail + ' warn=' + counts.warn + '\n');
  if (counts.fail) process.exitCode = 1;
  return counts;
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { main, HANDLERS, collect };
