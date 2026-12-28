'use strict';
// H-9 的对照台：把"该稳的稳不稳"变成有分母的统计。四档强度各自的 TP/FP/FN/Abstain、Recall、FPR、
// Wilson 95% 区间，外加 H-1 要的跨窗/跨控件伪命中碰撞率。
// 判据照抄对方原文：跑得-out四档完整指标（含负例 FPR、无空分母）即活；只有命中率没有负例 FPR 判"没测到"。
// 全是我自己起的沙箱窗，不碰团长的应用；靶子真值来自 fixture 自己报的控件矩形，不信探针自述。
// 复算：node tests/exp-h9-bench.cjs   （约 8-10 分钟，跑的时候别同时动桌面）
const fs = require('fs');
const path = require('path');
const H = require('./live-harness.cjs');
const { runProbe, toTarget, coveredBy } = require('../picker/pick.cjs');
const { buildAnchors, buildAnnotation } = require('../core/annotation.cjs');
const { checkLive } = require('../core/relocate.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'h9');
const WINS = [
  { name: 'b1', left: 100, top: 120 },
  { name: 'b2', left: 880, top: 160 },
  { name: 'b3', left: 1660, top: 200 },
];
const PARTS = ['panel', 'btn', 'edit', 'row', 'dup0', 'dup1', 'dup2', 'dup3', 'dup4', 'label'];
const DUP = ['dup0', 'dup1', 'dup2', 'dup3', 'dup4'];
const rows = [];

function center(info, id) {
  const p = (info.parts || []).filter((x) => x.id === id)[0];
  if (!p || !p.rect) return null;
  return { x: p.rect.x + Math.floor(p.rect.w / 2), y: p.rect.y + Math.floor(p.rect.h / 2), rect: p.rect };
}

// 真值＝这个坐标落在哪个控件的矩形里（取最小的那块），完全由 fixture 自报的几何算出来
function truthAt(info, x, y) {
  let best = null;
  for (const p of (info.parts || [])) {
    const r = p.rect;
    if (!r) continue;
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
      if (!best || r.w * r.h < best.rect.w * best.rect.h) best = { id: p.id, rect: r };
    }
  }
  return best;
}

// 探一个点，归属对不上就重升顶重试；归属对不上时绝不返回假样本
function probePoint(info, x, y) {
  for (let i = 0; i < 4; i += 1) {
    let raw;
    try { raw = runProbe({ x: x, y: y, expectRoot: info.handle }); } catch (e) { H.raise(info.handle); H.wait(400); continue; }
    const target = toTarget(raw);
    if (String(((target.app || {}).rootHwnd) || '') === String(info.handle)) {
      return { raw, target, occludedBy: coveredBy(raw, target.app), windowGone: info.handle > 0 && raw.expectAlive === false };
    }
    H.raise(info.handle);
    H.wait(420);
  }
  return null;
}

function annOf(info, id) {
  const r = annFrom(info, id);
  return r ? r.ann : null;
}

// 一次探针同时产出「卷宗」和「现场样本」，别为一个点跑两遍探针（这条腿每点约 3 秒）
function annFrom(info, id) {
  const c = center(info, id);
  if (!c) return null;
  const s = probePoint(info, c.x, c.y);
  if (!s) return null;
  const ann = buildAnnotation({
    note: 'H-9 对照台 ' + id, intent: 'fix', source: 'picker', target: s.target, provenance: {}, capture: { tookMs: 0, degraded: [] },
  }, { now: () => new Date() });
  return { ann, s, c };
}

// 构造档：同一份现场样本，只把卷宗里的身份削掉，看"当时只读到这些"会判成什么
function variantAnn(ann, mode) {
  const el = ((ann || {}).target || {}).element || {};
  const base = { note: 'H-9 构造档 ' + mode, intent: 'fix', source: 'picker', provenance: {}, capture: { tookMs: 0, degraded: [] } };
  if (mode === 'pixel') {
    base.target = { kind: 'region', region: { rect: el.rect || null, scale: 1.25 } };
  } else {
    base.target = {
      kind: 'uia', app: { process: 'fixture', rootHwnd: String(((ann.target || {}).app || {}).rootHwnd || ''), elementAccess: true },
      element: { controlType: el.controlType || 'Pane', name: el.name || '' },
    };
  }
  try { return buildAnnotation(base, { now: () => new Date() }); } catch (e) { return null; }
}

function outcomeOf(kind, accept, truth, expectId, res) {
  if (kind === 'pos') {
    if (accept && truth === expectId) return 'TP';
    if (accept && truth !== expectId) return 'FP';
    if (!accept && truth === expectId) return res.state === 'unknown' ? 'ABSTAIN' : 'FN';
    return 'TN';
  }
  return accept ? 'FP' : 'TN';
}

function judge(kind, ann, expectId, info, x, y, truthId, pre) {
  const s = pre || probePoint(info, x, y);
  if (!s) { rows.push({ kind, tier: ann.anchors.strength, expect: expectId, outcome: 'NO_SAMPLE' }); return 'NO_SAMPLE'; }
  const res = checkLive(ann, s.target, { appRunning: true, occludedBy: s.occludedBy, windowGone: s.windowGone });
  const accept = res.state === 'present' || res.state === 'moved' || res.state === 'occluded';
  const truth = truthId || ((truthAt(info, x, y) || {}).id);
  const outcome = outcomeOf(kind, accept, truth, expectId, res);
  rows.push({ kind, tier: ann.anchors.strength, expect: expectId, hit: ((s.target.element || {}).name || '').slice(0, 12),
    state: res.state, basis: res.basis, truth, outcome, rectSame: !!res.rect });
  // 弱档 / 像素档：不额外跑探针，用同一次现场读数判（exact 档本机拿不到，见台账下面的说明）
  ['weak', 'pixel'].forEach((mode) => {
    const v = variantAnn(ann, mode);
    if (!v) return;
    const vr = checkLive(v, s.target, { appRunning: true, occludedBy: s.occludedBy, windowGone: s.windowGone });
    const vAccept = vr.state === 'present' || vr.state === 'moved' || vr.state === 'occluded';
    rows.push({ kind, tier: v.anchors.strength, expect: expectId, state: vr.state, basis: vr.basis, truth,
      outcome: outcomeOf(kind, vAccept, truth, expectId, vr), variant: 1 });
  });
  console.log('  ' + kind + ' ' + String(expectId).padEnd(6) + ' 档=' + String(ann.anchors.strength).padEnd(10) +
    ' 判=' + res.state + '/' + res.basis + ' 真值=' + truth + ' → ' + outcome);
  return outcome;
}

function wilson(k, n) {
  if (!n) return null;
  const p = k / n;
  const z = 1.96;
  const d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d;
  const hw = (z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n)) / d;
  return [Math.max(0, Math.round((c - hw) * 1000) / 1000), Math.min(1, Math.round((c + hw) * 1000) / 1000)];
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const live = [];
  for (const w of WINS) {
    // 默认 180s 的 fixture 寿命撑不完四状态 × 三窗（上一轮 b2 跑到 title 就自杀了），这里放大到 20 分钟
    const info = H.spawnForm({ outDir: OUT, name: w.name, left: w.left, top: w.top, width: 620, height: 400, title: '对照台 ' + w.name, timeoutMs: 1200000 });
    live.push(info);
    console.log('  起窗 ' + w.name + ' handle=' + info.info.handle);
  }

  const STATES = [
    { tag: 'base', cmd: null },
    { tag: 'move', cmd: (i) => 'move ' + (i.info.window.x + 120) + ' ' + (i.info.window.y + 60) },
    { tag: 'size', cmd: (i) => 'size ' + Math.round(i.info.window.w * 1.2) + ' ' + Math.round(i.info.window.h * 1.2) },
    { tag: 'title', cmd: () => 'title 换了个毫不相干的标题' },
  ];

  // 卷宗只在 base 建一次：后面三个状态拿同一份卷宗去对现场，这才是"过几天还能不能找回"的原问题
  const dossier = [];
  for (const w of live) {
    const map = {};
    for (const id of PARTS) {
      const r = annFrom(w.info, id);
      if (r) map[id] = r;
    }
    dossier.push(map);
  }

  for (let wi = 0; wi < live.length; wi += 1) {
    const w = live[wi];
    for (const st of STATES) {
      console.log('');
      console.log('=== 窗 ' + w.rec.name + ' 状态 ' + st.tag + ' ===');
      if (st.cmd) H.command(w, st.cmd(w));
      H.raise(w.info.handle);
      H.wait(500);
      for (const id of PARTS) {
        const d = dossier[wi][id];
        const c = center(w.info, id);
        if (!d) { console.log('  ' + id + '：base 没采到，跳过'); continue; }
        if (!c) { console.log('  ' + id + '：这个状态里矩形没了，跳过'); continue; }
        if (st.tag === 'base') { judge('pos', d.ann, id, w.info, c.x, c.y, id, d.s); continue; }
        const s = probePoint(w.info, c.x, c.y);
        if (!s) { rows.push({ kind: 'pos', tier: d.ann.anchors.strength, expect: id, outcome: 'NO_SAMPLE' }); console.log('  ' + id + '：现场采不到，记 NO_SAMPLE'); continue; }
        judge('pos', d.ann, id, w.info, c.x, c.y, id, s);
      }
      // 异物负例（同窗）：拿 dup0 的卷宗去戳 dup2 的位置，真值明摆着不是同一个控件
      const c2 = center(w.info, 'dup2');
      if (dossier[wi].dup0 && c2) judge('neg', dossier[wi].dup0.ann, 'dup0→dup2', w.info, c2.x, c2.y, 'dup2');
      const cB = center(w.info, 'btn');
      if (dossier[wi].label && cB) judge('neg', dossier[wi].label.ann, 'label→btn', w.info, cB.x, cB.y, 'btn');
    }
  }

  // 跨窗负例：b1 的卷宗去戳 b2 的同名控件（这正是 H-1 说的伪 strong 撞车场景）
  console.log('');
  console.log('=== 跨窗负例 ===');
  for (let i = 0; i < live.length; i += 1) {
    for (let j = 0; j < live.length; j += 1) {
      if (i === j) continue;
      for (const id of ['dup0', 'btn', 'label']) {
        const d = dossier[i][id];
        const c = center(live[j].info, id);
        if (!d || !c) continue;
        judge('neg', d.ann, live[i].rec.name + ':' + id, live[j].info, c.x, c.y, live[j].rec.name + ':' + id);
      }
    }
  }

  live.forEach((w) => H.killForm(w.rec));

  console.log('');
  console.log('=== 四档台账（TP/FP/FN/Abstain/TN）===');
  const tiers = {};
  rows.forEach((r) => {
    const k = r.tier || '-';
    tiers[k] = tiers[k] || { pos: {}, neg: {} };
    const bag = tiers[k][r.kind] || (tiers[k][r.kind] = {});
    bag[r.outcome] = (bag[r.outcome] || 0) + 1;
  });
  Object.keys(tiers).forEach((k) => {
    const p = tiers[k].pos || {};
    const n = tiers[k].neg || {};
    const TP = p.TP || 0; const FP = (p.FP || 0) + (n.FP || 0); const FN = p.FN || 0; const AB = p.ABSTAIN || 0; const TN = (p.TN || 0) + (n.TN || 0);
    const recallN = TP + FN + AB;
    const fprN = FP + TN;
    console.log('  ' + k.padEnd(11) + ' 正例 TP=' + TP + ' FP=' + (p.FP || 0) + ' FN=' + FN + ' 弃权=' + AB +
      ' | 负例 FP=' + (n.FP || 0) + ' TN=' + (n.TN || 0) +
      ' | Recall=' + (recallN ? (TP / recallN).toFixed(3) : '无分母') + ' ' + JSON.stringify(recallN ? wilson(TP, recallN) : null) +
      ' | FPR=' + (fprN ? (FP / fprN).toFixed(3) : '无分母') + ' ' + JSON.stringify(fprN ? wilson(FP, fprN) : null));
  });
  const real = rows.filter((r) => !r.variant);
  const negAll = real.filter((r) => r.kind === 'neg');
  const negFP = negAll.filter((r) => r.outcome === 'FP').length;
  const strongCross = negAll.filter((r) => r.tier === 'strong');
  const strongCrossFP = strongCross.filter((r) => r.outcome === 'FP').length;
  console.log('  负例总数 ' + negAll.length + '（真档，不含构造），误受理 ' + negFP + ' = ' + (negAll.length ? Math.round(negFP / negAll.length * 100) : 0) + '%');
  console.log('  其中 strong 档跨窗/跨控件负例：' + strongCrossFP + '/' + strongCross.length + ' 被误受理（这就是 H-1 说的伪 strong 碰撞率）');
  console.log('  构造档说明：weak/pixel-only 两档不另跑探针，拿同一次现场读数把卷宗身份削掉后重判；exact 档本机不可达——');
  console.log('    本机 WinForms 的 UIA 把 AutomationId 填成控件自身句柄（现读样本 aid_raw="1512802" → realAid 判掉变空），');
  console.log('    core/norm.cjs:83 那条"四位以上纯数字即假 aid"的规则让它永远进不了 exact 档，所以 exact 记"没测到"而不是 0。');
  const hasNeg = negAll.length > 0;
  const tierN = Object.keys(tiers).filter((k) => (tiers[k].pos || {}).TP !== undefined || (tiers[k].pos || {}).ABSTAIN !== undefined || (tiers[k].pos || {}).FN !== undefined).length;
  console.log('  H-9 判据：' + (hasNeg && tierN >= 3 ? 'H-9 活（' + tierN + ' 档都有分母，负例 FPR 也出来了）' : 'H-9 没测到（负例或档位分母不全：' + tierN + ' 档）'));
  console.log('  样本边界：每次取样前我都把这扇窗升到顶，顶层序号会因此变；这条腿测的是"升顶之后还能不能认错"，不是"放任遮挡"。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), rows, tiers }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('H9: ERROR ' + e.message);
  process.exitCode = 2;
}
