'use strict';
// 对拍 Gemini T5b 的 H-2（祖先链倒序/截断、rootHwnd 缺失）与 H-3（子控件拿不到窗口标题）。
// 判据照抄对方原文：
//   H-2 活＝深层样本截断率 ≥40% 或 rootHwnd 缺失率 ≥25%；两项均 <10% 即死。
//   H-3 活＝≥50% 的点 windowTitle 为空而 Win32 独立回读的根标题非空；<15% 即死。
// 对方要求 4 类靶子（沙箱/记事本/资源管理器/Edge）共 40 点。本腿跑前三类：
//   Edge 要新开真实浏览器窗、且会动到团长正在用的东西，先留空并如实记"没测到"。
// 隐私：外部应用的控件 name 只记长度不记内容，本仓库脚本不落任何他屏文字。
// 复算：node tests/exp-h23-deep.cjs
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');
const { runProbe, toTarget } = require('../picker/pick.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'deep');
const FIND = path.join(H.ROOT, 'tests', 'fixtures', 'find-window.ps1');
const rows = [];

// 上一版把网格点撒到 x=2370（屏宽只有 2048），因为记事本还原态矩形超出屏幕：
// 那些点探到的是隔壁窗口，读数全废。撒点前先把点夹回真实桌面范围。
function deskBox() {
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FIND, '-Title', 'zz-no-such-window'],
    { encoding: 'utf8', timeout: 60000 });
  const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  try {
    const j = JSON.parse(line);
    const v = j.virtual || j.primary || null;
    if (v && v.w > 0) return { x: v.x, y: v.y, w: v.w, h: v.h };
  } catch (_e) { /* 拿不到就不夹 */ }
  return null;
}
const DESK = deskBox();
console.log('桌面物理边界（DPI 感知回读）：' + JSON.stringify(DESK));
const M = 8;

function findWindow(title) {
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FIND, '-Title', title, '-Contains'],
    { encoding: 'utf8', timeout: 60000 });
  const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  if (!line || line.charAt(0) !== '{') return null;
  const j = JSON.parse(line);
  const w = (j.windows || [])[0];
  if (!w) return null;
  return { handle: w.hwnd, x: w.x, y: w.y, w: w.w, h: w.h, rect: w.x + ',' + w.y + ',' + w.w + ',' + w.h };
}

function closeWindow(handle) {
  const code = 'Add-Type -MemberDefinition "[DllImport(\\"user32.dll\\")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);" -Name PM -Namespace Dmk | Out-Null; [void][Dmk.PM]::PostMessage([IntPtr]' + handle + ', 0x0010, [IntPtr]0, [IntPtr]0)';
  cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', code], { encoding: 'utf8', timeout: 45000 });
}

function winRect(hwnd) {
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(H.ROOT, 'tests', 'fixtures', 'win-rect.ps1'), '-Handle', String(hwnd)],
    { encoding: 'utf8', timeout: 60000 });
  const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
  const p = line.split('|');
  return { rect: p[0] || '', selfTitle: p[1] || '', rootHwnd: p[2] || '', rootTitle: p[3] || '' };
}

function winRectAtPoint(x, y) {
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(H.ROOT, 'tests', 'fixtures', 'win-rect.ps1'), '-X', String(x), '-Y', String(y)],
    { encoding: 'utf8', timeout: 60000 });
  const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
  const p = line.split('|');
  return { rect: p[0] || '', selfTitle: p[1] || '', rootHwnd: p[2] || '', rootTitle: p[3] || '' };
}

// 一个点的完整读数：外部窗只留长度，不留内容
function probeAt(target, x, y, foreign) {
  let raw;
  try { raw = runProbe({ x: x, y: y }); } catch (e) { return null; }
  const shaped = toTarget(raw);
  const anc = (shaped.element.ancestors) || [];
  const indep = winRectAtPoint(x, y);
  const last = anc.length ? String(anc[anc.length - 1].controlType || '') : '';
  const r = {
    app: target,
    x: x, y: y,
    controlType: String(raw.controlType || '').replace(/^ControlType\./, ''),
    framework: String(raw.framework || ''),
    aid: String(raw.automationId || ''),
    aidReal: String(((shaped.element || {}).automationId) || ''),
    nameLen: String(raw.name || '').length,
    name: foreign ? '' : String(raw.name || '').slice(0, 24),
    classLen: String(raw.className || '').length,
    ancestors: (raw.ancestors || []).length,
    ancestorsKept: anc.length,
    ancLast: last,
    rootHwnd: String(raw.rootHwnd || ''),
    windowTitle: String(raw.windowTitle || ''),
    indepRootHwnd: indep.rootHwnd,
    indepRootTitleLen: (indep.rootTitle || '').length,
    indepRootTitle: foreign ? '' : indep.rootTitle,
    scale: raw.scale,
    monitor: String(raw.monitor || ''),
    structurePath: (require('../core/annotation.cjs').buildAnchors(shaped).parts || {}).structurePath || '',
  };
  // 走满 6 条且这 6 条里没有顶层窗口＝窗口那一层被截掉了（比看 controlType 靠谱：WinForms 全是 Pane）
  r.ancHasRoot = !!raw.rootHwnd && (raw.ancestors || []).some((a) => String(a.nativeWindowHandle || '') === String(raw.rootHwnd));
  r.ancHasTitle = !!raw.windowTitle && (raw.ancestors || []).some((a) => String(a.name || '') === String(raw.windowTitle));
  r.truncated = r.ancestors >= 6 && !r.ancHasRoot;
  r.rootMissing = r.rootHwnd === '' || r.rootHwnd === '0';
  r.rootMismatch = r.rootHwnd !== '' && r.indepRootHwnd !== '' && String(r.rootHwnd) !== String(r.indepRootHwnd);
  r.titleEmptyRootHas = r.windowTitle === '' && r.indepRootTitleLen > 0;
  rows.push(r);
  console.log('  [' + target + '] ' + String(x) + ',' + String(y) + ' ct=' + r.controlType.padEnd(9) +
    ' aid="' + r.aidReal + '" nameLen=' + r.nameLen + ' anc=' + r.ancestors + '(留' + r.ancestorsKept + ') 末=' + r.ancLast +
    ' rootHwnd=' + (r.rootHwnd || '空') + '/' + (r.indepRootHwnd || '空') + ' 标题="' + (foreign ? '（外部窗只记长度 ' + r.indepRootTitleLen + '）' : r.windowTitle) + '"' +
    ' 链含顶层窗=' + (r.ancHasRoot ? '是' : '否') + ' 截断=' + (r.truncated ? '是' : '否') + ' 标题空而根有=' + (r.titleEmptyRootHas ? '是' : '否'));
  return r;
}

function grid(win, cols, rowsN, inset) {
  const pts = [];
  const b = win.rect ? win.rect.split(',') : [win.x, win.y, win.w, win.h];
  const x0 = Number(b[0]), y0 = Number(b[1]), w = Number(b[2]), h = Number(b[3]);
  for (let j = 0; j < rowsN; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const px = x0 + Math.round(((i + 0.5) / cols) * w);
      const py = y0 + Math.round(inset + ((j + 0.5) / rowsN) * (h - inset));
      if (DESK && (px < DESK.x + M || py < DESK.y + M || px > DESK.x + DESK.w - M || py > DESK.y + DESK.h - M)) continue;
      pts.push([px, py]);
    }
  }
  return pts;
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  let sandbox = null;

  console.log('=== 靶子 1：我自己的沙箱窗（10 个已知控件）===');
  sandbox = H.spawnForm({ outDir: OUT, name: 'deep', left: 90, top: 60, width: 640, height: 640, title: '深层对拍靶窗', deep: true });
  for (const p of sandbox.info.parts) {
    probeAt('sandbox', p.rect.x + Math.floor(p.rect.w / 2), p.rect.y + Math.floor(p.rect.h / 2), false);
  }

  console.log('');
  // 上一轮 closeWindow 没生效，留下过一扇 dmk-deep-note.txt：标题带我的固定串，先按标题清掉再开新的，
  // 否则 findWindow 会抓到那扇旧的（文件已被 rmSync 删掉，读数全错）。
  ['dmk-deep-note.txt', 'dmkdeepdir'].forEach((key) => {
    const stale = findWindow(key);
    if (stale) { console.log('  清掉上一轮残留靶窗：' + key + ' hwnd=' + stale.handle); closeWindow(stale.handle); }
  });
  H.wait(1200);
  console.log('=== 靶子 2：记事本（我自己新起一份，关窗时只关我这扇）===');
  const note = path.join(OUT, 'dmk-deep-note.txt');
  fs.writeFileSync(note, 'DeskMark deep probe fixture.\nThis file belongs to the experiment, not to any user.\n');
  const notepad = cp.spawn('notepad.exe', [note], { stdio: 'ignore', detached: true });
  notepad.unref();
  H.wait(3500);
  const nw = findWindow('dmk-deep-note.txt');
  if (!nw) {
    console.log('  没找到记事本窗口，这条腿记"没测到"');
  } else {
    console.log('  记事本窗 handle=' + nw.handle + ' rect=' + nw.rect);
    for (const pt of grid(nw, 4, 3, 40).slice(0, 12)) probeAt('notepad', pt[0], pt[1], true);
    closeWindow(nw.handle);
  }

  console.log('');
  console.log('=== 靶子 3：资源管理器（我自己建一个临时目录，开一扇新窗）===');
  const dir = path.join(OUT, 'dmkdeepdir');
  fs.mkdirSync(dir, { recursive: true });
  ['alpha.txt', 'bravo.txt', 'charlie.txt'].forEach((f) => fs.writeFileSync(path.join(dir, f), 'x\n'));
  const exp = cp.spawn('explorer.exe', [dir], { stdio: 'ignore', detached: true });
  exp.unref();
  H.wait(3500);
  const ew = findWindow('dmkdeepdir');
  if (!ew) {
    console.log('  没找到资源管理器窗口，这条腿记"没测到"');
  } else {
    console.log('  资源管理器窗 handle=' + ew.handle + ' rect=' + ew.rect);
    for (const pt of grid(ew, 4, 3, 90).slice(0, 12)) probeAt('explorer', pt[0], pt[1], true);
    closeWindow(ew.handle);
  }

  H.killForm(sandbox.rec);

  const n = rows.length;
  const count = (f) => rows.filter(f).length;
  const deep = rows.filter((r) => r.ancestors >= 6);
  const byApp = {};
  rows.forEach((r) => { byApp[r.app] = (byApp[r.app] || 0) + 1; });
  const truncRate = deep.length ? count((r) => r.truncated) / deep.length : 0;
  const missRate = count((r) => r.rootMissing) / (n || 1);
  const titleRate = count((r) => r.titleEmptyRootHas) / (n || 1);
  const aidRate = count((r) => r.aidReal !== '') / (n || 1);
  const pane = count((r) => r.controlType === 'Pane') / (n || 1);
  const mismatch = count((r) => r.rootMismatch) / (n || 1);

  console.log('');
  console.log('=== 判据读数（样本 ' + n + ' 点：' + Object.keys(byApp).map((k) => k + ' ' + byApp[k]).join(', ') + '）===');
  console.log('  触到 6 层上限的深层点：' + deep.length + '/' + n + '；其中末项不是 Window（＝真截断）：' + count((r) => r.truncated) + '/' + deep.length + ' = ' + Math.round(truncRate * 100) + '%');
  console.log('  rootHwnd 缺失：' + count((r) => r.rootMissing) + '/' + n + ' = ' + Math.round(missRate * 100) + '%');
  console.log('  probe.rootHwnd 与 Win32 GetAncestor(GA_ROOT) 不一致：' + count((r) => r.rootMismatch) + '/' + n + ' = ' + Math.round(mismatch * 100) + '%');
  console.log('  H-2 判据（截断率 ≥40% 或 rootHwnd 缺失率 ≥25% 即活；两项 <10% 即死）：' + (truncRate >= 0.4 || missRate >= 0.25 ? 'H-2 活' : (truncRate < 0.1 && missRate < 0.1 ? 'H-2 死' : 'H-2 中间态')));
  const ownRows = rows.filter((r) => r.app === 'sandbox');
  const titleExact = ownRows.filter((r) => r.windowTitle !== '' && r.windowTitle === r.indepRootTitle).length;
  const titleWrong = ownRows.filter((r) => r.windowTitle !== '' && r.windowTitle !== r.indepRootTitle).length;
  console.log('  我拥有的靶窗上 windowTitle 命中真标题：' + titleExact + '/' + ownRows.length + '；写成控件自己的标题：' + titleWrong + '/' + ownRows.length + '；空：' + ownRows.filter((r) => r.windowTitle === '').length + '/' + ownRows.length);
  console.log('  windowTitle 空而独立回读的根标题非空：' + count((r) => r.titleEmptyRootHas) + '/' + n + ' = ' + Math.round(titleRate * 100) + '%');
  console.log('  H-3 判据（≥50% 即活；<15% 即死）：' + (titleRate >= 0.5 ? 'H-3 活' : (titleRate < 0.15 ? 'H-3 死' : 'H-3 中间态')));
  console.log('  祖先链里能走到顶层窗口的点：' + count((r) => r.ancHasRoot) + '/' + n + '；标题在链里可见：' + count((r) => r.ancHasTitle) + '/' + n);
  const byAppTrunc = Object.keys(byApp).map((k) => k + ' ' + rows.filter((r) => r.app === k && r.truncated).length + '/' + byApp[k]).join(', ');
  console.log('  截断按靶子分：' + byAppTrunc);
  console.log('  真拿到非空 AutomationId：' + count((r) => r.aidReal !== '') + '/' + n + ' = ' + Math.round(aidRate * 100) + '%（exact 档的前提）');
  console.log('  命中的控件类型是 Pane（＝落在 HWND 包装层，不是控件本身）：' + count((r) => r.controlType === 'Pane') + '/' + n + ' = ' + Math.round(pane * 100) + '%');
  console.log('  scale 取值集合：' + JSON.stringify(Array.from(new Set(rows.map((r) => String(r.scale))))) + '（H-4 口径对照用，动态缩放未测）');
  console.log('  没测到的部分：Edge 外壳（要新开真实浏览器窗，未动）；跨机/换分辨率（本机单屏）');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), n, truncRate, missRate, titleRate, aidRate, pane, mismatch, rows }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('H23: ERROR ' + e.message);
  process.exitCode = 2;
}
