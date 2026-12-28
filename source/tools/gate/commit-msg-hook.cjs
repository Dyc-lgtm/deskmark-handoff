'use strict';
// commit-msg 钩子：只验格式与尾注，不跑测试（跑测试是 pre-commit 的活，两件事混在一起人就绕）。
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./lib.cjs');
const { commitMsg, TRAILERS } = require('./checks-contract.cjs');

const file = process.argv[2];
if (!file) {
  process.stderr.write('commit-msg：没拿到消息文件\n');
  process.exit(1);
}
const msg = fs.readFileSync(file, 'utf8');

// 合并提交（含 merge 自动消息）不吃本模板：它的内容由被并的提交负责，闸门在那些提交上已经跑过
const merging = fs.existsSync(path.join(ROOT, '.git', 'MERGE_HEAD'));
if (merging || /^Merge /.test(msg)) process.exit(0);

const res = commitMsg({ message: msg });
if (res.errors.length) {
  process.stderr.write('提交信息被拦下（DM-009）：\n');
  res.errors.forEach((e) => process.stderr.write('  ! ' + e + '\n'));
  process.stderr.write('\n模板：\n  <域>: 做了什么（影响范围）\n\n' +
    '  ' + TRAILERS.map((t) => t + ' <值>').join('\n  ') + '\n\n' +
    '  claim 取 `node tools/gate/claim.cjs --claim=<文件>` 打印的认领号；rollback 写 "revert 本笔" 就够。\n');
  process.exit(1);
}
process.exit(0);
