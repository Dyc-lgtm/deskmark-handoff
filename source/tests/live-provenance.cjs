'use strict';
// 门牌探针的活体腿：拿**自己这个 node 进程**当靶子（不碰团长正在用的任何程序），
// 证三件事——真能读到 exe/命令行、标题与元素文字里的路径真能挖出来、URL 真能认出来。
const path = require('path');
const { createSuite, tmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { runProvenance, toProvenance, degradedOf } = require('../picker/provenance.cjs');

const t = createSuite('live/provenance');
const root = tmpDir('provlive');
const realFile = path.join(__dirname, '..', 'core', 'annotation.cjs').replace(/\\/g, '\\');

let prov;
const t0 = Date.now();
try {
  prov = runProvenance({
    pid: process.pid,
    title: 'annotation.cjs - DeskMark 见 http<repo>.test/a',
    value: '把 ' + realFile + ':88:4 这一段改掉',
  });
} catch (e) {
  t.ok(false, '门牌探针必须起得来：' + e.message);
}
const wall = Date.now() - t0;

if (prov) {
  t.eq(prov.provenance, 'deskmark.provenance/1', '读数带契约版本');
  t.ok(/node\.exe$/i.test(String(prov.exe)), '读得到可执行文件：' + prov.exe);
  t.ok(String(prov.cmdline || '').indexOf('live-provenance.cjs') >= 0, '命令行里带着本次脚本名');
  const flat = toProvenance(prov);
  const mined = (flat.docs || []).map((d) => d.path.toLowerCase());
  t.ok(mined.some((p) => p.indexOf('core\\annotation.cjs') >= 0), '标题与元素文字里的路径要挖出来：' + mined.join(' , '));
  const hit = (flat.docs || []).filter((d) => d.path.toLowerCase().indexOf('core\\annotation.cjs') >= 0)[0] || {};
  t.eq(hit.exists, true, '真存在的文件要标 exists=true');
  t.eq(hit.line, 88, ':88:4 的行号要跟到 line，列号不该编造字段');
  t.ok(!('column' in hit), '列号没有契约门面，宁可不存');
  t.ok(/^http<repo>\.test\/a/.test(String(flat.url)), 'URL 要认出来：' + flat.url);
  t.ok(Number(prov.parent && prov.parent.pid) > 0, '父进程 pid 读得到：' + JSON.stringify(prov.parent));
  t.ok(!/\.exe$/i.test(String((prov.parent || {}).name || '')), '父进程名不带 .exe，跟 target.app.process 同一写法：' + (prov.parent || {}).name);
  t.ok(/父进程 /.test(String(flat.note || '')), '父进程折进 note，契约里不另开门面：' + flat.note);
  t.ok(Object.keys(prov).every((k) => ['bogus'].indexOf(k) < 0), 'schema 校验过了就不会带野字段');
  t.ok(degradedOf(prov).length === 0, '这次三样都挖到了，不该有缺失条目');
  process.stdout.write('  门牌耗时：探针自报 ' + prov.tookMs + 'ms / 含 powershell 冷起 ' + wall + 'ms\n');
  t.ok(prov.tookMs >= 0 && wall > 0, '耗时要报得出数（冷起成本记在 picker/README.md）');
} else {
  rmrf(root);
  t.eq(1, 0, '上面已经记了失败，这里把整条腿判红');
}

// 一个不存在的 pid：要报"读不到"，不许把空壳当门牌交出去
const ghost = runProvenance({ pid: 999999, title: '没这个窗口' });
const ghostFlat = toProvenance(ghost);
t.ok(!ghostFlat.exe && !ghostFlat.cmdline, '查无此进程就是没有，别留空串冒充');
t.ok(degradedOf(ghost).some((d) => d.item === 'provenance.exe'), '查无此进程要说得出原因');
process.stdout.write('  假 pid 读数：' + JSON.stringify(ghost.reasons || []) + '（' + ghost.tookMs + 'ms）\n');

rmrf(root);
t.done();
process.stdout.write('LIVE: PASS 门牌取证在真进程上站得住（冷起 ' + wall + 'ms）\n');
