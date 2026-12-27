'use strict';
// 装钩子：幂等、不留 .bak。已有钩子且不是我们写的 → 停下来让人合，不覆盖（1042 的 .git/hooks 堆了 300+ .bak 是反面教材）。
const fs = require('fs');
const path = require('path');
const { git } = require('./lib.cjs');

const MARKER = 'deskmark-gate v1';

const HOOKS = {
  'pre-commit': '#!/bin/sh\n# ' + MARKER + ' —— 由 tools/gate/install-hooks.cjs 写入，勿手改\n' +
    'cd "$(git rev-parse --show-toplevel)" || exit 1\nexec node tools/gate/pre-commit.cjs\n',
  'commit-msg': '#!/bin/sh\n# ' + MARKER + ' —— 由 tools/gate/install-hooks.cjs 写入，勿手改\n' +
    'cd "$(git rev-parse --show-toplevel)" || exit 1\nexec node tools/gate/commit-msg-hook.cjs "$1"\n',
};

function main() {
  const toplevel = git(['rev-parse', '--show-toplevel']);
  if (toplevel.status !== 0) {
    process.stdout.write('这不是 git 仓库，先 git init。\n');
    process.exitCode = 1;
    return;
  }
  const dir = path.join(toplevel.out.trim(), '.git', 'hooks');
  fs.mkdirSync(dir, { recursive: true });
  let changed = 0;
  let refused = 0;
  Object.keys(HOOKS).forEach((name) => {
    const file = path.join(dir, name);
    const want = HOOKS[name];
    if (fs.existsSync(file)) {
      const have = fs.readFileSync(file, 'utf8');
      if (have === want) return;
      if (have.indexOf(MARKER) < 0) {
        process.stdout.write('[拒] ' + name + ' 已存在且不是本工具写的——请人工合并，不覆盖、不备份成 .bak\n');
        refused += 1;
        return;
      }
      changed += 1;
    } else {
      changed += 1;
    }
    fs.writeFileSync(file, want, { encoding: 'utf8', mode: 0o755 });
  });
  process.stdout.write(changed ? '钩子已装/更新 ' + changed + ' 个\n' : '钩子已是最新（幂等，没写第二份）\n');
  if (refused) process.exitCode = 1;
  return { changed, refused };
}

if (require.main === module) main();

module.exports = { main, HOOKS, MARKER };
