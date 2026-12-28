'use strict';
// 契约测试最小骨架：让每个测试文件只管断言，不管计数与退出码。
function createSuite(name) {
  const fails = [];
  let n = 0;
  function record(cond, label) {
    n += 1;
    if (!cond) fails.push(label);
    return cond;
  }
  return {
    ok(cond, label) {
      return record(!!cond, label);
    },
    eq(a, b, label) {
      return record(a === b, label + '（期望 ' + JSON.stringify(b) + '，实为 ' + JSON.stringify(a) + '）');
    },
    ne(a, b, label) {
      return record(a !== b, label + '（不该等于 ' + JSON.stringify(b) + '）');
    },
    throws(fn, code, label) {
      try {
        fn();
      } catch (e) {
        return record(String(e && e.message).indexOf(code) >= 0, label + '（抛的是 ' + String(e && e.message).slice(0, 80) + '）');
      }
      return record(false, label + '（没抛异常）');
    },
    done() {
      process.stdout.write(name + ': ' + (n - fails.length) + '/' + n + ' 通过\n');
      fails.forEach((f) => process.stdout.write('  ✗ ' + f + '\n'));
      if (fails.length) process.exitCode = 1;
      return fails.length === 0;
    },
  };
}

function tmpDir(prefix) {
  const fs = require('fs');
  const path = require('path');
  const os = require('os');
  const dir = path.join(os.tmpdir(), 'deskmark-' + prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function rmrf(dir) {
  try {
    require('fs').rmSync(dir, { recursive: true, force: true });
  } catch (_e) {
    /* 临时目录清不掉不影响判据 */
  }
}

// 闸门判据全部按仓库根拼相对路径，夹具必须落在同一棵盘树上；
// 目录名以点开头（不进 ownership 判据），且写进 .gitignore——万一清理失败，
// 残留的假凭据会被下一次 check 当场判红，属于"响亮失败"而不是静默躲过。
function repoTmpDir(prefix) {
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '..', '..', '.gate-selftest', prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

module.exports = { createSuite, tmpDir, repoTmpDir, rmrf };
