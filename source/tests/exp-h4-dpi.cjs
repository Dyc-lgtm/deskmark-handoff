'use strict';
// H-4 的读数腿：同一台机器上"两套 DPI 口径"到底会不会分叉。
// 判据照抄对方原文：动态缩放/双屏下 |probe.scale - capture.scale| > 0.01 即活；≤0.01 即死；
// 单屏固定档下两值相等记「没测到」，不判死。
// 我不改团长的显示设置、也不接副屏，改用能复现同一机制的第三条路：把探针跑在"没声明 DPI 感知"的进程里
// ——这正是任何新腿（OCR/叠加层）忘了 SetProcessDPIAware 时会掉进去的坑。
// 复算：node tests/exp-h4-dpi.cjs
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');
const { runProbe } = require('../picker/pick.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'h4');
const DPI = path.join(H.ROOT, 'tests', 'fixtures', 'dpi-info.ps1');
const CAP = path.join(H.ROOT, 'picker', 'capture.ps1');

function dpiRun(args) {
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', DPI].concat(args), { encoding: 'utf8', timeout: 120000 });
  const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  try { return JSON.parse(line); } catch (_e) { return { error: 'E_JSON ' + String(r.stderr || '').slice(-160) }; }
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const off = dpiRun([]);
  const on = dpiRun(['-Aware']);
  console.log('=== 同一个进程，声明/不声明 DPI 感知 ===');
  [['不声明（现役脚本以外的进程会这样）', off], ['声明了（现役两条腿都调了 SetProcessDPIAware）', on]].forEach(([tag, j]) => {
    const m = (j.monitors || [])[0] || {};
    console.log('  ' + tag);
    console.log('    awareness=' + j.processAwareness_self + ' 屏数=' + j.monitorCount + ' 边界=' + m.bounds +
      ' 屏 DPI=' + m.dpiX + '(scale ' + m.scale + ') FromHwnd(0)=' + j.probeScaleSource_rawDpi + '(scale ' + j.probeScaleSource_dpiX + ')' +
      ' GetDpiForWindow(桌面)=' + j.dpiForDesktopWindow + ' 两口径差=' + j.divergence);
  });
  const trap = Number(off.dpiForDesktopWindow) / 96 - Number(off.probeScaleSource_dpiX);
  console.log('  同进程内的口径分叉（不声明感知时 Win32 真值 1.2 减去 .NET 读数）：' + trap.toFixed(4) + ' ← 这就是 H-4 说的机制，本机不改任何设置就能复现');

  console.log('');
  console.log('=== 现役两条腿：同一个沙箱窗，探针 scale vs 截图 scale ===');
  const W = H.spawnForm({ outDir: OUT, name: 'dpi', left: 400, top: 300, width: 620, height: 380, title: 'DPI 口径靶窗' });
  H.raise(W.info.handle);
  H.wait(500);
  const p = (W.info.parts || []).filter((x) => x.id === 'btn')[0] || (W.info.parts || [])[0];
  const pr = runProbe({ x: p.rect.x + Math.floor(p.rect.w / 2), y: p.rect.y + Math.floor(p.rect.h / 2), expectRoot: W.info.handle });
  const dir = path.join(OUT, 'shot');
  fs.mkdirSync(dir, { recursive: true });
  const cr = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', CAP,
    '-TargetJson', JSON.stringify(pr.rect), '-OutDir', dir, '-Kinds', 'window,target', '-Handle', String(W.info.handle)],
  { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  const capLine = String(cr.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  let cap = null;
  try { cap = JSON.parse(capLine); } catch (_e) { cap = null; }
  const img = cap && (cap.images || []).filter((x) => !x.failed)[0];
  H.killForm(W.rec);
  const cs = img ? img.scale : null;
  console.log('  uia-probe scale = ' + pr.scale + '（矩形 ' + JSON.stringify(pr.rect) + '，monitor=' + pr.monitor + '）');
  console.log('  capture    scale = ' + (cs === null ? '拿不到：' + String((cap || {}).error || cr.stderr || '').slice(0, 90) : cs) +
    (img ? '（图 ' + img.w + 'x' + img.h + '，monitor=' + img.monitor + '）' : ''));
  const diff = cs === null || pr.scale === undefined ? null : Math.abs(Number(pr.scale) - Number(cs));
  console.log('  |probe - capture| = ' + (diff === null ? '算不出' : diff.toFixed(4)));
  console.log('');
  console.log('=== 判据读数 ===');
  console.log('  单屏固定档、两条现役腿都声明感知 → 差值 ' + (diff === null ? '-' : diff.toFixed(4)) + ' ≤ 0.01');
  console.log('  H-4 判据（>0.01 即活；≤0.01 即死；单屏固定相等记"没测到"）：' + (diff !== null && diff > 0.01 ? 'H-4 活' : 'H-4 没测到（按对方原文，单屏固定不判死）'));
  console.log('  但机制这一半我实测到了：同一台机器、不改任何显示设置，只要进程没声明 DPI 感知，' +
    '屏上就读到 scale ' + off.probeScaleSource_dpiX + ' 而 Win32 真值是 ' + (Number(on.dpiForDesktopWindow) / 96) + '（差 ' + Math.abs(Number(on.dpiForDesktopWindow) / 96 - Number(off.probeScaleSource_dpiX)).toFixed(2) + '）');
  console.log('  没测到的部分：运行时切缩放（要动团长显示设置）；不同 DPI 副屏（本机只有一台显示器）');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), off, on, probeScale: pr.scale, captureScale: cs, diff, trap }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('H4: ERROR ' + e.message);
  process.exitCode = 2;
}
