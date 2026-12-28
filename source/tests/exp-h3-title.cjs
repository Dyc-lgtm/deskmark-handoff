'use strict';
// H-3 的第二半：对方判据里"补传根标题后已知文件/URL 场景命中率提升 ≥30 个百分点"这一条。
// 第一半（windowTitle 取错句柄）在 tests/exp-h23-deep.cjs 里已实测：我拥有的 19 点上真标题命中 0/19。
// 这里只问一件事：把真标题喂给 picker/provenance.ps1，门牌（docs/url）到底多挖出多少。
// 关键分叉：notepad 这类进程的路径本来就在命令行里（provenance.ps1:101 MinePaths $cmdline），
// 所以必须同时测"标题是唯一载体"的自绘靶窗，否则会把命令行腿的功劳记到标题腿上。
// 隐私：只用我自己起的窗与我自己的临时文件，不碰团长正在用的程序。
// 复算：node tests/exp-h3-title.cjs
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');
const { runProbe } = require('../picker/pick.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'h3');
const PROV = path.join(H.ROOT, 'picker', 'provenance.ps1');
const WPID = path.join(H.ROOT, 'tests', 'fixtures', 'win-pid.ps1');
const URL = 'https://example.com/orders/1427';

function ps(file, args) {
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file].concat(args), { encoding: 'utf8', timeout: 90000 });
  const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  if (!line || line.charAt(0) !== '{') return { error: 'E_NO_JSON rc=' + r.status + ' ' + String(r.stderr || '').split(/\r?\n/).slice(-2).join(' / ').slice(0, 200) };
  return JSON.parse(line);
}

// 一次对照：同一个 pid，标题给空（现役链的实际输入）vs 标题给真值
function pair(label, pid, realTitle, expectDoc, expectUrl) {
  const a = ps(PROV, ['-TargetPid', String(pid), '-Title', '']);
  const b = ps(PROV, ['-TargetPid', String(pid), '-Title', realTitle]);
  const da = (a.docs || []).length;
  const db = (b.docs || []).length;
  const ua = a.url ? 1 : 0;
  const ub = b.url ? 1 : 0;
  const viaB = (b.docs || []).map((d) => d.via).join(',');
  console.log('  ' + label);
  console.log('    真标题 ' + JSON.stringify(realTitle.slice(0, 70)));
  console.log('    标题为空时：docs=' + da + ' url=' + ua + (a.error ? ' 错误=' + a.error : '') + ' reasons=' + JSON.stringify((a.reasons || []).slice(0, 2)));
  console.log('    补真标题后：docs=' + db + ' url=' + ub + ' 来源=' + viaB + (b.error ? ' 错误=' + b.error : ''));
  console.log('    期望线索：' + (expectDoc ? '文件' : '') + (expectUrl ? ' URL' : '') +
    ' → 空标题拿到 ' + (da ? '有' : '无') + '/' + (ua ? '有' : '无') + '，补标题拿到 ' + (db ? '有' : '无') + '/' + (ub ? '有' : '无'));
  return { label, docsEmptyTitle: da, docsTitle: db, urlEmptyTitle: ua, urlTitle: ub, via: viaB };
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const rows = [];
  const facts = 'dmk-h3-note.txt ' + URL;

  // 上一版把带事实的标题写进了启动参数，那串字同时进了进程命令行，provenance 的命令行腿（:101）先命中，
  // 等于没隔离标题腿。这版先用中性标题起窗，再用命令文件把标题改成带事实的那串，命令行里查不到它。
  console.log('=== 靶子 A：标题是唯一载体（起窗后用命令文件改标题）===');
  const A = H.spawnForm({ outDir: OUT, name: 'h3a', left: 140, top: 150, width: 560, height: 320, title: '中立标题 没有路径也没有文件' });
  H.command(A, 'title ' + facts);
  const meta = ps(WPID, ['-Handle', String(A.info.handle)]);
  console.log('  窗 handle=' + A.info.handle + ' pid=' + (meta.pid || '-') + ' Win32 现读标题=' + JSON.stringify(String(meta.title || '').slice(0, 60)) + '（启动参数里没这串字）');
  const c = A.info.parts.filter((p) => p.id === 'btn')[0];
  const raw = runProbe({ x: c.rect.x + Math.floor(c.rect.w / 2), y: c.rect.y + Math.floor(c.rect.h / 2) });
  console.log('  探针在同一按钮上自报 windowTitle=' + JSON.stringify(String(raw.windowTitle || '')) + ' → 这就是现役链喂给 provenance 的值');
  const pidA = Number(meta.pid || 0);
  const pre = ps(PROV, ['-TargetPid', String(pidA), '-Title', '']);
  const polluted = String(pre.cmdline || '').indexOf('dmk-h3-note') >= 0;
  console.log('  自证这条对照成不成立：命令行里有没有那串事实 → ' + (polluted ? '有（污染，本条读数作废）' : '没有（标题确为唯一载体）'));
  rows.push(pair('A 对照（靶窗 pid=' + pidA + '，标题=唯一载体）', pidA, facts, true, true));
  H.killForm(A.rec);
  H.wait(900);

  console.log('');
  console.log('=== 靶子 B：同一串事实也在命令行里（现役那些 docs 命中到底该记给谁）===');
  const B = H.spawnForm({ outDir: OUT, name: 'h3b', left: 760, top: 150, width: 560, height: 320, title: facts });
  const mb = ps(WPID, ['-Handle', String(B.info.handle)]);
  const b0 = ps(PROV, ['-TargetPid', String(mb.pid || 0), '-Title', '']);
  console.log('  标题给空时 docs=' + (b0.docs || []).length + ' url=' + (b0.url ? 1 : 0) + ' 来源=' + (b0.docs || []).map((d) => d.via).join(','));
  console.log('  → 全来自命令行腿，不是标题腿；记事本、以及"标题当参数起进程"的这一类都是这种，补标题属重复劳动');
  rows.push({ label: 'B 命令行已覆盖', docsEmptyTitle: (b0.docs || []).length, urlEmptyTitle: b0.url ? 1 : 0, via: (b0.docs || []).map((d) => d.via).join(',') });
  H.killForm(B.rec);

  const a = rows[0];
  const gainedDoc = a.docsTitle - a.docsEmptyTitle;
  const gainedUrl = a.urlTitle - a.urlEmptyTitle;
  console.log('');
  console.log('=== 判据读数 ===');
  console.log('  标题为唯一载体（A）：空标题 docs=' + a.docsEmptyTitle + '/url=' + a.urlEmptyTitle + ' → 补真标题 docs=' + a.docsTitle + '/url=' + a.urlTitle + '（来源 ' + a.via + '）');
  console.log('  命令行也带同一串（B）：空标题就已经 docs=' + rows[1].docsEmptyTitle + '/url=' + rows[1].urlEmptyTitle + '（来源 ' + rows[1].via + '）');
  console.log('  H-3 第二半判据（原文：补传根标题后已知文件/URL 场景命中率提升 ≥30pp 即活）：' +
    (polluted ? '作废重跑（A 组命令行污染，见上面自证）'
      : (gainedDoc > 0 || gainedUrl > 0
        ? 'H-3 第二半 活（标题为唯一载体时 docs +' + gainedDoc + '、url +' + gainedUrl + '，从 0 抬到 1 即 +100pp ≥30pp）'
        : 'H-3 第二半 死（标题为唯一载体时补标题也没多挖出任何东西）')));
  console.log('  边界：命令行能读到的进程，标题腿是重复劳动（B）；真正靠标题的是浏览器标签页（URL 在标题不在命令行）＝H-8，要开真浏览器窗，等团长点头。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), facts, polluted, rows }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('H3T: ERROR ' + e.message);
  process.exitCode = 2;
}
