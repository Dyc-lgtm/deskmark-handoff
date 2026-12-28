'use strict';
// 显式现场核对：这条批注指的东西现在还在不在原位。**只有人或 Agent 主动跑它才扫桌面**（ADR-0004 结论 5）。
// 发送链路（cli/send.cjs）绝不 import 本文件——一旦把这里的结果塞回发送，就等于把可用性又绑回桌面。
const path = require('path');
const { runProbe, toTarget, coveredBy } = require('../picker/pick.cjs');
const { parseArgs } = require('../core/args.cjs');
const { checkLive, tookMs } = require('../core/relocate.cjs');
const { clean } = require('../core/norm.cjs');
const { createStore, defaultRoot } = require('../core/store.cjs');

const STATE_CN = { present: '还在原位', moved: '找回来了，位置变了', occluded: '找得到，但被别的窗口压着', gone: '当前找不到了', unknown: '无法确认' };

function rectOf(ann) {
  const t = ann.target || {};
  return (t.region && t.region.rect) || (t.element && t.element.rect) || null;
}

// 只戳矩形中心点是不够的：被别的窗口压住时，UIA 报的是压在上面那个界面里的元素，
// 光看身份不匹配就会把「遮挡」读成「没了」（F-003）。所以核对时把卷宗存的顶层窗口句柄一并交给探针：
// 它回来 expectAlive（那个窗口还在不在）与 covered（还在、这块像素本归它、可压在上面的是别人）。
function checkOne(ann, opts) {
  const o = opts || {};
  const probe = o.probeFn || runProbe;
  const started = Date.now();
  const r = rectOf(ann);
  if (!r) return { state: 'unknown', basis: 'none', detail: '批注里没有坐标，无法核对现场', matched: '', occludedBy: '', rect: null, tookMs: 0 };
  const ownApp = (ann.target || {}).app || {};
  const expectRoot = Number(ownApp.rootHwnd) || 0;
  let candidate = null;
  let probeError = '';
  let occludedBy = '';
  let windowGone = false;
  try {
    const got = probe({ x: r.x + Math.round(r.w / 2), y: r.y + Math.round(r.h / 2), expectRoot });
    candidate = got ? toTarget(got) : null;
    occludedBy = coveredBy(got, ownApp);
    // 卷宗里那个顶层窗口已经不在了：换任何一个界面上的元素都不算"找回"，也不该说成被压着
    windowGone = expectRoot > 0 && !!got && got.expectAlive === false;
  } catch (e) {
    probeError = e.message;
  }
  const res = checkLive(ann, candidate, {
    probeError,
    appRunning: o.appRunning,
    occludedBy: occludedBy || o.occludedBy,
    windowGone,
    tolerancePx: o.tolerancePx,
  });
  res.tookMs = tookMs(started);
  return res;
}

// 核对并把结论写进 livecheck 段（显式加餐，不参与发送）。store/probeFn 可注入，契约测试据此跑不带探针的腿。
function checkById(opts) {
  const o = opts || {};
  const store = o.store || createStore({ root: o.root || defaultRoot() });
  const ann = store.read(o.id);
  const res = checkOne(ann, o);
  const dir = store.dirOf(ann.id);
  if (o.nosave) return { ann, res, dir, saved: false };
  const next = store.patch(ann.id, (cur) => {
    cur.livecheck = {
      at: new Date().toISOString(),
      state: res.state,
      basis: res.basis,
      detail: clean(res.detail, 300),
      tookMs: res.tookMs,
    };
    if (res.occludedBy) cur.livecheck.occludedBy = clean(res.occludedBy, 200);
    if (res.rect) cur.livecheck.rect = res.rect;
    return cur;
  });
  return { ann: next, res, dir, saved: true };
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (!a.kv.id) {
    process.stdout.write('用法：node cli/locate.cjs --id=<批注号> [--nosave]\n');
    process.stdout.write('这是显式加餐：发送不需要它，窗口关了它也没用。匣子位置 ' + defaultRoot() + '\n');
    process.exitCode = 1;
    return;
  }
  let out;
  try {
    out = checkById({ id: a.kv.id, root: a.kv.root, nosave: !!a.flags.nosave });
  } catch (e) {
    process.stdout.write('核对失败：' + e.message + '\n');
    process.exitCode = 1;
    return;
  }
  const res = out.res;
  process.stdout.write('现场：' + (STATE_CN[res.state] || res.state) + '（依据 ' + res.basis + '，' + res.tookMs + 'ms）\n' + '　　' + res.detail + '\n');
  if (res.matched) process.stdout.write('　现在这个位置是：' + res.matched + '\n');
  if (out.saved) process.stdout.write('已写进这条批注的 livecheck 段：' + path.join(out.dir, 'annotation.json') + '\n');
  else process.stdout.write('--nosave：本次结论不落盘\n');
}

if (require.main === module) main();

module.exports = { checkOne, checkById, rectOf, STATE_CN };
