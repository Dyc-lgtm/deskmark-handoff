'use strict';
// 对拍 Gemini T5b 的 H-1（跨窗指纹碰撞 / 伪 strong）。判据照抄对方原文：
//   活＝≥1 对"不同窗口、无 AutomationId"的控件指纹相等，且 checkLive 报 present/moved；0 对＝死。
// 为什么重写：上一版自建起手式，六个窗共用一个 done.flag，杀任一个等于通知全部窗退出，
// 读数随桌面遮挡来回翻（一次 15/15 撞、一次 3/15）。现在统一走 live-harness（每窗独立 done 文件 + 归属校验）。
// 结构路径里那段 Window/?#N 是本条的根因证据：顶层窗在桌面根下的同级序号被当成身份用了。
// 复算：node tests/exp-h1-collision.cjs
const fs = require('fs');
const path = require('path');
const H = require('./live-harness.cjs');
const { checkLive } = require('../core/relocate.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'h1');
const SPECS = [
  { name: 'A', title: 'Alpha 一号窗', left: 1600, top: 60, width: 340, height: 260 },
  { name: 'B', title: 'Beta 二号窗不一样', left: 1600, top: 420, width: 380, height: 300 },
  { name: 'C', title: 'Gamma 三号', left: 1600, top: 780, width: 300, height: 240 },
  { name: 'D', title: 'Delta 四号窗四号窗四号', left: 40, top: 880, width: 420, height: 220 },
  { name: 'E', title: 'Eps 五', left: 520, top: 880, width: 340, height: 260 },
  { name: 'F', title: 'Zeta 六号窗', left: 1000, top: 880, width: 340, height: 260 },
];

function aidOf(s) { return String(((s.target || {}).element || {}).automationId || ''); }
function annOf(s) { return { anchors: s.anchors, target: s.target }; }

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const wins = [];
  const samples = [];
  let dropped = 0;
  for (const spec of SPECS) {
    const w = H.spawnForm(Object.assign({ outDir: OUT, raiseMs: 200 }, spec));
    wins.push(w);
    const s = H.sample(w.info, 'panel');
    if (!s) {
      dropped += 1;
      console.log(spec.name + '：5 次都拿不到归属正确的样本，丢掉不计数');
      continue;
    }
    samples.push(Object.assign({ spec: spec }, s));
    const el = s.target.element;
    console.log('  ' + spec.name + ' 档=' + s.anchors.strength + ' 指纹=' + H.fp(s) + ' aid="' + aidOf(s) +
      '" 类=' + String(el.className).slice(0, 30) + ' 路径=' + H.pathOf(s) + ' 标题="' + String(s.target.app.windowTitle || '') + '"');
  }

  console.log('');
  console.log('=== 异窗两两对拍（' + samples.length + ' 窗 = ' + (samples.length * (samples.length - 1) / 2) + ' 对）===');
  const pairs = [];
  for (let i = 0; i < samples.length; i += 1) {
    for (let j = i + 1; j < samples.length; j += 1) {
      const a = samples[i];
      const b = samples[j];
      const res = checkLive(annOf(a), b.target, { appRunning: true });
      const sameFp = a.anchors.fingerprint === b.anchors.fingerprint;
      const bothNoAid = aidOf(a) === '' && aidOf(b) === '';
      pairs.push({ pair: a.spec.name + '↔' + b.spec.name, sameFp, bothNoAid, state: res.state, basis: res.basis, detail: res.detail });
      console.log('  ' + a.spec.name + '↔' + b.spec.name + ' 指纹相同=' + (sameFp ? '是' : '否') +
        ' 都无aid=' + (bothNoAid ? '是' : '否') + ' checkLive=' + res.state + '/' + res.basis + ' 「' + String(res.detail).slice(0, 34) + '」');
    }
  }
  const collisions = pairs.filter((p) => p.sameFp && p.bothNoAid);
  const falseLive = collisions.filter((p) => p.state === 'present' || p.state === 'moved');

  // 六窗采完先收干净，再谈"同屏时会不会因为多了一个窗就改身份"
  wins.forEach((w) => H.killForm(w.rec));

  console.log('');
  console.log('=== 判据读数 ===');
  console.log('  异窗无 aid 且指纹相等的对数：' + collisions.length + '/' + pairs.length + '（丢掉拿不到归属的窗 ' + dropped + ' 个）');
  console.log('  其中 checkLive 报 present/moved（＝把别人窗里的东西认成"还在原位"）：' + falseLive.length + ' 对');
  console.log('  六窗档位分布：' + samples.map((s) => s.anchors.strength).join(', '));
  console.log('  六窗结构路径：' + samples.map((s) => H.pathOf(s)).join(' | '));
  console.log('  路径里顶层窗序号取值：' + JSON.stringify(samples.map((s) => ((H.pathOf(s).match(/Window\/\?#(\d+)/) || [])[1] || '-'))));
  console.log('  H-1 判据（原文：≥1 对碰撞且 checkLive 命中 present/moved 即活）：' + (falseLive.length >= 1 ? 'H-1 活' : (collisions.length ? 'H-1 半（撞了但 checkLive 没误判 present/moved）' : 'H-1 死')));
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({
    at: new Date().toISOString(), collisions: collisions.length, falseLive: falseLive.length, pairs,
    samples: samples.map((s) => ({ name: s.spec.name, title: s.spec.title, size: s.spec.width + 'x' + s.spec.height,
      strength: s.anchors.strength, fp: s.anchors.fingerprint, aid: aidOf(s), structurePath: H.pathOf(s),
      className: s.target.element.className, windowTitle: s.target.app.windowTitle, nativeWindowHandle: s.target.element.nativeWindowHandle })),
  }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('H1: ERROR ' + e.message);
  process.exitCode = 2;
}
