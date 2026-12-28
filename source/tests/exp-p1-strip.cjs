'use strict';
// P-1 那一件改动的收益预演：把顶层窗（及其以上）从结构路径里剔掉之后，H-9 的弃权掉多少、H-1 的跨窗伪命中是掉还是涨。
// 这不是改产品码——core/annotation.cjs 一个字没动，只按同一条判据把四种口径各重算一遍：
//   S0 现行／S1 只剔顶层窗／S2 只加"顶层窗句柄必须相同"硬闸／S3 两者一起改。
// 尺子：Recall 涨 ≥20pp 且 FPR 不升，才算这一件值得动产品码；只看 Recall 会把"拆掉唯一的跨窗防线"当成进步。
// 复算：node tests/exp-p1-strip.cjs（约 6 分钟，跑的时候别同时动桌面）
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const H = require('./live-harness.cjs');
const { runProbe, toTarget, coveredBy } = require('../picker/pick.cjs');
const { buildAnnotation, buildAnchors, anchorClass } = require('../core/annotation.cjs');
const { checkLive } = require('../core/relocate.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'p1strip');
const WINS = [
  { name: 's1', left: 100, top: 120 },
  { name: 's2', left: 880, top: 160 },
  { name: 's3', left: 1660, top: 200 },
];
const PARTS = ['panel', 'btn', 'edit', 'row', 'dup0', 'dup1', 'dup2', 'label'];

function sha1(s) { return crypto.createHash('sha1').update(String(s)).digest('hex'); }
function normCt(v) { return String(v || '').replace(/^ControlType\./, ''); }
function intV(v, max) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.trunc(n) : null;
}
function realAid(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/^\d{4,}$/.test(s)) return '';
  return s.slice(0, 120);
}

// 现场/卷宗两边的祖先都按"到顶层窗为止"截断，再按 :135/:147 那两条公式重算指纹
function ancestorPathOf(list, stripWindow) {
  if (!Array.isArray(list)) return '';
  const kept = [];
  for (const a of list) {
    if (stripWindow && normCt((a || {}).controlType) === 'Window') break;
    kept.push(a);
  }
  return kept.map((a) => {
    const x = a || {};
    const key = realAid(x.automationId) || anchorClass(x.className) || '?';
    const idx = intV(x.siblingIndex, 100000);
    return (normCt(x.controlType) || '?') + '/' + key + (idx === null ? '' : '#' + idx);
  }).join('>').slice(0, 400);
}

function fpOf(anchors, stripWindow) {
  const p = anchors.parts || {};
  if (anchors.strength === 'pixel-only') return anchors.fingerprint;
  const ap = stripWindow ? ancestorPathOf(p.__ancestors, true) : (p.ancestorPath || '');
  const self = (p.controlType || '?') + (p.siblingIndex == null ? '' : '#' + p.siblingIndex);
  const sp = [ap || '', self].join('>');
  const structurePath = sp.length > (p.controlType || '').length + 1 ? sp.slice(0, 400) : '';
  const basis = [p.framework || '', p.controlType || '', p.automationId || '', p.className || '', structurePath, p.siblingIndex == null ? '' : p.siblingIndex];
  return { fp: sha1(JSON.stringify(basis)), structurePath };
}

function probeAt(info) {
  for (let i = 0; i < 4; i += 1) {
    let raw;
    try { raw = runProbe({ x: info.x, y: info.y, expectRoot: info.handle }); } catch (e) { H.raise(info.handle); H.wait(400); continue; }
    const t = toTarget(raw);
    if (String(((t.app || {}).rootHwnd) || '') === String(info.handle)) {
      return { target: t, occludedBy: coveredBy(raw, t.app), windowGone: raw.expectAlive === false };
    }
    H.raise(info.handle);
    H.wait(420);
  }
  return null;
}

function withAncestors(anchors, target) {
  const a = JSON.parse(JSON.stringify(anchors));
  a.parts.__ancestors = ((target.element || {}).ancestors || []);
  return a;
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const live = [];
  for (const w of WINS) {
    const info = H.spawnForm({ outDir: OUT, name: w.name, left: w.left, top: w.top, width: 620, height: 400, title: '预演 ' + w.name, timeoutMs: 900000 });
    live.push({ rec: info, handle: info.info.handle, win: w });
    console.log('  起窗 ' + w.name + ' handle=' + info.info.handle);
  }

  // 卷宗（base 状态建一次）
  const dossiers = [];
  for (const w of live) {
    const map = {};
    for (const id of PARTS) {
      const p = (w.rec.info.parts || []).filter((x) => x.id === id)[0];
      if (!p || !p.rect) continue;
      const info = { handle: w.handle, x: p.rect.x + Math.floor(p.rect.w / 2), y: p.rect.y + Math.floor(p.rect.h / 2) };
      const s = probeAt(info);
      if (!s) continue;
      map[id] = { ann: buildAnnotation({ note: 'P-1 预演 ' + id, intent: 'fix', source: 'picker', target: s.target, provenance: {}, capture: { tookMs: 0, degraded: [] } }, { now: () => new Date() }), s };
    }
    dossiers.push(map);
  }

  const rows = [];
  function cmp(tag, wi, id, dossier, sample, truthId) {
    const oldA = dossier.ann.anchors;
    const newA = withAncestors(oldA, dossier.s.target);
    const freshOld = buildAnchors(sample.target);
    const freshNew = withAncestors(freshOld, sample.target);
    const cur = checkLive(dossier.ann, sample.target, { appRunning: true, occludedBy: sample.occludedBy, windowGone: sample.windowGone });
    const o = fpOf(newA, true);
    const f = fpOf(freshNew, true);
    // 四个场景只用"能不能算同一个元素"这一层判据，其它支路（遮挡/窗口没了）沿用现行结果
    const fpCur = oldA.fingerprint === freshOld.fingerprint;
    const fpStrip = o.fp === f.fp;
    const hwndOld = String(((dossier.ann.target.app || {}).rootHwnd) || '');
    const hwndNew = String(((sample.target.app || {}).rootHwnd) || '');
    const sameWindow = hwndOld !== '' && hwndOld === hwndNew;
    // 现行判据里"受理"＝指纹对上了（或被遮挡认出来了）；窗口没了不算
    const alive = !sample.windowGone;
    const occluded = !!sample.occludedBy;
    const sc = {
      S0: cur.state === 'present' || cur.state === 'moved' || cur.state === 'occluded',
      S1: alive && (occluded || fpStrip),
      S2: (cur.state === 'present' || cur.state === 'moved' || cur.state === 'occluded') && sameWindow,
      S3: alive && (occluded || fpStrip) && sameWindow,
    };
    const row = { tag, win: wi, id, truth: truthId, cur: cur.state + '/' + cur.basis, fpCur, fpStrip, sameWindow,
      pathOld: String(oldA.parts.structurePath || ''), pathFix: o.structurePath, sc };
    ['S0', 'S1', 'S2', 'S3'].forEach((k) => { row['out' + k] = sc[k] ? (truthId === id ? 'TP' : 'FP') : (tag === 'pos' ? 'ABSTAIN' : 'TN'); });
    rows.push(row);
    console.log('  ' + tag + ' ' + wi + ':' + String(id).padEnd(6) + ' 现行=' + cur.state + '/' + cur.basis +
      ' 剔序号=' + row.outS1 + ' 加句柄闸=' + row.outS2 + ' 两者都改=' + row.outS3);
  }

  console.log('');
  console.log('=== 正例（同窗原位复对）===');
  for (let wi = 0; wi < live.length; wi += 1) {
    H.raise(live[wi].handle);
    H.wait(400);
    for (const id of PARTS) {
      const d = dossiers[wi][id];
      if (!d) continue;
      const p = (live[wi].rec.info.parts || []).filter((x) => x.id === id)[0];
      const s = probeAt({ handle: live[wi].handle, x: p.rect.x + Math.floor(p.rect.w / 2), y: p.rect.y + Math.floor(p.rect.h / 2) });
      if (!s) { console.log('  ' + wi + ':' + id + ' 采不到，跳过'); continue; }
      cmp('pos', wi, id, d, s, id);
    }
  }

  console.log('');
  console.log('=== 负例（跨窗同名控件，H-1 那条伪 strong）===');
  for (let i = 0; i < live.length; i += 1) {
    for (let j = 0; j < live.length; j += 1) {
      if (i === j) continue;
      for (const id of ['dup0', 'btn', 'label']) {
        const d = dossiers[i][id];
        const p = (live[j].rec.info.parts || []).filter((x) => x.id === id)[0];
        if (!d || !p) continue;
        H.raise(live[j].handle);
        H.wait(300);
        const s = probeAt({ handle: live[j].handle, x: p.rect.x + Math.floor(p.rect.w / 2), y: p.rect.y + Math.floor(p.rect.h / 2) });
        if (!s) continue;
        cmp('neg', j, id, d, s, live[j].win.name + ':' + id);
      }
    }
  }

  live.forEach((w) => H.killForm(w.rec));

  const pos = rows.filter((r) => r.tag === 'pos');
  const neg = rows.filter((r) => r.tag === 'neg');
  const KEYS = ['S0', 'S1', 'S2', 'S3'];
  const NAMES = { S0: '现行（序号进指纹、不比句柄）', S1: '只剔顶层窗', S2: '只加句柄硬闸', S3: '剔窗＋句柄硬闸' };
  const rate = (arr, k, want) => (arr.length ? arr.filter((r) => r['out' + k] === want).length / arr.length : 0);
  const n = (arr, k, want) => arr.filter((r) => r['out' + k] === want).length;
  console.log('');
  console.log('=== 四场景对照（正例 ' + pos.length + ' 条／负例 ' + neg.length + ' 条）===');
  KEYS.forEach((k) => {
    console.log('  ' + NAMES[k].padEnd(24) + ' Recall=' + rate(pos, k, 'TP').toFixed(3) + '（TP ' + n(pos, k, 'TP') + '／弃权 ' + n(pos, k, 'ABSTAIN') + '）' +
      '  FPR=' + rate(neg, k, 'FP').toFixed(3) + '（误受理 ' + n(neg, k, 'FP') + '/' + neg.length + '）');
  });
  const dR = (k) => Math.round((rate(pos, k, 'TP') - rate(pos, 'S0', 'TP')) * 1000) / 10;
  const dF = (k) => Math.round((rate(neg, k, 'FP') - rate(neg, 'S0', 'FP')) * 1000) / 10;
  console.log('  相对现行：' + KEYS.slice(1).map((k) => NAMES[k] + ' → Recall ' + (dR(k) >= 0 ? '+' : '') + dR(k) + 'pp／FPR ' + (dF(k) >= 0 ? '+' : '') + dF(k) + 'pp').join('；'));
  const ok = (k) => dR(k) >= 20 && dF(k) <= 0;
  console.log('  单改这一件行不行（Recall 涨 ≥20pp 且 FPR 不升）：' + (ok('S1') ? '行' : '不行——只剔序号会把跨窗伪命中放大（现行那个序号恰好是唯一拦住跨窗同名的东西）'));
  console.log('  成对改行不行（同一把尺子量 S3）：' + (ok('S3') ? '行——"剔顶层窗序号 ＋ 显式比对顶层窗句柄"才是该动产品码的那一件' : '不行（看上面 S3 那行的两个数）'));
  console.log('  边界：本腿的负例全是跨窗（同窗异物那类在 H-9 台账里另有 24 条），所以 S2/S3 的 FPR 只证"句柄闸挡住了跨窗"，不证它挡得住同窗同名；剔的是"顶层窗及其以上"整段，元素自身的同级序号仍保留。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), rows }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('P1S: ERROR ' + e.message);
  process.exitCode = 2;
}
