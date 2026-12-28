'use strict';
// 对拍 Gemini T5b 的 H-5（UIA 无障碍属性值不值得装袋）与 H-6（近邻兄弟文本补语义）。
// 判据照抄对方原文：
//   H-5 活＝有效非空率 ≥25% 且扰动后一致率 ≥80%；死＝有效非空率 <10% 或一致率 <60%。
//   H-6 活＝有效功能词命中率 ≥50% 且单次额外耗时 ≤150ms；死＝命中率 <20% 或 >500ms。
// 注意这是"上限读数"：fixture 里我特意写了 AccessibleName / AccessibleDescription，
// 现实里大多数应用不填，命中率只会比我这里低——所以这条腿回答的是"装了有没有用"，不是"普遍能拿到多少"。
// 复算：node tests/exp-h56-semantics.cjs
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'h56');
const EXTRA = path.join(__dirname, 'fixtures', 'uia-extra.ps1');
const FIELDS = ['helpText', 'itemStatus', 'localizedControlType', 'acceleratorKey', 'accessKey', 'labeledBy', 'legacyDescription', 'legacyRole', 'itemValue'];
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

function extra(x, y) {
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', EXTRA, '-X', String(x), '-Y', String(y)],
    { encoding: 'utf8', timeout: 90000 });
  const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  if (!line || line.charAt(0) !== '{') {
    return { error: 'E_EXTRA_NO_JSON exit=' + r.status + ' ' + String(r.stderr || '').split(/\r?\n/).filter(Boolean).slice(-1)[0] };
  }
  return JSON.parse(line);
}

function centerOf(s) {
  const r = (s.target.element || {}).rect || s.at;
  return { x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) };
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  console.log('=== 起语义靶窗（按钮带 AccessibleDescription、行内五个同名按钮）===');
  const W = H.spawnForm({ name: 'sem', left: 420, top: 340, width: 600, height: 300, title: '语义靶窗' });
  const ids = (W.info.parts || []).map((p) => p.id);
  const rows = [];
  for (const id of ids) {
    const s = H.sample(W.info, id);
    if (!s) { console.log('  ' + id + '：采不到，跳过'); continue; }
    const c = centerOf(s);
    const a = extra(c.x, c.y);
    rows.push({ id, name: a.name || H.nameOf(s), first: a, sample: s });
    console.log('  ' + id.padEnd(6) + ' name="' + String(a.name || '').slice(0, 16) + '" help="' + String(a.helpText || '').slice(0, 20) +
      '" status="' + String(a.itemStatus || '') + '" labeledBy="' + String(a.labeledBy || '') + '" accKey="' + String(a.acceleratorKey || '') +
      '" locType="' + String(a.localizedControlType || '') + '" legacyDesc="' + String(a.legacyDescription || '').slice(0, 18) +
      '" value="' + String(a.itemValue || '') + '" walkMs=' + a.walkerMs);
  }

  // 扰动＝把窗挪 40px（用户常态），再看这些属性会不会跟着变
  console.log('');
  const before = JSON.stringify(W.info.window);
  H.command(W, 'move ' + (W.info.window.x + 150) + ' ' + (W.info.window.y + 90) + '\ntitle 换了标题');
  console.log('=== 扰动（挪窗 +150,+90 并换标题，实测窗位 ' + before + ' → ' + JSON.stringify(W.info.window) + '）后逐字段比对 ===');
  H.wait(500);
  const after = [];
  for (const r of rows) {
    const s = H.sample(W.info, r.id);
    if (!s) { after.push({ id: r.id, missing: true }); continue; }
    const c = centerOf(s);
    const d = extra(c.x, c.y);
    after.push({ id: r.id, data: d });
    console.log('  ' + r.id.padEnd(6) + ' 挪后 name="' + String(d.name || '').slice(0, 16) + '" help="' + String(d.helpText || '').slice(0, 22) + '" status="' + String(d.itemStatus || '') + '" legacy="' + String(d.legacyDescription || '').slice(0, 22) + '"');
  }
  console.log('');
  console.log('=== 字段统计（' + rows.length + ' 个控件）===');
  let anyEffective = 0;
  let anyStable = 0;
  let anyNonEmpty = 0;
  for (const f of FIELDS) {
    const nonEmpty = rows.filter((r) => String(r.first[f] || '') !== '');
    const effective = nonEmpty.filter((r) => norm(r.first[f]) !== norm(r.first.name) && norm(r.first[f]) !== norm(r.first.localizedControlType));
    const paired = effective.map((r) => {
      const b = after.filter((x) => x.id === r.id)[0];
      return b && b.data ? (norm(b.data[f]) === norm(r.first[f]) ? 1 : 0) : null;
    }).filter((x) => x !== null);
    const stable = paired.filter((x) => x === 1).length;
    if (nonEmpty.length) anyNonEmpty += 1;
    if (effective.length) anyEffective += 1;
    if (paired.length && stable === paired.length) anyStable += 1;
    console.log('  ' + f.padEnd(22) + ' 非空 ' + nonEmpty.length + '/' + rows.length +
      '  有效非空(≠name≠类型) ' + effective.length + '/' + rows.length +
      '  挪窗后一致 ' + stable + '/' + paired.length);
  }
  const rateEff = rows.length ? (rows.filter((r) => FIELDS.some((f) => norm(r.first[f]) !== '' && norm(r.first[f]) !== norm(r.first.name) && norm(r.first[f]) !== norm(r.first.localizedControlType))).length / rows.length) : 0;
  const pairsForStability = rows.reduce((n, r) => n + FIELDS.filter((f) => {
    const b = after.filter((x) => x.id === r.id)[0];
    return norm(r.first[f]) !== '' && b && b.data && norm(b.data[f]) !== '';
  }).length, 0);
  const stableCount = rows.reduce((n, r) => n + FIELDS.filter((f) => {
    const b = after.filter((x) => x.id === r.id)[0];
    return norm(r.first[f]) !== '' && b && b.data && norm(b.data[f]) === norm(r.first[f]);
  }).length, 0);
  const walkMs = rows.map((r) => Number(r.first.walkerMs) || 0).concat(after.map((x) => Number((x.data || {}).walkerMs) || 0)).filter((x) => x > 0);
  const maxWalk = walkMs.length ? Math.max.apply(null, walkMs) : 0;
  const avgWalk = walkMs.length ? Math.round(walkMs.reduce((a, b) => a + b, 0) / walkMs.length) : 0;

  console.log('');
  console.log('=== 近邻兄弟（H-6）===');
  let withSib = 0;
  let usefulSib = 0;
  for (const r of rows) {
    const sib = [].concat(r.first.prevSiblings || [], r.first.nextSiblings || []).filter((x) => norm(x.name) !== '');
    const uniq = sib.filter((x) => norm(x.name) !== norm(r.first.name));
    if (sib.length) withSib += 1;
    if (uniq.length) usefulSib += 1;
    console.log('  ' + r.id.padEnd(6) + ' 兄弟非空 ' + sib.length + ' 个，其中与自身不同 ' + uniq.length + ' 个 → ' +
      uniq.slice(0, 3).map((x) => JSON.stringify(String(x.name).slice(0, 14))).join(' '));
  }
  let emptyNamed = 0;
  let emptyNamedSaved = 0;
  for (const r of rows) {
    if (norm(r.first.name) !== '') continue;
    emptyNamed += 1;
    const sib = [].concat(r.first.prevSiblings || [], r.first.nextSiblings || []).filter((x) => norm(x.name) !== '');
    if (sib.length) emptyNamedSaved += 1;
  }

  console.log('');
  console.log('=== 判据读数 ===');
  console.log('  H-5 有效非空率（该控件至少一个字段带来 Name 之外的信息）：' + Math.round(rateEff * 100) + '%（判据 ≥25% 活 / <10% 死）');
  console.log('  H-5 挪窗后一致率：' + stableCount + '/' + pairsForStability + (pairsForStability ? ' = ' + Math.round((stableCount / pairsForStability) * 100) + '%' : '（无可比字段）'));
  console.log('  H-5 覆盖到的字段种类：' + anyEffective + '/' + FIELDS.length);
  console.log('  H-6 有兄弟文本的控件：' + withSib + '/' + rows.length + '；能拿到与自身不同词的：' + usefulSib + '/' + rows.length);
  console.log('  H-6 专挑 name 为空的控件（才是近邻文本真正救场的场景）：' + emptyNamed + ' 个，其中被兄弟文本补上的 ' + emptyNamedSaved + ' 个');
  console.log('  H-6 兄弟遍历自身耗时：均值 ' + avgWalk + 'ms / 最大 ' + maxWalk + 'ms（判据 ≤150ms 活 / >500ms 死；不含 powershell 起进程）');
  const h5 = rateEff >= 0.25 && pairsForStability > 0 && (stableCount / pairsForStability) >= 0.8 ? 'H-5 活'
    : (rateEff < 0.1 || (pairsForStability > 0 && stableCount / pairsForStability < 0.6) ? 'H-5 死' : 'H-5 中间态');
  const ratio6 = rows.length ? usefulSib / rows.length : 0;
  const h6 = ratio6 >= 0.5 && maxWalk <= 150 ? 'H-6 活' : (ratio6 < 0.2 || maxWalk > 500 ? 'H-6 死' : 'H-6 中间态');
  console.log('  结论：' + h5 + '；' + h6);
  console.log('  样本边界（必须写进结论）：只有我自己的沙箱窗，控件数 ' + rows.length + '，且无障碍属性是我为它写好的；真实应用不填时全空。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({
    at: new Date().toISOString(), h5, h6, rateEff, stableCount, pairsForStability, maxWalk, avgWalk,
    rows: rows.map((r) => ({ id: r.id, first: r.first })), after,
  }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
  H.killForm(W.rec);
}

try {
  main();
} catch (e) {
  console.log('H56: ERROR ' + e.message);
  process.exitCode = 2;
}
