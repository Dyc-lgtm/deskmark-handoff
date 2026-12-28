'use strict';
// 锚点身份的"该稳的稳不稳、该变的变不变"实测。跑这条的起因：
// 异窗对拍连跑两次给出相反结论——一次六窗指纹全等（15/15 撞），一次六窗互不相同，
// 差别只在结构路径里那段 Window/?#N：顶层窗口在桌面根下的同级序号被当成身份用了。
// 于是把它拆成能一眼判的问题：同一个窗、同一个控件，只开/关一个跟它无关的窗，它还认不认得自己。
// 复算：node tests/exp-anchor-stability.cjs
const fs = require('fs');
const path = require('path');
const H = require('./live-harness.cjs');
const { checkLive } = require('../core/relocate.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'anchor');
const rows = [];
const log = [];

function rec(key, base, s, before, after) {
  const res = s ? checkLive({ anchors: base.anchors, target: base.target }, s.target, { appRunning: true })
    : { state: 'NO_SAMPLE', basis: 'none', detail: '拿不到归属正确的样本' };
  const sameFp = s ? (s.anchors.fingerprint === base.anchors.fingerprint) : null;
  const line = '  ' + key.padEnd(16) + (s ? ('指纹' + (sameFp ? '相同' : '已变') + ' ' + H.fp(s) + ' 档=' + s.anchors.strength.padEnd(6)) : '样本缺失        ') +
    ' checkLive=' + res.state + '/' + res.basis + ' 重试' + ((s && s.probeTries) || '-') + '次 「' + String(res.detail).slice(0, 40) + '」' +
    (s ? (' 命中的是 "' + H.nameOf(s) + '"@' + JSON.stringify((s.target.element || {}).rect) + ' 路径=' + H.pathOf(s) + ' 类=' + ((s.target.element || {}).className || '')) : '');
  log.push(line);
  console.log(line);
  rows.push({ key, fp: s ? s.anchors.fingerprint : null, sameFp, strength: s ? s.anchors.strength : null,
    state: res.state, basis: res.basis, structurePath: s ? H.pathOf(s) : '', tries: s ? s.probeTries : 0,
    hitName: s ? ((s.target.element || {}).name || '') : '', hitRect: s ? (s.target.element || {}).rect : null,
    hitClass: s ? ((s.target.element || {}).className || '') : '', rectBefore: before || '', rectAfter: after || '' });
  return res;
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  console.log('=== 靶子：一个我自己起的沙箱窗（600x300 @420,340），采它左上角那块蓝面板 ===');
  const W = H.spawnForm({ name: 'target', left: 420, top: 340, width: 600, height: 300, title: '稳定靶窗' });
  const base = H.sample(W.info, 'panel');
  if (!base) {
    console.log('靶子本身都采不到，桌面遮挡太凶，这条腿没法跑');
    H.killForm(W.rec);
    process.exitCode = 2;
    return;
  }
  console.log('  基准 指纹=' + H.fp(base) + ' 档=' + base.anchors.strength + ' 路径=' + H.pathOf(base));
  rec('①再采一次', base, H.sample(W.info, 'panel'));

  console.log('');
  console.log('=== 干扰：开一个跟它毫无关系的窗，再关掉 ===');
  const X = H.spawnForm({ name: 'noise', left: 1500, top: 60, width: 340, height: 260, title: '无关窗' });
  rec('②开了无关窗', base, H.sample(W.info, 'panel'));
  const Y = H.spawnForm({ name: 'noise2', left: 1500, top: 420, width: 340, height: 260, title: '无关窗二' });
  rec('③又开一个', base, H.sample(W.info, 'panel'));
  H.killForm(Y.rec);
  rec('④关掉第二个', base, H.sample(W.info, 'panel'));
  H.killForm(X.rec);
  rec('⑤两个都关掉', base, H.sample(W.info, 'panel'));

  console.log('');
  console.log('=== 用户真会做的四种动作（这些都不该改变身份）===');
  // 动作改由 fixture 在 UI 线程里做，做完重报 rects；每条都带独立 Win32 回读自证。
  // 上一版用外部 SetWindowPos，实测纹丝不动，"挪窗后指纹已变"其实是探测点落到隔壁控件上——空转读数。
  let p0 = JSON.stringify(W.info.window) + ' | winRect=' + H.winRect(W.info.handle);
  const proof = () => JSON.stringify(W.info.window) + ' | winRect=' + H.winRect(W.info.handle);
  H.command(W, 'move ' + (W.info.window.x + 150) + ' ' + (W.info.window.y + 90));
  rec('⑥挪窗 +150+90', base, H.sample(W.info, 'panel'), p0, proof());
  p0 = proof();
  H.command(W, 'size ' + Math.round(W.info.window.w * 1.15) + ' ' + Math.round(W.info.window.h * 1.15));
  rec('⑦放大 15%', base, H.sample(W.info, 'panel'), p0, proof());
  p0 = proof();
  H.command(W, 'title 整个换了个标题完全不相干');
  rec('⑧改掉窗口标题', base, H.sample(W.info, 'panel'), p0, proof() + ' title=' + JSON.stringify(W.info.title));
  p0 = proof();
  H.command(W, 'label 彻底换了一句话跟原来没关系\nedit draft-99');
  rec('⑨改掉控件文案', base, H.sample(W.info, 'panel'), p0, proof() + ' label=' + JSON.stringify(W.info.labelText));

  console.log('');
  console.log('=== 同一个窗里 10 个部位两两对拍（不同对象，本应彼此不同）===');
  const parts = (W.info.parts || []).map((p) => p.id);
  const got = [];
  for (const id of parts) {
    const s = H.sample(W.info, id);
    if (!s) { console.log('  ' + id + '：采不到，跳过'); continue; }
    got.push(s);
    console.log('  ' + id.padEnd(6) + ' ' + H.ctOf(s).padEnd(6) + ' 指纹=' + H.fp(s) + ' 档=' + s.anchors.strength +
      ' name="' + H.nameOf(s) + '" sib=' + ((s.target.element || {}).siblingIndex) + '/' + ((s.target.element || {}).siblingCount) +
      ' 重试' + s.probeTries + '次');
  }
  const clashes = [];
  for (let i = 0; i < got.length; i += 1) {
    for (let j = i + 1; j < got.length; j += 1) {
      if (got[i].anchors.fingerprint === got[j].anchors.fingerprint) {
        clashes.push(got[i].partId + '↔' + got[j].partId);
      }
    }
  }
  console.log('  同窗撞指纹：' + clashes.length + ' 对 → ' + clashes.join(', '));

  H.killForm(W.rec);

  const changed = rows.filter((r) => r.sameFp === false).map((r) => r.key);
  const stable = rows.filter((r) => r.sameFp === true).map((r) => r.key);
  console.log('');
  console.log('=== 读数 ===');
  console.log('  指纹没变（身份稳）：' + (stable.join(', ') || '无'));
  console.log('  指纹变了（身份不稳）：' + (changed.join(', ') || '无'));
  console.log('  开/关无关窗三连（②③④⑤）里指纹变了几次：' + rows.slice(1, 5).filter((r) => r.sameFp === false).length + '/4');
  console.log('  挪窗/放大/改标题/改文案（⑥⑦⑧⑨）里指纹变了几次：' + rows.slice(5, 9).filter((r) => r.sameFp === false).length + '/4');
  console.log('  扰动自证（现读窗口矩形 l,t,w,h）：' + rows.slice(5, 9).map((r) => r.key + ' 【' + r.rectBefore + ' → ' + r.rectAfter + '】').join('  |  '));
  console.log('  每条动作命中的元素：' + rows.map((r) => r.key + '=' + JSON.stringify(r.hitName) + '@' + JSON.stringify(r.hitRect)).join('  '));
  console.log('  判据：②③④⑤ 只要出现"变"，就证明结构路径吃了全局窗口序号；⑥⑦⑧ 出现"变"是另一类不稳。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), base: { fp: base.anchors.fingerprint, strength: base.anchors.strength, structurePath: H.pathOf(base) }, rows, clashes, log }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('STABILITY: ERROR ' + e.message);
  process.exitCode = 2;
}
