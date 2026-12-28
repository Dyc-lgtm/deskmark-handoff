'use strict';
// 活体腿：真起一个我们自己的窗口，真截一次屏，再把像素读回来对答案。
// 不进闸门清单（要真人登录的桌面会话，CI 上跑不了），但交付时要能一条命令复算：node tests/live-capture.cjs
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { runCapture } = require('../picker/capture.cjs');

const ROOT = path.join(__dirname, '..');
const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const OUT = path.join(ROOT, 'var', 'out', 'live');
const SHOTS = path.join(OUT, 'shots');
const FORM_LOG = path.join(OUT, 'form.json');
const DONE = path.join(OUT, 'done.flag');
const FORM = path.join(ROOT, 'tests', 'fixtures', 'sandbox-form.ps1');
const PROBE_PNG = path.join(ROOT, 'tests', 'fixtures', 'probe-png.ps1');
const CONTEXT = 220;
const failures = [];
const notes = [];

function check(cond, msg) {
  if (cond) notes.push('  ok  ' + msg);
  else failures.push(msg);
  return cond;
}

function psScript(file, args) {
  const r = cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file].concat(args), {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20000,
  });
  const line = String(r.stdout || '').split(/\r?\n/).filter(Boolean).pop();
  if (r.status !== 0 || !line) throw new Error('E_PS: ' + file + ' -> ' + String(r.stderr || '').split(/\r?\n/)[0]);
  return JSON.parse(line);
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  // 每次跑换个落点：上一轮残留的窗口若压在同一块像素上，读数就成了假的（本机实测被这么坑过一次）
  const left = 260 + (process.pid % 7) * 26;
  const top = 220 + (process.pid % 5) * 24;
  const log = fs.openSync(FORM_LOG, 'w');
  const child = cp.spawn(PS, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FORM,
    '-DoneFile', DONE, '-TimeoutMs', '60000', '-Left', String(left), '-Top', String(top),
  ], {
    stdio: ['ignore', log, 'ignore'],
    windowsHide: false,
  });
  child.on('error', (e) => {
    throw new Error('E_FORM_SPAWN: ' + e.message);
  });
  let form = null;
  const t0 = Date.now();
  while (!form && Date.now() - t0 < 20000) {
    const txt = fs.existsSync(FORM_LOG) ? fs.readFileSync(FORM_LOG, 'utf8').trim() : '';
    const line = txt.split(/\r?\n/).filter(Boolean).pop();
    if (line && line.charAt(0) === '{') {
      form = JSON.parse(line);
    } else {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
  if (!form) {
    try { child.kill(); } catch (_e) { /* gone */ }
    throw new Error('E_FORM_TIMEOUT: 沙箱窗口没报出自己的坐标');
  }
  notes.push('  沙箱窗口 window=' + JSON.stringify(form.window) + ' target=' + JSON.stringify(form.target));
  let cap;
  try {
    const t1 = Date.now();
    // 故意传"子控件自己的句柄"：WinForms 每个控件都有 HWND，不做 GA_ROOT 上溯就会截成元素那块
    cap = runCapture({ rect: form.target, handle: form.panelHandle || form.handle, outDir: SHOTS, kinds: 'target,context,window', context: CONTEXT });
    notes.push('  截图耗时 ' + (Date.now() - t1) + 'ms（探针自报 ' + cap.tookMs + 'ms）');
  } finally {
    fs.writeFileSync(DONE, '1');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600);
    try { child.kill(); } catch (_e) { /* already gone */ }
    fs.closeSync(log);
  }

  const byKind = {};
  (cap.images || []).forEach((i) => { byKind[i.kind] = i; });
  ['target', 'context', 'window'].forEach((k) => {
    const im = byKind[k] || {};
    check(!im.failed, k + '.png 抓成功（reason=' + (im.reason || '-') + '）');
    check(im.bytes > 100, k + '.png 有字节（' + (im.bytes || 0) + 'B；纯色小块压得就这么点，别拿字节数当质量）');
    check(im.allBlack !== true, k + '.png 不是整帧全黑');
    check(/^sha1:[0-9a-f]{40}$/.test(im.sha1 || ''), k + '.png 带可复算的 sha1');
  });
  check(byKind.target && byKind.target.w === form.target.w, 'target 宽等于元素宽（' + (byKind.target || {}).w + ' vs ' + form.target.w + '）');
  check(byKind.context && byKind.context.marked === true, 'context 已画红框');
  check(byKind.context && byKind.context.w > byKind.target.w, 'context 比 target 大一圈，看得出周边');
  check(byKind.window && byKind.window.w >= form.window.w - 2, 'window 抓到了整窗（' + (byKind.window || {}).w + ' vs ' + form.window.w + '）');
  check(!!byKind.target.monitor && /DISPLAY/.test(byKind.target.monitor), '每张图标了是哪块屏（' + (byKind.target || {}).monitor + ' @' + (byKind.target || {}).scale + '）');
  check(Number.isFinite(byKind.target.scale) && byKind.target.scale > 1, '每张图带缩放倍率（这台是 1.25x，缺了坐标就没法复算）');

  // 像素对答案：坐标签错一位，红框或蓝块就不在该在的地方
  const tpx = psScript(PROBE_PNG, ['-File', path.join(SHOTS, 'target.png'), '-X', '60', '-Y', '40']);
  check(tpx.r < 90 && tpx.b > 140, 'target 里那块蓝在（r=' + tpx.r + ' g=' + tpx.g + ' b=' + tpx.b + '）');
  const cframe = psScript(PROBE_PNG, ['-File', path.join(SHOTS, 'context.png'), '-X', String(CONTEXT), '-Y', String(CONTEXT + 20)]);
  check(cframe.r > 180 && cframe.g < 90 && cframe.b < 90, 'context 的红框压在元素边上（r=' + cframe.r + ' g=' + cframe.g + ' b=' + cframe.b + '）');
  const cblue = psScript(PROBE_PNG, ['-File', path.join(SHOTS, 'context.png'), '-X', String(CONTEXT + 62), '-Y', String(CONTEXT + 42)]);
  check(cblue.b > 140 && cblue.r < 90, 'context 里同一块蓝挪到了放大后的坐标（r=' + cblue.r + ' g=' + cblue.g + ' b=' + cblue.b + '）');
  const cwhite = psScript(PROBE_PNG, ['-File', path.join(SHOTS, 'context.png'), '-X', String(CONTEXT + 300), '-Y', String(CONTEXT + 200)]);
  check(cwhite.r > 200 && cwhite.g > 200, '红框外仍是沙箱窗口的白底（没截到别人的桌面）');

  console.log('node tests/live-capture.cjs 活体读数：');
  notes.forEach((n) => console.log(n));
  failures.forEach((f) => console.log('  X ' + f));
  if (failures.length) {
    console.log('LIVE: FAIL ' + failures.length + ' 条不对，包在 ' + SHOTS);
    process.exitCode = 1;
    return;
  }
  console.log('LIVE: PASS 截图装袋在真屏幕上站得住，样本在 ' + SHOTS);
}

try {
  main();
} catch (e) {
  console.log('LIVE: ERROR ' + e.message);
  process.exitCode = 2;
}
