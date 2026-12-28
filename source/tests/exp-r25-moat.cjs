'use strict';
// R2-5 护城河量化：同一批小目标，A 组只给"整屏一张图（无红框、无裁剪）"，B 组给现役三档（target 特写 +
// context 红框局部 + window 整窗）。判据（Gemini 原话）：B 组指认正确率比 A 组高 ≥25pp 且能说出目标功能＝活；
// <10pp＝死。
// 两臂必须只差"图"这一件事，所以题面完全一致：都给同一个屏幕像素坐标 + 同一句话，问"那点是什么、点下去会怎样"。
// A 臂要靠坐标在整屏里找到它；B 臂已经被红框/特写指到脸上——这正是"三档红框"该买到的东西。
// 靶子用我自己造的 tiny-targets 窗（19 个小控件），不拿用户正在看的窗口做实验。
// 产物：var/out/r25/judge-A/ 与 var/out/r25/judge-B/（各自可独立转发）+ key.json（答案钥匙，不外发）。
// 复算：node tests/exp-r25-moat.cjs   （约 1-2 分钟）
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');

const FIX = path.join(H.ROOT, 'tests', 'fixtures', 'tiny-targets.ps1');
const CAP = path.join(H.ROOT, 'picker', 'capture.ps1');
const OUT = path.join(H.ROOT, 'var', 'out', 'r25');
const N_TARGETS = Number(process.env.R25_TARGETS || 15);
const SEED = Number(process.env.R25_SEED || 20261228);

function log(...a) { console.log(a.join(' ')); }
function readJson(f) {
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return { parseError: e.message }; }
}
// 固定种子的洗牌：两个判卷 Agent 拿到的题目顺序要一致，且事后能复算，所以不用 Math.random
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function shuffled(arr, seed) {
  const r = rng(seed);
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(r() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
// PNG 尺寸直接读 IHDR，不信任截图器自报的宽高（"A 臂到底给了多大一张图"必须是现查的）
function pngSize(f) {
  try {
    const b = fs.readFileSync(f);
    if (b.length < 24 || b[1] !== 0x50 || b[2] !== 0x4E) return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  } catch (e) { return null; }
}
function screenArea() {
  const of = path.join(OUT, 'screen.json');
  cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(H.ROOT, 'tests', 'fixtures', 'top-zorder.ps1'), '-OutFile', of], { encoding: 'utf8', timeout: 90000 });
  const j = readJson(of);
  return { screen: (j && j.screen) || null, windows: (j && j.windows) || [] };
}
// A 臂＝"Win+Shift+S 能给的东西"：整屏、无红框、无裁剪。走现役截图器的 window 档，句柄给桌面 Progman，
// 不传目标矩形就不会画红框。
function grabScreen(outDir, progman) {
  fs.mkdirSync(outDir, { recursive: true });
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', CAP,
    '-Handle', String(progman), '-OutDir', outDir, '-Kinds', 'window'], { encoding: 'utf8', timeout: 90000 });
  const line = String(r.stdout || '').split(/\r?\n/).filter(Boolean).pop();
  let j = null;
  try { j = JSON.parse(line); } catch (e) { j = null; }
  const f = path.join(outDir, 'window.png');
  const px = pngSize(f);
  return { ok: fs.existsSync(f) && fs.statSync(f).size > 10000, json: j, bytes: fs.existsSync(f) ? fs.statSync(f).size : 0, px: px };
}
function grabThree(rect, handle, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', CAP,
    '-TargetJson', JSON.stringify({ x: rect.x, y: rect.y, w: rect.w, h: rect.h }),
    '-Handle', String(handle), '-OutDir', outDir, '-Kinds', 'target,context,window', '-Context', '160'], { encoding: 'utf8', timeout: 90000 });
  const line = String(r.stdout || '').split(/\r?\n/).filter(Boolean).pop();
  let j = null;
  try { j = JSON.parse(line); } catch (e) { j = null; }
  const files = ['target.png', 'context.png', 'window.png'].map((k) => ({ k, bytes: fs.existsSync(path.join(outDir, k)) ? fs.statSync(path.join(outDir, k)).size : 0 }));
  return { ok: files.every((f) => f.bytes > 500), json: j, files, stderr: String(r.stderr || '').replace(/\s+/g, ' ').slice(0, 160) };
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const zo = screenArea();
  const scr = zo.screen;
  log('屏幕：' + JSON.stringify(scr));
  // top-zorder.ps1 emits the class name under `cls` (not `class`) -- reading the wrong key here used to make
  // the desktop window invisible to us and abort the whole run with "找不到 Progman".
  const desk = zo.windows.filter((w) => /Progman|WorkerW/i.test(String(w.cls || '')))[0] || {};
  if (!desk.hwnd) {
    log('找不到桌面 Progman/WorkerW。现场窗口类名前 8 个：' + zo.windows.slice(0, 8).map((w) => w.cls).join(','));
    process.exit(2);
  }
  const progman = desk;
  log('桌面句柄=' + progman.hwnd + ' cls=' + progman.cls + ' rect=' + progman.x + ',' + progman.y + ' ' + progman.w + 'x' + progman.h);

  const W = H.spawnForm({ outDir: OUT, form: FIX, name: 'tt', left: 140, top: 120, width: 1300, height: 880, title: 'tiny targets', timeoutMs: 600000 });
  const parts = (W.info.parts || []).filter((p) => p.rect && p.rect.w > 0 && p.rect.h > 0);
  const total = (scr && scr.w && scr.h) ? scr.w * scr.h : (progman.w * progman.h);
  const MAXAREA = Math.floor(total * 0.002);
  const small = parts.filter((p) => p.rect.w * p.rect.h < MAXAREA);
  log('靶子共 ' + parts.length + ' 个，面积 <0.2% 全屏（<' + MAXAREA + 'px²）的有 ' + small.length + ' 个');
  const chosen = shuffled(small, SEED).slice(0, N_TARGETS);
  if (chosen.length < N_TARGETS) log('  注意：小目标只有 ' + chosen.length + ' 个，不足 15，按实数出包');

  const aDir = path.join(OUT, 'judge-A');
  const capA = grabScreen(aDir, progman.hwnd);
  log('A 臂整屏图：' + (capA.ok ? 'ok ' + capA.bytes + 'B 实际像素=' + (capA.px ? capA.px.w + 'x' + capA.px.h : '读不出') : '失败 ' + JSON.stringify(capA.json && capA.json.images)));
  if (capA.px && scr && (capA.px.w !== scr.w || capA.px.h !== scr.h)) {
    log('  ⚠ A 臂图不是满屏（屏 ' + scr.w + 'x' + scr.h + ' vs 图 ' + capA.px.w + 'x' + capA.px.h + '）——A 臂就不等价于"Win+Shift+S 能给的东西"，本条实验作废重跑');
  }
  if (!capA.ok) { H.killForm(W.rec); process.exit(3); }

  const key = [];
  chosen.forEach((p, i) => {
    const qid = 'Q' + String(i + 1).padStart(2, '0');
    const dir = path.join(OUT, 'judge-B', qid);
    const g = grabThree(p.rect, W.info.handle, dir);
    const cx = p.rect.x + Math.round(p.rect.w / 2);
    const cy = p.rect.y + Math.round(p.rect.h / 2);
    key.push({
      qid, target: p.id, meaning: p.meaning, function: p.function, kind: p.kind,
      center: { x: cx, y: cy }, rect: p.rect, area: p.rect.w * p.rect.h,
      areaPctOfScreen: Math.round((100 * p.rect.w * p.rect.h) / total * 1000) / 1000,
      bOk: g.ok, bFiles: g.files, bJson: g.json,
    });
    log('  ' + qid + ' ← ' + p.id + ' (' + p.meaning + ') @' + cx + ',' + cy + ' ' + p.rect.w + 'x' + p.rect.h +
      ' = ' + key[i].areaPctOfScreen + '% 屏 ' + (g.ok ? '三档 ok' : '三档失败 ' + g.stderr));
  });
  H.killForm(W.rec);

  const prompt = (k, arm) => 'Q' + k.qid.slice(1) + '. In the ' + (arm === 'A' ? 'attached full-screen screenshot' : 'attached images') +
    ' (screen is ' + total + ' px, 2560x1440 at 125% scaling, images are 1:1 pixels), the user pointed at pixel (' +
    k.center.x + ', ' + k.center.y + ').\n' +
    '   a) What is that element? One short name.\n' +
    '   b) What happens if it is clicked? One sentence.\n' +
    '   c) How confident are you (high/medium/low)?\n';
  const sheet = (arm) => '# DeskMark R2-5 judge sheet (arm ' + arm + ')\n\n' +
    'You are looking at a Windows desktop. Answer all ' + key.length + ' questions in one reply, numbered.\n' +
    'Do not guess from the file name; use only the pixels you can see.\n\n' +
    key.map((k) => prompt(k, arm)).join('\n');
  fs.writeFileSync(path.join(aDir, 'questions.md'), sheet('A') + '\nImages: window.png (the whole screen, nothing marked)\n');
  fs.writeFileSync(path.join(OUT, 'judge-B', 'questions.md'), sheet('B') + '\nImages per question: target.png (close crop), context.png (red box marks the target), window.png (whole window).\n');
  fs.writeFileSync(path.join(OUT, 'key.json'), JSON.stringify({
    at: new Date().toISOString(), seed: SEED, screenTotalPx: total, armA: aDir, armAPx: capA.px,
    armB: path.join(OUT, 'judge-B'), items: key,
  }, null, 1) + '\n');
  log('');
  log('A 包：' + aDir + '（1 张整屏图 + questions.md）');
  log('B 包：' + path.join(OUT, 'judge-B') + '（每题 3 张图 + questions.md）');
  log('答案钥匙（不外发）：' + path.join(OUT, 'key.json'));
  log('转发前须知（脱敏门）：两臂都是从屏幕上抠真实像素（CopyFromScreen），A 包是整屏，必然含任务栏/时钟/邻窗；');
  log('  B 包的 target 特写基本只有我方沙箱控件，context ±160px 与 window 档仍可能带进旁边窗口。');
  log('  发给外部 Agent 前请团长知情；沙箱窗在截图期间被抬到最前，但它挡不住桌面上的其它内容。');
  log('下一步：把 A 包与 B 包分别发给 2 个全新多模态 Agent（同一模型不同会话），把回信原文存成 ' +
    'var/out/r25/answers-<A|B>-<1|2>.json/md，再跑 node tests/exp-r25-score.cjs 出 pp 差。');
  const okB = key.filter((k) => k.bOk).length;
  if (okB !== key.length) log('  警告：' + (key.length - okB) + ' 条三档图没截全，这些题只能从 A 臂计分');
}

try { main(); } catch (e) { log('R25: ERROR ' + e.message); process.exitCode = 2; }
