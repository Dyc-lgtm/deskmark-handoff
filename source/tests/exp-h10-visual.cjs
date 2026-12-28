'use strict';
// H-10 的可行性腿：把"窗口内相对矩形 + 感知哈希"当找回锚点，挪窗/缩放后还对不对得上，
// 以及纯色块是不是真的会让 dHash 退化（退化就不能单独当锚点）。
// 判据照抄对方原文：挪窗后汉明距离 ≤6/64 且能压过"错位置"对照组即活；距离普遍 >12 或色块不分优劣即死。
// 靶子全是我自己起的沙箱窗，不动团长的应用；截图走 picker/capture.ps1 的 window 通道（现网同一份代码）。
// 复算：node tests/exp-h10-visual.cjs
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'h10');
const CAP = path.join(H.ROOT, 'picker', 'capture.ps1');
const DH = path.join(H.ROOT, 'tests', 'fixtures', 'dhash.ps1');
// target 给一个屏幕外的框：capture.ps1 会把它求交成 null，于是 window 通道只截窗、不画标记框
const OFFSCREEN = JSON.stringify({ x: -4000, y: -4000, w: 8, h: 8 });
const PARTS = ['panel', 'btn', 'edit', 'row', 'label'];
const rows = [];

function jsonLast(stdout) {
  const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  try { return JSON.parse(line); } catch (_e) { return null; }
}

// 一次整窗截图（window 通道＝GetWindowRect 那块），回 png 路径 + 窗口原点/尺寸
function shot(tag, handle) {
  const dir = path.join(OUT, tag);
  fs.mkdirSync(dir, { recursive: true });
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', CAP,
    '-TargetJson', OFFSCREEN, '-OutDir', dir, '-Kinds', 'window', '-Handle', String(handle)],
  { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  const j = jsonLast(r.stdout);
  const img = j && (j.images || []).filter((x) => x.kind === 'window')[0];
  if (!img || img.failed) {
    return { ok: false, error: (img && img.reason) || ('E_SHOT rc=' + r.status) };
  }
  return { ok: true, png: path.join(dir, 'window.png'), w: img.w, h: img.h, allBlack: !!img.allBlack, scale: img.scale, ms: j.tookMs };
}

// 独立回读的窗口原点，和 capture.ps1 用的 Get-WindowRect 同一口径，相对坐标才对得齐
function origin(handle) {
  const s = H.winRect(handle);
  const rc = String(s).split('|')[0].split(',').map(Number);
  return Number.isFinite(rc[0]) ? { x: rc[0], y: rc[1], w: rc[2], h: rc[3], raw: s } : null;
}

function dhash(png, rect) {
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', DH,
    '-Path', png, '-X', String(Math.round(rect.x)), '-Y', String(Math.round(rect.y)),
    '-W', String(Math.round(rect.w)), '-H', String(Math.round(rect.h))], { encoding: 'utf8', timeout: 120000 });
  const j = jsonLast(r.stdout);
  return j && j.dhash ? j : { dhash: '', error: 'E_DHASH ' + String(r.stderr || '').slice(-80).replace(/\s+/g, ' ') };
}

function ham(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  if (s.length !== t.length || !s) return null;
  let d = 0;
  for (let i = 0; i < s.length; i += 1) {
    let x = parseInt(s[i], 16) ^ parseInt(t[i], 16);
    for (let k = 0; k < 4; k += 1) { d += x & 1; x >>= 1; }
  }
  return d;
}

// 相对矩形＝控件屏幕矩形减掉窗口原点（窗口动了这块跟着走，正是"相对锚点"的全部含义）
function relOf(info, o, id, shrink) {
  const p = (info.parts || []).filter((x) => x.id === id)[0];
  if (!p || !p.rect) return null;
  const k = shrink || 1;
  const w = Math.round(p.rect.w * k);
  const h = Math.round(p.rect.h * k);
  return {
    x: p.rect.x - o.x + Math.round((p.rect.w - w) / 2),
    y: p.rect.y - o.y + Math.round((p.rect.h - h) / 2),
    w: w, h: h,
  };
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const W = H.spawnForm({ outDir: OUT, name: 'h10', left: 520, top: 260, width: 640, height: 420, title: '视觉锚点靶窗', anchor: true });
  H.raise(W.info.handle);
  H.wait(600);

  const states = [];
  let A = null;
  function captureState(tag, deltaAsIfNotRelative) {
    const o = origin(W.info.handle);
    const sh = shot(tag, W.info.handle);
    if (!sh.ok) { console.log('  ' + tag + '：截图失败 ' + sh.error); states.push({ tag, ok: false }); return null; }
    const out = { tag, ok: true, png: sh.png, winW: sh.w, winH: sh.h, o: o, scale: sh.scale, hashes: {} };
    console.log('  ' + tag + ' 整窗 ' + sh.w + 'x' + sh.h + ' 原点=' + o.x + ',' + o.y + ' scale=' + sh.scale + ' 全黑=' + sh.allBlack);
    for (const id of PARTS) {
      const rr = relOf(W.info, o, id, 1);
      if (!rr) { console.log('    ' + id + '：没有 rect，跳过'); continue; }
      const j = dhash(sh.png, rr);
      out.hashes[id] = { dhash: j.dhash, flatColors: j.flatColors, solid: j.solid, ms: j.ms, rel: rr, error: j.error || '' };
      console.log('    ' + id.padEnd(6) + ' rel=' + rr.x + ',' + rr.y + ',' + rr.w + 'x' + rr.h +
        ' dHash=' + (j.dhash || '-') + ' 色数=' + j.flatColors + (j.solid ? '（纯色）' : '') + ' ' + j.ms + 'ms');
    }
    // 存下来的那份矩形（A 态）直接裁新图：这才是现场核对时的真实用法
    if (A && A.hashes) {
      out.hashesFixed = {};
      for (const id of PARTS) {
        const ar = A.hashes[id];
        if (!ar) continue;
        const j = dhash(sh.png, ar.rel);
        out.hashesFixed[id] = { dhash: j.dhash, flatColors: j.flatColors, rel: ar.rel, error: j.error || '' };
      }
      console.log('    按 A 态存的矩形裁新图：' + PARTS.filter((id) => out.hashesFixed[id]).map((id) => id + '=' + (out.hashesFixed[id].dhash || '-')).join(' '));
    }
    // 对照组：故意用"没按窗口原点换算"的矩形（把窗口位移当没发生）去裁新图
    if (deltaAsIfNotRelative) {
      const rr = relOf(W.info, { x: o.x - deltaAsIfNotRelative[0], y: o.y - deltaAsIfNotRelative[1] }, 'panel', 1);
      const j = dhash(sh.png, rr);
      out.hashes['panel-stale'] = { dhash: j.dhash, flatColors: j.flatColors, solid: j.solid, rel: rr, error: j.error || '' };
      console.log('    对照组 panel 按旧位置裁 rel=' + rr.x + ',' + rr.y + ' dHash=' + (j.dhash || '-') + ' 色数=' + j.flatColors);
    }
    // 纯色块：面板里挑一块没控件的地方，看 dHash 是不是退化成同一片
    const pl = relOf(W.info, o, 'panel', 1);
    if (pl) {
      const solidRect = { x: pl.x + Math.round(pl.w * 0.7), y: pl.y + Math.round(pl.h * 0.78), w: 44, h: 26 };
      const j = dhash(sh.png, solidRect);
      out.hashes.solid = { dhash: j.dhash, flatColors: j.flatColors, solid: j.solid, rel: solidRect, error: j.error || '' };
      console.log('    纯色块 rel=' + solidRect.x + ',' + solidRect.y + ' dHash=' + (j.dhash || '-') + ' 色数=' + j.flatColors + (j.solid ? '（确认纯色）' : '（并非纯色）'));
    }
    states.push(out);
    return out;
  }

  console.log('=== 状态 A：原样 ===');
  A = captureState('A', null);
  const BASE = A ? { w: A.winW, h: A.winH } : { w: 640, h: 420 };
  console.log('');
  console.log('=== 状态 B：挪窗 +150/+90（相对坐标该免疫）===');
  H.command(W, 'move ' + (W.info.window.x + 150) + ' ' + (W.info.window.y + 90));
  H.raise(W.info.handle);
  H.wait(500);
  const B = captureState('B', [150, 90]);
  console.log('');
  console.log('=== 状态 C：放大 15% ===');
  H.command(W, 'size ' + Math.round(BASE.w * 1.15) + ' ' + Math.round(BASE.h * 1.15));
  H.raise(W.info.handle);
  H.wait(500);
  const C = captureState('C', null);
  console.log('');
  console.log('=== 状态 D：缩到原始尺寸的 0.85（＝比 A 小 15%）===');
  H.command(W, 'size ' + Math.round(BASE.w * 0.85) + ' ' + Math.round(BASE.h * 0.85));
  H.raise(W.info.handle);
  H.wait(500);
  const D = captureState('D', null);
  console.log('');
  console.log('=== 状态 E：把 label/edit 的文案改掉（该变的必须变）===');
  H.command(W, 'label 这段文字跟原来完全不一样\nedit draft-ZZ');
  H.raise(W.info.handle);
  H.wait(500);
  const E = captureState('E', null);
  H.killForm(W.rec);

  console.log('');
  console.log('=== 汉明距离（0=完全一致，64=完全不同）===');
  const dist = {};
  ['btn', 'edit', 'row', 'label', 'panel', 'solid'].forEach((id) => {
    const line = {};
    ['B', 'C', 'D', 'E'].forEach((tag) => {
      const a = A && A.hashes[id];
      const b = states.filter((s) => s.tag === tag)[0];
      const bb = b && b.hashes && b.hashes[id];
      line[tag] = a && bb ? ham(a.dhash, bb.dhash) : null;
    });
    dist[id] = line;
    console.log('  ' + id.padEnd(8) + ' A→B 挪窗=' + line.B + '  A→C 放大=' + line.C + '  A→D 缩小=' + line.D + '  A→E 改文案=' + line.E);
  });
  const stale = A && B && B.hashes['panel-stale'] ? ham(A.hashes.panel.dhash, B.hashes['panel-stale'].dhash) : null;
  console.log('  对照组（挪窗后仍按旧位置裁 panel）A→B=' + stale + ' ← 这个数该明显大于按相对坐标裁的那条');
  const cross = A && A.hashes.btn && A.hashes.edit ? ham(A.hashes.btn.dhash, A.hashes.edit.dhash) : null;
  console.log('  同状态不同控件 btn↔edit=' + cross + ' ← 这个数该明显大于 0，否则哈希没有区分力');

  const moveD = dist.btn.B === null ? null : Math.max(dist.panel.B, dist.solid.B);
  const geo = ['panel', 'btn', 'edit', 'row', 'label'];
  const sens = geo.map((id) => dist[id].E).filter((v) => v !== null);
  const medSens = sens.length ? sens.slice().sort((a, b) => a - b)[Math.floor(sens.length / 2)] : null;
  const fdist = {};
  PARTS.forEach((id) => {
    fdist[id] = {};
    ['B', 'C', 'D', 'E'].forEach((tag) => {
      const a = A && A.hashes[id];
      const s = states.filter((x) => x.tag === tag)[0];
      const f = s && s.hashesFixed && s.hashesFixed[id];
      fdist[id][tag] = a && f ? ham(a.dhash, f.dhash) : null;
    });
    console.log('  [存矩形] ' + id.padEnd(6) + ' A→B=' + fdist[id].B + '  A→C=' + fdist[id].C + '  A→D=' + fdist[id].D + '  A→E=' + fdist[id].E);
  });
  const fvals = PARTS.map((id) => fdist[id].C).filter((v) => v !== null);
  const medFixedC = fvals.length ? fvals.slice().sort((a, b) => a - b)[Math.floor(fvals.length / 2)] : null;
  console.log('  存矩形在放大 15% 后的中位距离：' + medFixedC + '/64 ← 视觉锚点能不能扛缩放看这条');
  const de = states.filter((s) => s.tag === 'D')[0];
  const ee = states.filter((s) => s.tag === 'E')[0];
  console.log('  改文案的净效应（D→E，几何不动只动字）：' + PARTS.map((id) => {
    const a = de && de.hashes[id];
    const b = ee && ee.hashes[id];
    return id + '=' + (a && b ? ham(a.dhash, b.dhash) : '-');
  }).join(' '));
  console.log('  改文案后中位距离：' + medSens + '/64（这条要明显大于 0，否则视觉锚点对内容不敏感，只能当"位置"证据不能当"身份"证据）');
  const bestMove = geo.map((id) => dist[id].B).filter((v) => v !== null);
  const medMove = bestMove.length ? bestMove.sort((a, b) => a - b)[Math.floor(bestMove.length / 2)] : null;
  console.log('');
  console.log('=== 判据读数 ===');
  console.log('  挪窗后各控件相对裁片的汉明距离中位数：' + medMove + '/64');
  console.log('  纯色块：色数=' + (A.hashes.solid ? A.hashes.solid.flatColors : '-') + '，纯色=' + !!(A.hashes.solid && A.hashes.solid.solid) +
    '，挪窗后距离=' + dist.solid.B + '（若色数=1 且距离=0，说明它对"位置对不对"完全无信息）');
  const alive = medMove !== null && medMove <= 6 && stale !== null && stale > medMove && cross !== null && cross >= 6 && medSens !== null && medSens > 0;
  const dead = medMove === null || medMove > 12 || (cross !== null && cross <= 1);
  console.log('  H-10 判据（≤6 且压过错位置对照、且改文案后距离>0 即活；>12 或哈希无区分力 即死）：' + (dead ? 'H-10 死' : (alive ? 'H-10 活' : 'H-10 中间态')));
  console.log('  没测到的部分：被别的窗压住时视觉锚点怎么表现（这条腿全程自己置顶）；跨 DPI 档位（本机只有一档 125%）');
  // 阈值 8/64（对方原文）下的 Recall / FPR
  const TH = 8;
  const posB = PARTS.map((id) => (A.hashes[id] && B && B.hashesFixed[id]) ? ham(A.hashes[id].dhash, B.hashesFixed[id].dhash) : null).filter((v) => v !== null);
  const recall = posB.filter((v) => v <= TH).length / (posB.length || 1);
  const pairs = [];
  for (let i = 0; i < PARTS.length; i += 1) {
    for (let j = i + 1; j < PARTS.length; j += 1) {
      const a = A.hashes[PARTS[i]];
      const b = A.hashes[PARTS[j]];
      if (a && b && a.dhash && b.dhash) pairs.push({ a: PARTS[i], b: PARTS[j], d: ham(a.dhash, b.dhash) });
    }
  }
  const fp = pairs.filter((x) => x.d <= TH);
  console.log('  阈值 ' + TH + '/64：挪窗后受理 ' + posB.filter((v) => v <= TH).length + '/' + posB.length + ' = Recall ' + recall.toFixed(2) +
    '；同状态异物对 ' + pairs.length + ' 对里误受理 ' + fp.length + ' = FPR ' + (pairs.length ? (fp.length / pairs.length).toFixed(2) : '无分母'));
  if (fp.length) console.log('  误受理的异物对：' + fp.map((x) => x.a + '↔' + x.b + '=' + x.d).join(', '));
  console.log('  净收益 Recall-FPR = ' + (recall - (pairs.length ? fp.length / pairs.length : 0)).toFixed(2) + '（对方判据 ≥0.60）');
  const bytes = JSON.stringify({ relRect: { x: 1, y: 2, w: 3, h: 4 }, dhash: '0123456789abcdef' }).length;
  console.log('  每条卷宗多存一份 relRect+dHash 的字节增量实测：' + bytes + 'B（对方上限 128B）');

  // 纯色退化腿：两块不同颜色的实心图，dHash 该完全相同——这才叫"纯色块绝不可单独判 present"
  const solidA = path.join(OUT, 'solid-red.png');
  const solidB = path.join(OUT, 'solid-blue.png');
  const mk = (file, color) => cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(H.ROOT, 'tests', 'fixtures', 'make-png.ps1'),
    '-File', file, '-Solid', color, '-Width', '140', '-Height', '90'], { encoding: 'utf8', timeout: 120000 });
  const s1 = mk(solidA, '255,0,0');
  const s2 = mk(solidB, '0,0,255');
  const h1 = (s1.status === 0 || s2.status === 0) && fs.existsSync(solidA) && fs.existsSync(solidB) ? [dhash(solidA, { x: 0, y: 0, w: 9999, h: 9999 }), dhash(solidB, { x: 0, y: 0, w: 9999, h: 9999 })] : [null, null];
  if (h1[0] && h1[1]) {
    console.log('  纯色退化：红块 dHash=' + h1[0].dhash + '（色数 ' + h1[0].flatColors + '）蓝块 dHash=' + h1[1].dhash + '（色数 ' + h1[1].flatColors + '）距离=' + ham(h1[0].dhash, h1[1].dhash));
    console.log('  ' + (ham(h1[0].dhash, h1[1].dhash) === 0 ? '确认：不同颜色的实心块哈希完全相同 → 纯色块上 dHash 无信息，不可单独判 present' : '未复现纯色撞哈希（这两块本身带渐变/边框，不算纯色样本）'));
  } else {
    console.log('  纯色退化：造图或取哈希失败（make-png.ps1 参数对不上），这条记"没测到"');
  }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), states, dist, fdist, stale, cross, medMove, medFixedC, th: TH, recall, fp, bytes }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('H10: ERROR ' + e.message);
  process.exitCode = 2;
}
