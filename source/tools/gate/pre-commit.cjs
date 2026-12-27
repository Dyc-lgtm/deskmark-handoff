'use strict';
// pre-commit：跑快检。红了就把出口写清楚，别让人对着 exit 1 猜。
const { spawnSync } = require('child_process');
const { ROOT, git } = require('./lib.cjs');

const staged = git(['diff', '--cached', '--name-only']);
const files = staged.out.split(/\r?\n/).filter(Boolean);
if (!files.length) {
  process.stdout.write('pre-commit：暂存区为空，跳过（合并类动作不在此拦）\n');
  process.exit(0);
}
process.stdout.write('pre-commit：暂存 ' + files.length + ' 个文件，跑快检…\n');
const r = spawnSync(process.execPath, ['tools/gate/check.cjs', '--fast'], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 300000 });
process.stdout.write(String(r.stdout || ''));
if (r.status !== 0) {
  process.stderr.write('\n提交被拦下。出口：\n');
  process.stderr.write('  1) 照上面每条 DM-xxx 改到位（不是抬线、不是加豁免）；\n');
  process.stderr.write('  2) 判据确实错了 → 改 tools/gate/ 并在 docs/adr/ 留 ADR；\n');
  process.stderr.write('  3) 不许 --no-verify。真要绕，逐笔找团长讨口令并三处留字。\n');
  process.exit(1);
}
process.exit(0);
