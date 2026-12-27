'use strict';
// 认领台账：认领号 = 分支名#文件路径，不排全局号（1042 的 C-xxxx 自增号必撞，已封存）。
// 只记账、不拦提交；每个分支写自己那份文件，多窗口不会互相覆盖。
const fs = require('fs');
const path = require('path');
const { ROOT, branchName, git, readText } = require('./lib.cjs');

const DIR = path.join(ROOT, 'docs', 'claims');

function ledgerPath(branch) {
  const safe = String(branch).replace(/[^\w.-]+/g, '-');
  return path.join(DIR, safe + '.md');
}

function who() {
  const env = process.env.DESKMARK_WHO;
  if (env) return String(env).slice(0, 40);
  const r = git(['config', 'user.name']);
  if (r.status === 0 && r.out.trim()) return r.out.trim().slice(0, 40);
  // 本仓库刻意不写 git config（首笔用 -c 传身份），所以这里必须自己给出可分辨的署名：
  // 1042 的教训是「git 作者全是同一个号，分不出哪扇窗」——落 OS 用户名@主机名至少能分机器。
  const user = process.env.USERNAME || process.env.USER || '';
  const host = require('os').hostname().split('.')[0];
  return (user ? user + '@' + host : 'unknown').slice(0, 40);
}

function ensureLedger(branch) {
  fs.mkdirSync(DIR, { recursive: true });
  const file = ledgerPath(branch);
  if (!fs.existsSync(file)) {
    const head = '# 协作认领台账 · ' + branch + '\n\n' +
      '> 认领号 = `分支名#文件路径`，起行跑 `node tools/gate/claim.cjs --claim=<文件>`，整行自动落这里。\n' +
      '> 只记账、不排号、不拦提交；同一文件换人接手，改同一行而不是加新行。\n\n' +
      '| 认领号 | 文件 | 接手人 | 首次 | 最近 | 状态 |\n|---|---|---|---|---|---|\n';
    fs.writeFileSync(file, head, 'utf8');
  }
  return file;
}

function parseRows(text) {
  return text.split(/\r?\n/).filter((l) => l.startsWith('|') && l.indexOf('---') < 0 && l.indexOf('认领号') < 0);
}

function rowCells(line) {
  return line.split('|').slice(1, -1).map((c) => c.trim());
}

function writeRow(branch, file, status) {
  const ledger = ensureLedger(branch);
  const id = branch + '#' + file;
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const text = readText(path.relative(ROOT, ledger));
  const rows = parseRows(text);
  const hit = rows.find((r) => rowCells(r)[0] === id);
  let next;
  if (hit) {
    const c = rowCells(hit);
    next = [id, file, c[2] || who(), c[3] || now, now, status];
  } else {
    next = [id, file, who(), now, now, status];
  }
  const line = '|' + next.join('|') + '|';
  const rebuilt = hit ? text.replace(hit, () => line) : (text.replace(/\n+$/, '') + '\n' + line + '\n');
  fs.writeFileSync(ledger, rebuilt.endsWith('\n') ? rebuilt : rebuilt + '\n', 'utf8');
  return { id, ledger: path.relative(ROOT, ledger), created: !hit };
}

function main(argv) {
  const claimArg = argv.find((a) => a.startsWith('--claim='));
  const releaseArg = argv.find((a) => a.startsWith('--release='));
  const branch = branchName();
  if (claimArg) {
    const file = claimArg.slice(8).replace(/^\.?\//, '');
    const r = writeRow(branch, file, '在飞');
    process.stdout.write('认领号 ' + r.id + '（' + (r.created ? '新行' : '已刷新最近时间') + '）→ ' + r.ledger + '\n');
    process.stdout.write('提交信息里照抄：claim: ' + r.id + '\n');
    return;
  }
  if (releaseArg) {
    const file = releaseArg.slice(10).replace(/^\.?\//, '');
    const r = writeRow(branch, file, '已交');
    process.stdout.write('已标交 ' + r.id + ' → ' + r.ledger + '\n');
    return;
  }
  const ledger = ledgerPath(branch);
  if (!fs.existsSync(ledger)) {
    process.stdout.write('本分支还没有认领记录：' + branch + '\n');
    return;
  }
  process.stdout.write(readText(path.relative(ROOT, ledger)));
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { writeRow, ledgerPath, parseRows, rowCells };
