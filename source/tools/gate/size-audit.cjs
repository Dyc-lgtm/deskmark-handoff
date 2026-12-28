'use strict';
// 规模体检：阈值只读 tools/gate/size-caps.json（DM-002）。可单跑，也被 check 调用。
const path = require('path');
const { readJson, lineCount, ROOT } = require('./lib.cjs');

function pickRole(file, caps) {
  for (const role of caps.roles) {
    if (role.pattern && new RegExp(role.pattern).test(file)) return role;
  }
  return caps.roles[caps.roles.length - 1];
}

function isExempt(file, caps) {
  return (caps.exempt || []).some((re) => new RegExp(re).test(file));
}

function audit(files) {
  const caps = readJson(path.relative(ROOT, __dirname) + '/size-caps.json');
  const over = [];
  const warn = [];
  files.forEach((file) => {
    if (isExempt(file, caps)) return;
    let lines;
    try {
      lines = lineCount(path.join(ROOT, file));
    } catch (_e) {
      return;
    }
    const role = pickRole(file, caps);
    const entry = { file, lines, role: role.name, warn: role.warn, hard: role.hard };
    if (lines > role.hard) over.push(entry);
    else if (lines > role.warn) warn.push(entry);
  });
  over.sort((a, b) => b.lines - a.lines);
  warn.sort((a, b) => b.lines - a.lines);
  return { over, warn, caps };
}

if (require.main === module) {
  const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const { walk, trackedFiles } = require('./lib.cjs');
  const list = files.length ? files : Array.from(new Set(trackedFiles().concat(walk('.'))));
  const r = audit(list);
  process.stdout.write('规模体检：扫 ' + list.length + ' 个文件\n');
  r.over.forEach((x) => process.stdout.write('[红] ' + x.file + ' = ' + x.lines + ' 行 > 硬顶 ' + x.hard + '（档：' + x.role + '）\n'));
  r.warn.forEach((x) => process.stdout.write('[黄] ' + x.file + ' = ' + x.lines + ' 行 > 警戒 ' + x.warn + '（档：' + x.role + '）\n'));
  process.stdout.write('RESULT: ' + (r.over.length ? 'FAIL' : 'PASS') + ' over=' + r.over.length + ' warn=' + r.warn.length + '\n');
  if (r.over.length) process.exitCode = 1;
}

module.exports = { audit, pickRole, isExempt };
