'use strict';
// H-9 弃权归因腿：strong 档那 61 次 unknown/identity 走的是哪条支路——
//   relocate.cjs:89-91（身份三样相同、指纹因结构路径/同级序号变了）还是 :98-101（只有可见文字相同）。
// 做法：一扇靶窗建卷宗 → 基线复对 → 另起一扇窗（顶层窗数量变了）→ 复对 → 关掉它 → 再复对。
// 若"桌面多一扇窗"就能把 present 打成弃权、关掉就恢复，弃权源就是桌面同级序号，不是控件身份丢了。
// 全是我自己起的沙箱窗，不碰团长的应用。复算：node tests/exp-h9-abstain.cjs（约 2 分钟）
const path = require('path');
const H = require('./live-harness.cjs');
const { runProbe, toTarget, coveredBy } = require('../picker/pick.cjs');
const { buildAnnotation, buildAnchors } = require('../core/annotation.cjs');
const { checkLive, identity } = require('../core/relocate.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'h9ab');
const PARTS = ['panel', 'btn', 'edit', 'row', 'dup0', 'label'];

function probe(info) {
  for (let i = 0; i < 4; i += 1) {
    let raw;
    try { raw = runProbe(info.opts); } catch (e) { H.raise(info.handle); H.wait(400); continue; }
    const target = toTarget(raw);
    if (String(((target.app || {}).rootHwnd) || '') === String(info.handle)) {
      return { target, occludedBy: coveredBy(raw, target.app), windowGone: raw.expectAlive === false };
    }
    H.raise(info.handle);
    H.wait(420);
  }
  return null;
}

function branchOf(ann, fresh) {
  const idOld = identity(ann.anchors);
  const idNew = identity(fresh);
  const usable = idOld.replace(/\|/g, '') !== '' && idNew.replace(/\|/g, '') !== '';
  if (usable && idOld === idNew) return '89-91 身份相同、指纹变了';
  const n1 = String(((ann.anchors || {}).parts || {}).textHint || '').trim();
  const n2 = String((fresh.element || {}).name || '').trim();
  if (n1 && n1 === n2) return '98-101 只有可见文字相同';
  return '其它支路';
}

// 一轮复对：每个部位取现场读数 → checkLive → 记下支路与指纹差异
function sweep(tag, live) {
  const rows = [];
  for (const p of live) {
    const s = probe(p);
    if (!s) { rows.push({ id: p.id, state: 'NO_SAMPLE' }); continue; }
    const res = checkLive(p.ann, s.target, { appRunning: true, occludedBy: s.occludedBy, windowGone: s.windowGone });
    const fresh = buildAnchors(s.target);
    rows.push({
      id: p.id, state: res.state, basis: res.basis,
      branch: res.state === 'unknown' && res.basis === 'identity' ? branchOf(p.ann, fresh) : '-',
      pathOld: String(p.ann.anchors.parts.structurePath || ''), pathNew: String(fresh.parts.structurePath || ''),
      fpOld: String(p.ann.anchors.fingerprint || '').slice(-8), fpNew: String(fresh.fingerprint || '').slice(-8),
    });
  }
  const by = {};
  rows.forEach((r) => { const k = r.state === 'unknown' ? r.state + '/' + r.branch : r.state; by[k] = (by[k] || 0) + 1; });
  console.log('  ' + tag + ' → ' + JSON.stringify(by));
  rows.filter((r) => r.state === 'unknown').slice(0, 3).forEach((r) => {
    console.log('      ' + r.id + ' 结构路径 卷宗="' + r.pathOld + '" 现场="' + r.pathNew + '" 指纹 …' + r.fpOld + ' vs …' + r.fpNew);
  });
  return { tag, rows, by };
}

function main() {
  const X = H.spawnForm({ outDir: OUT, name: 'abx', left: 120, top: 140, width: 620, height: 400, title: '弃权归因靶窗', timeoutMs: 600000 });
  H.raise(X.info.handle);
  H.wait(500);
  const live = [];
  for (const id of PARTS) {
    const p = (X.info.parts || []).filter((x) => x.id === id)[0];
    if (!p || !p.rect) continue;
    const info = { id, handle: X.info.handle, opts: { x: p.rect.x + Math.floor(p.rect.w / 2), y: p.rect.y + Math.floor(p.rect.h / 2), expectRoot: X.info.handle } };
    const s = probe(info);
    if (!s) { console.log('  ' + id + '：建卷宗时采不到，跳过'); continue; }
    info.ann = buildAnnotation({
      note: '弃权归因 ' + id, intent: 'fix', source: 'picker', target: s.target, provenance: {}, capture: { tookMs: 0, degraded: [] },
    }, { now: () => new Date() });
    live.push(info);
  }
  console.log('=== 弃权归因（靶窗 ' + X.info.handle + '，卷宗 ' + live.length + ' 份）===');

  const base = sweep('A 基线（桌面只有我这批窗，取样前先置顶）', live);

  const Y = H.spawnForm({ outDir: OUT, name: 'aby', left: 900, top: 200, width: 480, height: 300, title: '无关的第二扇窗', timeoutMs: 300000 });
  H.wait(700);
  const after = sweep('B 桌面多了一扇无关窗（不遮挡靶窗）', live);

  H.killForm(Y.rec);
  H.wait(1200);
  H.raise(X.info.handle);
  H.wait(500);
  const back = sweep('C 关掉那扇窗（回到 A 的桌面构成）', live);

  const cnt = (r) => Object.keys(r.by).filter((k) => k.indexOf('unknown') === 0).reduce((a, k) => a + r.by[k], 0);
  console.log('');
  console.log('=== 读数 ===');
  console.log('  弃权条数：A 基线 ' + cnt(base) + '/' + live.length + ' → B 多一扇窗 ' + cnt(after) + '/' + live.length + ' → C 关掉后 ' + cnt(back) + '/' + live.length);
  const driver = after.rows.filter((r) => r.branch.indexOf('89-91') === 0).length;
  console.log('  B 轮弃权里走 89-91（身份相同、指纹变）的：' + driver + '/' + cnt(after) + '；走 98-101（只有文字相同）的：' +
    after.rows.filter((r) => r.branch.indexOf('98-101') === 0).length);
  console.log('  ' + (cnt(after) > cnt(base) && driver > 0
    ? '归因成立：桌面顶层窗数量一变，结构路径里的序号就变，身份三样没变 → 弃权来自序号污染（H-1 同一个源）'
    : '归因不成立：多一扇窗没有把 present 打成弃权，61 次弃权另有其源（看上面三条结构路径）'));
  console.log('  样本边界：每轮取样前我都把靶窗置顶，所以 A 轮本身序号也可能与建卷宗时不同；这条腿看的是 B 相对 A 的增量，不是绝对值。');
}

try {
  main();
} catch (e) {
  console.log('H9AB: ERROR ' + e.message);
  process.exitCode = 2;
}
