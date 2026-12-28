'use strict';
// 影响面速查：改这个文件会碰到谁。给的是线索不是结论（正则扫，不是 AST）。
const path = require('path');
const { ROOT, readText, walk } = require('./lib.cjs');
const { loadManifest } = require('./checks-tests.cjs');

function targetOf(arg) {
  if (!arg) return null;
  const clean = arg.replace(/^\.?\//, '');
  if (clean.indexOf('/') < 0) return [path.join('core', clean), path.join('picker', clean), path.join('plugins', clean), clean];
  return [clean];
}

function importers(files) {
  const hits = [];
  const all = walk('core').concat(walk('picker'), walk('plugins'), walk('tools'), walk('tests'));
  all.forEach((f) => {
    if (files.indexOf(f) >= 0) return;
    if (!/\.(cjs|js|mjs)$/.test(f)) return;
    const text = readText(f);
    const base = path.basename(files[0]);
    if (text.indexOf(base) >= 0) hits.push(f);
  });
  return hits;
}

function mentions(files) {
  const hits = [];
  walk('docs').concat(walk('schema')).forEach((f) => {
    if (!/\.(md|json)$/.test(f)) return;
    const text = readText(f);
    if (files.some((t) => text.indexOf(path.basename(t)) >= 0)) hits.push(f);
  });
  return hits;
}

function relatedTests(files) {
  const manifest = loadManifest();
  const dirs = new Set(files.map((f) => path.dirname(f)));
  return (manifest.tests || []).filter((t) => dirs.has(path.dirname(t.file)) || files.indexOf(t.file) >= 0);
}

function main(arg) {
  if (!arg) {
    process.stdout.write('用法：node tools/gate/impact.cjs <文件>\n');
    process.exitCode = 2;
    return;
  }
  const files = targetOf(arg).filter((f) => require('fs').existsSync(path.join(ROOT, f)));
  if (!files.length) {
    process.stdout.write('找不到 ' + arg + '；给相对路径（如 core/store.cjs）或裸文件名（core/picker/plugins 里找）\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write('目标：' + files.join(', ') + '\n');
  process.stdout.write('  引用它的代码：\n');
  const im = importers(files);
  im.length ? im.forEach((f) => process.stdout.write('    - ' + f + '\n')) : process.stdout.write('    （无）\n');
  process.stdout.write('  提到它的文档/契约：\n');
  const me = mentions(files);
  me.length ? me.forEach((f) => process.stdout.write('    - ' + f + '\n')) : process.stdout.write('    （无）\n');
  process.stdout.write('  同目录已登记的测试：\n');
  const te = relatedTests(files);
  te.length ? te.forEach((t) => process.stdout.write('    - ' + t.file + '（链：' + t.chain + '）\n')) : process.stdout.write('    （无——改完必须补，DM-005）\n');
  process.stdout.write('  出口：改契约先改 schema/ 与 docs/contract/，同笔带上测试（DM-004）\n');
}

if (require.main === module) main(process.argv.slice(2)[0]);

module.exports = { importers, mentions, relatedTests };
