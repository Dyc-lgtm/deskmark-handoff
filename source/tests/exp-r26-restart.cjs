'use strict';
// R2-6 跨重启真上限（WPF，真 AutomationId）
// 假设（Gemini 原话口径）：在带真 AutomationId 的现代框架上，exact 层可达、且注解跨进程重启仍能定位——
//   活 = exact ≥50% ∧ 跨重启 Recall ≥0.85 ∧ 假接受率 FPR ≤0.05。
// 三条硬要求：
//   1) 靶子必须是"我们自己拥有的窗＋真 AutomationId"，不能再拿 WinForms 当唯一代表（第一轮已证它的
//      AutomationId 被填成 HWND，exact 层根本不可达）。
//   2) 跨重启必须换新进程：先杀后起，并现读两次的 rootHwnd 确认不是同一个句柄，否则"重启后仍然稳"是假的。
//   3) 假接受必须自己造负例：把 A 号控件的注解拿去核对 B 号控件的像素，同窗同名邻居最容易骗过指纹。
// 复算：node tests/exp-r26-restart.cjs   （约 3-4 分钟，会起/关我自己的 WPF 沙箱窗两次）
const fs = require('fs');
const path = require('path');
const H = require('./live-harness.cjs');
const { checkLive } = require('../core/relocate.cjs');
const { buildAnchors } = require('../core/annotation.cjs');
const { toTarget, normalizeProbe } = require('../picker/pick.cjs');
const { realAid } = require('../core/norm.cjs');
const FIX = path.join(H.ROOT, 'tests', 'fixtures', 'wpf-form.ps1');
// Roomy on purpose: a 420px-tall window pushes the docked bottom row out of the client area, and the
// dropped pixels then read whatever sits behind the window.
const GEOM = { left: 880, top: 120, width: 780, height: 560 };
const IDS = ['panel', 'btn', 'edit', 'label', 'row', 'fileA', 'fileB', 'dup0', 'dup1', 'dup2', 'dup3', 'dup4', 'check', 'combo', 'list'];
const FIELDS = ['automationId', 'name', 'className', 'controlType', 'frameworkId'];

function log(...a) { console.log(a.join(' ')); }

// 一次采集：按 fixture 自报的物理像素矩形取部位中心，探针归属对上才算数（对不上宁可丢读数）。
// 走批量腿（tests/probe-batch.ps1 在同一进程里逐点调现役 picker/uia-probe.ps1）：单点老路要 4.1s
// （PS 冷起 1.2s＋内联编译 2.4s），那 4s 空档里本机邻居应用会把最顶抢回去，一批 15 点整批作废
// （r26 run2/run5 实测，续顶心跳新鲜照输）。热读一点 ~120ms，竞态窗口缩到原来的三十分之一。
function partCenter(info, id) {
  const p = (info.parts || []).filter((x) => x.id === id)[0];
  const r = (p && p.rect) || info.window;
  return { label: id, x: r.x + Math.round(r.w / 2), y: r.y + Math.round(r.h / 2), expectRoot: info.handle };
}

function grab(info, ids, opts) {
  const o = opts || {};
  const attempt = (pts, tag) => {
    // aware/restore：2026-12-28 zfix 2×2 量出来的两条必需项。丢点的真因不是"邻居抢顶带"，而是我方沙箱窗
    // 在采样中途被最小化（GetWindowRect 读到 -32000，IsIconic=true），以及探针进程 DPI 未感知时
    // GetWindowRect 读到的是 ÷1.25 的虚拟矩形。归我率 u0r0=1/9 → u1r1=9/9。
    const b = H.probeBatch(pts, {
      hwnd: info.handle, aware: true, restore: true,
      dir: path.join(H.ROOT, 'var', 'out', 'r26'), tag: tag, timeout: 240000,
    });
    if (b.error) { log('  批量腿没出数：' + b.error); return { out: [], lost: pts }; }
    const out = []; const lost = [];
    let held = 0; let applied = 0; let mins = 0;
    b.rows.forEach((r, i) => {
      const src = pts[i];
      if (r.raiseOk === true) applied += 1;
      if (r.topBit === 8) held += 1;
      if (r.wasMin) mins += 1;
      if (r.error) { lost.push(src); log('  ' + src.label + ' 探针报错：' + r.error); return; }
      if (String(r.raw.rootHwnd || '') !== String(info.handle)) {
        lost.push(src);
        // 窗态一起打：topBit=8 但 state 里有 MIN/NOT-COVERING → 是我方窗不在这块像素上，不是别人抢了顶带。
        log('  ' + src.label + ' 不归属（现场 top=' + (r.raw.topProcessName || r.raw.processName || '?') +
          ' 抬顶返回=' + (r.raiseOk === null ? '未抬' : (r.raiseOk ? 'true' : 'false')) +
          ' 置顶位=' + (r.topBit === 8 ? '8(在顶带)' : '0(不在)') +
          ' 窗态=' + (r.winState || '-') + (r.wasMin ? ' 采样时已最小化' : '') + '）');
        return;
      }
      out.push({ id: src.label, raw: r.raw, target: r.target, anchors: r.anchors, el: r.target.element || {}, at: { x: src.x, y: src.y, w: 0, h: 0 }, ms: r.ms });
    });
    const med = (arr) => { const s = arr.slice().sort((a, c) => a - c); return s.length ? Math.round(s[Math.floor((s.length - 1) / 2)]) : 0; };
    if (out.length) log('  采到 ' + out.length + '/' + pts.length + ' 点，热读中位 ' + med(out.map((x) => x.ms)) + 'ms');
    else if (b.rows.length) log('  一个点都没归属，但批量腿活着（' + b.rows.length + ' 条探针都回了）');
    if (b.rows.some((r) => r.raiseOk !== undefined && r.raiseOk !== null)) {
      log('  抬顶自检：SetWindowPos 生效 ' + applied + '/' + b.rows.length + '，采到那一下仍带 WS_EX_TOPMOST ' + held + '/' + b.rows.length +
        '，采样时发现已最小化 ' + mins + '/' + b.rows.length);
    }
    return { out, lost };
  };
  let p = attempt(ids.map((id) => partCenter(info, id)), (o.tag || 'x') + 'a');
  // 有丢就补，最多再五轮（有界），每轮之间隔 2s：本机丢点是"那一秒邻居正好在头顶"，连打同一秒没有意义。
  for (let round = 2; p.lost.length && round <= 6; round += 1) {
    H.wait(2000);
    log('  补采第 ' + (round - 1) + ' 轮：' + p.lost.map((x) => x.label).join(' '));
    const q = attempt(p.lost, (o.tag || 'x') + 'r' + round);
    p = { out: p.out.concat(q.out), lost: q.lost };
  }
  return p;
}

// 为什么跨重启没认出来：逐字段对拍，把变化面指出来（不改判据，只给归因）
function diffFields(a, b) {
  const d = [];
  FIELDS.forEach((f) => {
    const x = String(a[f] == null ? '' : a[f]);
    const y = String(b[f] == null ? '' : b[f]);
    if (x !== y) d.push(f + ':' + (x || '∅') + '→' + (y || '∅'));
  });
  const pa = String((a.anchors && a.anchors.parts && a.anchors.parts.structurePath) || '');
  const pb = String((b.anchors && b.anchors.parts && b.anchors.parts.structurePath) || '');
  if (pa && pb && pa !== pb) d.push('structurePath 变');
  if (String(a.runtimeId || '') !== String(b.runtimeId || '')) d.push('runtimeId 变');
  return d;
}

// === D 腿：把身份上卷到"最近一个应用自己命名的祖先"，看 exact 层的天花板由谁决定 ===
// 动因（run7 现扫）：15 个部位里 8 个的像素命中落在按钮/条目**内部的 TextBlock** 上，那些子节点自己
// 没有 AutomationId，而它们父级有（aid=btn/fileA/dup0…）。所以 0.33 不是 WPF 的天花板，是我方
// "只认命中那一层"的取法给的天花板。这条腿只算数、不改产品：判据本轮仍按现役链记。
// ListItem/Window 不许卷：一排列表项卷到同一个 list 会把 5 项压成 1 项，那是拿假命中率换好看。
const PASSIVE_CT = ['text', 'image', 'custom', 'hyperlink', 'separator', 'group'];

function rollProbe(raw) {
  const r = raw || {};
  if (realAid(r.automationId, r.nativeWindowHandle)) return { el: null, why: '自己已命名' };
  const ct = String(r.controlType || '').replace(/^ControlType\./, '').toLowerCase();
  if (PASSIVE_CT.indexOf(ct) < 0) return { el: null, why: '命中层不是内容性节点(' + (ct || '?') + ')，卷了会把一排压成一个' };
  const anc = Array.isArray(r.ancestors) ? r.ancestors : [];
  const k = anc.findIndex((a) => !!realAid((a || {}).automationId));
  if (k < 0) return { el: null, why: '祖先里也没有真 AutomationId' };
  const a = anc[k];
  const out = Object.assign({}, r, {
    automationId: a.automationId,
    controlType: a.controlType,
    className: a.className || '',
    name: a.name || '',
    siblingIndex: a.siblingIndex,
    ancestors: anc.slice(k + 1),
  });
  return { el: out, why: '卷到 ' + String(a.controlType || '').replace(/^ControlType\./, '') + '/' + a.automationId };
}

function rollAimed(sample) {
  const g = rollProbe(sample.raw || {});
  if (!g.el) return { id: sample.id, rolled: false, why: g.why, anchors: sample.anchors, target: sample.target };
  const target = toTarget(normalizeProbe(g.el));
  return { id: sample.id, rolled: true, why: g.why, anchors: buildAnchors(target), target };
}

function main() {
  log('=== 第一程：起 WPF 沙箱，采 ' + IDS.length + ' 个真 AutomationId 控件 ===');
  const W1 = H.spawnForm({ outDir: path.join(H.ROOT, 'var', 'out', 'r26'), form: FIX, name: 'r26a', timeoutMs: 600000, title: 'r26 wpf', ...GEOM });
  log('  handle=' + W1.info.handle + ' parts=' + (W1.info.parts || []).length + ' skipped="' + W1.info.skipped + '"');
  const g1 = grab(W1.info, IDS, { tag: 'p1' });
  const A = g1.out;
  if (!A.length) {
    log('  ⚠ 第一程一个点都没采到（批量腿坏了或屏幕这块不归我）——本轮判"环境未净"，不压成 exact 率 0');
    fs.mkdirSync(path.join(H.ROOT, 'var', 'out', 'r26'), { recursive: true });
    fs.writeFileSync(path.join(H.ROOT, 'var', 'out', 'r26', 'result.json'), JSON.stringify({
      at: new Date().toISOString(), geom: GEOM, blocked: 'E_PIXEL_CONTESTED', lost: g1.lost.map((x) => x.label),
    }, null, 1) + '\n');
    H.killForm(W1.rec);
    return;
  }
  const rootA = String(A[0].target.app.rootHwnd);
  H.killForm(W1.rec);
  H.wait(1200);

  log('=== 第二程：同位置同标题重开（换新进程），再采同一批控件 ===');
  const W2 = H.spawnForm({ outDir: path.join(H.ROOT, 'var', 'out', 'r26'), form: FIX, name: 'r26b', timeoutMs: 600000, title: 'r26 wpf', ...GEOM });
  log('  handle=' + W2.info.handle);
  const g2 = grab(W2.info, IDS, { tag: 'p2' });
  const B = g2.out;
  if (!B.length) {
    log('  ⚠ 第一程采到 ' + A.length + ' 条、第二程 0 条 —— 跨重启 Recall 需要同一批控件两程都有样本，本轮判"环境未净"');
    fs.mkdirSync(path.join(H.ROOT, 'var', 'out', 'r26'), { recursive: true });
    fs.writeFileSync(path.join(H.ROOT, 'var', 'out', 'r26', 'result.json'), JSON.stringify({
      at: new Date().toISOString(), geom: GEOM, blocked: 'E_PIXEL_CONTESTED_第二程',
      sampledFirstPass: A.length, lost: g2.lost.map((x) => x.label),
    }, null, 1) + '\n');
    H.killForm(W2.rec);
    return;
  }
  const rootB = B.length ? String(B[0].target.app.rootHwnd) : '';
  const newProcess = rootA !== '' && rootB !== '' && rootA !== rootB;
  log('  rootHwnd 第一程=' + rootA + ' 第二程=' + rootB + ' → ' + (newProcess ? '确是换新进程' : '可疑：句柄没变，跨重启不成立'));

  const exactA = A.filter((x) => x.anchors.strength === 'exact');
  const exactB = B.filter((x) => x.anchors.strength === 'exact');

  log('');
  log('=== A. exact 层可达性（同程内，逐控件）===');
  A.forEach((x) => log('  ' + String(x.id).padEnd(7) + ' ct=' + String(x.el.controlType || '').padEnd(9) +
    ' aid=' + String(x.el.automationId || '∅').padEnd(11) + ' 强度=' + x.anchors.strength +
    ' 第二程=' + ((B.filter((y) => y.id === x.id)[0] || {}).anchors || {}).strength));
  log('  exact 率：第一程 ' + exactA.length + '/' + A.length + '，第二程 ' + exactB.length + '/' + B.length);

  log('');
  log('=== B. 跨重启 Recall（同控件，换新句柄，不带 rootHwnd）===');
  let hit = 0;
  const recallRows = [];
  IDS.forEach((id) => {
    const a = A.filter((x) => x.id === id)[0];
    const b = B.filter((x) => x.id === id)[0];
    if (!a || !b) { recallRows.push({ id, state: 'E_NO_SAMPLE' }); log('  ' + id.padEnd(7) + ' 缺样本'); return; }
    const r = checkLive({ anchors: a.anchors, target: a.target }, b.target, { appRunning: true });
    const ok = r.state === 'present' || r.state === 'moved';
    if (ok) hit += 1;
    const why = diffFields({ ...a.el, anchors: a.anchors }, { ...b.el, anchors: b.anchors });
    recallRows.push({ id, state: r.state, basis: r.basis, ok, why });
    log('  ' + id.padEnd(7) + String(r.state + '/' + r.basis).padEnd(22) + (ok ? '算命中 ' : '不算 ') +
      ' 字段差=' + (why.length ? why.join(' ') : '无'));
  });
  const nRecall = Math.min(A.length, B.length);
  const recall = nRecall ? hit / nRecall : 0;

  log('');
  log('=== C. 同窗异物负例（假接受率 FPR）===');
  // 两组建法分开算：
  //   same = 同一程、同一扇窗里拿 A 控件的注解去核对邻座 B 控件的像素 —— 这才是团长要的"同窗异物"，
  //          不被重启变量污染，也是 FPR 的主读数；
  //   cross = 第一程的注解 × 第二程的邻座像素 —— 顺带看"跨重启的指纹会不会松到把邻座当成同一个"。
  function negSet(label, src, dst) {
    let fa = 0;
    const rows = [];
    for (let i = 0; i < src.length; i += 1) {
      const a = src[i];
      const b = dst[(i + 1) % dst.length];
      if (!b || a.id === b.id) { rows.push({ pair: a.id + '→' + (b ? b.id : '-'), state: 'E_NO_PAIR' }); continue; }
      const r = checkLive({ anchors: a.anchors, target: a.target }, b.target, { appRunning: true });
      const bad = r.state === 'present' || r.state === 'moved';
      if (bad) fa += 1;
      rows.push({ pair: a.id + '→' + b.id, state: r.state, basis: r.basis, falseAccept: bad });
      log('  ' + label + ' ' + (a.id + ' 的注解 → ' + b.id + ' 的像素').padEnd(34) + String(r.state + '/' + r.basis).padEnd(22) + (bad ? '假接受 ✗' : '拒了 ✓'));
    }
    const n = rows.filter((x) => x.state !== 'E_NO_PAIR').length;
    return { label, rows, n, fa, fpr: n ? fa / n : null };
  }
  const negSame = negSet('同程', A, A);
  const negCross = negSet('跨程', A, B);
  log('  分母为 0 时 FPR 记 null（＝没测到），不折算成 1.00 冒充结论');

  log('');
  log('=== D. 身份上卷（只算数，产品链未改，判据仍按 A/B/C 的现役读数记）===');
  const fmt = (v) => (v === null ? '没测到' : v.toFixed(2));
  const RA = A.map(rollAimed);
  const RB = B.map(rollAimed);
  RA.forEach((x, i) => log('  ' + String(x.id).padEnd(7) + (x.rolled ? '卷 ' : '不卷 ') +
    String(x.anchors.strength + '←' + A[i].anchors.strength).padEnd(18) + '第二程=' + RB[i].anchors.strength + '  ' + x.why));
  const exactRA = RA.filter((x) => x.anchors.strength === 'exact').length;
  const exactRateR = RA.length ? exactRA / RA.length : null;
  let hitR = 0;
  const rollRecall = [];
  IDS.forEach((id) => {
    const a = RA.filter((x) => x.id === id)[0];
    const b = RB.filter((x) => x.id === id)[0];
    if (!a || !b) { rollRecall.push({ id, state: 'E_NO_SAMPLE' }); return; }
    const r = checkLive({ anchors: a.anchors, target: a.target }, b.target, { appRunning: true });
    const ok = r.state === 'present' || r.state === 'moved';
    if (ok) hitR += 1;
    rollRecall.push({ id, state: r.state, basis: r.basis, ok });
  });
  const recallRateR = nRecall ? hitR / nRecall : null;
  const negRoll = negSet('卷后', RA, RA);
  log('  上卷后：exact ' + fmt(exactRateR) + '（现役 ' + fmt(A.length ? exactA.length / A.length : null) + '）' +
    '，跨重启 Recall ' + fmt(recallRateR) + '（现役 ' + fmt(nRecall ? recall : null) + '）' +
    '，假接受 ' + (negRoll.fpr === null ? '没测到' : fmt(negRoll.fpr)) + '（' + negRoll.fa + '/' + negRoll.n + '）');
  log('  口径：这条腿回答的是"exact 层的天花板由谁给"，不是"改完就过线"。真要落地得把身份上卷写进 core/annotation.cjs，' +
    '指纹口径随之换 v3（老卷宗的 v2 指纹不能再算命中）——那是产品改动，归团长拍板。');

  H.killForm(W2.rec);

  log('');
  log('=== 判据结论 ===');
  // 三条阈值都要能报"没测到"：样本为 0 时折算成 0.00 会把"腿没跑起来"伪装成"跑通了但全错"。
  const f2 = (v) => (v === null ? '没测到' : v.toFixed(2));
  const exactRate = A.length ? exactA.length / A.length : null;
  const recallR = nRecall ? recall : null;
  const fpr = negSame.fpr === null ? (negCross.fpr === null ? null : negCross.fpr) : negSame.fpr;
  const nNeg = negSame.fpr === null ? negCross.n : negSame.n;
  const p1 = exactRate !== null && exactRate >= 0.5, p2 = recallR !== null && recallR >= 0.85, p3 = fpr !== null && fpr <= 0.05;
  // 分母闸：两程各少采到 3 个以上部位，就按"没测到"记，不让"抢顶抢剩 2 个点"被我方读成"活"。
  // 这不是放宽判据，是收紧我自己下结论的资格（run8 实测：n=2 时三条阈值全 ✓，那个"活"是数学假象）。
  const nmin = Math.ceil(IDS.length * 0.8);
  const enough = A.length >= nmin && B.length >= nmin;
  log('  exact 率=' + f2(exactRate) + '（阈值 ≥0.50，分母 ' + A.length + '）' + (A.length ? (p1 ? ' ✓' : ' ✗') : '（分母 0）'));
  log('  跨重启 Recall=' + f2(recallR) + '（阈值 ≥0.85，分母 ' + nRecall + '）' + (nRecall ? (p2 ? ' ✓' : ' ✗') : '（分母 0）'));
  log('  假接受 FPR=' + f2(fpr) + '（阈值 ≤0.05，分母 ' + nNeg + '）' + (fpr === null ? '（分母 0）' : (p3 ? ' ✓' : ' ✗')) +
    '；同程 ' + negSame.fa + '/' + negSame.n + '，跨程 ' + negCross.fa + '/' + negCross.n);
  log('  跨进程前提：' + (newProcess ? '成立（rootHwnd 已换）' : '不成立 —— 本轮跨重启读数作废'));
  log('  分母够不够：' + (enough ? '够（两程各 ≥' + nmin + ' 个部位）' :
    '不够（第一程 ' + A.length + '/' + IDS.length + '、第二程 ' + B.length + '/' + IDS.length + '）—— 本轮只记"没测到"，不记"活"'));
  log('  活/死：' + (!enough ? '没测到（分母被邻居抢顶抢掉了，见上）'
    : (p1 && p2 && p3 && newProcess ? '活' : '未达"活"（逐条见上）')));
  if (!p1) log('  没过线的这条（exact 率）已归因：上卷后可到 ' + fmt(exactRateR) + '，现役 ' + f2(exactRate) +
    ' —— 差的是"命中层自己没命名、父级有命名"，属我方取点归因，不是框架天花板（D 腿逐条见上）。');
  const whyMiss = recallRows.filter((r) => !r.ok && r.state !== 'E_NO_SAMPLE');
  const tally = {};
  whyMiss.forEach((r) => (r.why || []).forEach((w) => { tally[w] = (tally[w] || 0) + 1; }));
  log('  没命中的共同原因（按出现次数）：' + (Object.keys(tally).length ? Object.keys(tally).map((k) => k + '×' + tally[k]).join('，') : '无'));
  log('  边界：本表只主张"我方 WPF 沙箱上这条注解链跨重启的表现"，不外推到 WinUI3/UWP（本机那些目标需要提权，见第一轮 E_CALLFROMLW 记录）；' +
    '负例是"同窗相邻控件"，比跨窗同名更容易被指纹放过，所以 FPR 取严不取宽。');
  const outDir = path.join(H.ROOT, 'var', 'out', 'r26');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify({
    at: new Date().toISOString(), geom: GEOM, rootA, rootB, newProcess,
    exactRate, exactA: exactA.map((x) => x.id), exactB: exactB.map((x) => x.id),
    recall, nRecall, recallRows, negSame, negCross, fpr, nNeg,
    nmin, sampleSufficient: enough,
    roll: {
      exactRate: exactRateR, exactN: exactRA, n: RA.length, recall: recallRateR, nRecall,
      neg: { fa: negRoll.fa, n: negRoll.n, fpr: negRoll.fpr },
      recallRows: rollRecall,
      rows: RA.map((x, i) => ({
        id: x.id, rolled: x.rolled, why: x.why, before: A[i].anchors.strength, after: x.anchors.strength,
        secondPass: RB[i].anchors.strength, afterAid: (x.target.element || {}).automationId || '',
      })),
    },
    sampledA: A.map((x) => x.id), sampledB: B.map((x) => x.id),
  }, null, 1) + '\n');
  log('  明细：' + path.join(outDir, 'result.json'));
  H.wait(200);
}

try { main(); } catch (e) { log('R26: ERROR ' + e.message + '\n' + String(e.stack || '').split('\n').slice(0, 4).join('\n')); process.exitCode = 2; }
