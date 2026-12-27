'use strict';
// 圈选层桥与区域取点的契约：全程用假读数，不起 PowerShell、不动真鼠标。
// 要钉住三件事：没圈成不许变成"圈了个空区域"；圈了一块不等于圈到了中心那个控件；探针读不到时区域照样能建档。
const fs = require('fs');
const path = require('path');
const { createSuite, tmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { runOverlay, centerOf, loadOverlaySchema } = require('./overlay.cjs');
const { enclosed, regionTarget } = require('./pick.cjs');
const { main } = require('./pick.cjs');
const { createStore } = require('../core/store.cjs');

const t = createSuite('picker/overlay');
const root = tmpDir('ovl');

function fakeRunner(obj, status) {
  return () => ({ status: status === undefined ? 0 : status, stdout: JSON.stringify(obj), stderr: '' });
}

const regionRead = {
  overlay: 'deskmark.overlay/1',
  ok: true,
  mode: 'region',
  tookMs: 223,
  hwnd: '45550842',
  screen: { x: 0, y: 0, w: 2560, h: 1440 },
  scale: 1.25,
  scaleVia: 'shcore',
  phase: 'selected',
  frozenOk: true,
  frozenVia: 'layer-hidden',
  rect: { x: 120, y: 80, w: 221, h: 181 },
};

t.eq(loadOverlaySchema().$id, 'deskmark.overlay/1', 'schema 真被代码读到（DM-004）');

// 脚本回吐的字段必须都在 schema 里声明过。漏一个，桥就把一次真圈选整条判成脏数据（12-27 加 hint 时漏过一次，
// 只在活体腿上炸出来）。这条腿直接读 overlay.ps1 的 Emit 形状对账，不靠人记着改两处。
const psSrc = fs.readFileSync(path.join(__dirname, 'overlay.ps1'), 'utf8');
function blockAfter(marker) {
  const at = psSrc.indexOf(marker);
  if (at < 0) return '';
  let d = 0;
  for (let i = at + marker.length - 1; i < psSrc.length; i++) {
    if (psSrc.charAt(i) === '{') d++;
    else if (psSrc.charAt(i) === '}') {
      d--;
      if (d === 0) return psSrc.slice(at + marker.length, i);
    }
  }
  return '';
}
function keysOf(body) {
  return body.split(/[;\r\n]/).map((s) => (s.match(/^\s*([a-zA-Z][a-zA-Z0-9]*)\s*=/) || [])[1]).filter(Boolean);
}
const emitted = Array.from(new Set(
  keysOf(blockAfter('Emit ([ordered]@{'))
    .concat(keysOf(blockAfter('$out = [ordered]@{')))
    .concat((psSrc.match(/\$out\.([a-zA-Z][a-zA-Z0-9]*)\s*=/g) || []).map((m) => m.match(/\$out\.([a-zA-Z][a-zA-Z0-9]*)/)[1]))
));
const declared = Object.keys(loadOverlaySchema().properties);
const undeclared = emitted.filter((k) => declared.indexOf(k) < 0);
t.ok(emitted.length >= 10, '对账前先从脚本里认全回吐字段（这次认到 ' + emitted.length + ' 个，形状换了这条腿要跟着换）');
t.eq(['overlay', 'tookMs', 'scaleVia', 'hint', 'rect', 'point'].filter((k) => emitted.indexOf(k) < 0).join(','), '', 'camelCase 与条件追加的字段都认到了，不是只扫了半截');
t.eq(undeclared.join(','), '', 'overlay.ps1 回吐的字段 schema 全声明了');
t.ok(emitted.indexOf('screen') >= 0 && emitted.indexOf('scale') >= 0, '认到的字段里含 screen/scale，不是空跑一遍');
const ok1 = runOverlay({ runner: fakeRunner(regionRead) });
t.eq(ok1.ok, true, '一次正常圈块：ok');
t.eq(ok1.rect.x, 120, '矩形按物理像素回传');
t.eq(ok1.rect.w, 221, '宽度不被改');
t.eq(ok1.scale, 1.25, '缩放随读数带出（截图与坐标换算都要它）');
t.eq(ok1.screen.w, 2560, '整屏尺寸带出，多屏时能判断落在哪块');

// 定格那一步的成败必须原样带回：主循环靠它决定卷宗里写不写「图缺这一张」，不许静默退化。
t.eq(ok1.frozenOk, true, '定格成功随读数带出');
t.eq(ok1.frozenVia, 'layer-hidden', '定格时层怎么藏的记下来（层压着自己会被探针认成目标）');
const noFrame = runOverlay({ runner: fakeRunner(Object.assign({}, regionRead, { frozenOk: false, frozenVia: 'no-layer', frozenReason: 'E_DISK_FULL' })) });
t.eq(noFrame.ok, true, '定格失败不算没圈——框还是人亲手圈的');
t.eq(noFrame.frozenReason, 'E_DISK_FULL', '为什么没定格要带回去，好写进卷宗的降级台账');

const pointRead = Object.assign({}, regionRead, { mode: 'point', point: { x: 900, y: 400 } });
delete pointRead.rect;
const ok2 = runOverlay({ runner: fakeRunner(pointRead) });
t.eq(ok2.mode, 'point', '点选模式分得开');
t.eq(ok2.point.y, 400, '点坐标回传');

// 桥到脚本的参数腿：漏传"多久退"，脚本照样回"成功"，只是把人糊在黑屏下面；漏传提示语同理
let seen = [];
function spy(obj) {
  return (cmd, args) => {
    seen = args;
    return { status: 0, stdout: JSON.stringify(obj), stderr: '' };
  };
}
function flagVal(f) {
  const i = seen.indexOf(f);
  return i < 0 ? '' : seen[i + 1];
}
runOverlay({ runner: spy(regionRead), maxMs: 9000, autoCancelMs: 700, outFile: 'x.json', selfTest: true, selfRect: { x1: 10, y1: 20, x2: 30, y2: 40 } });
t.eq(flagVal('-MaxMs'), '9000', '退出上界真传下去了');
t.eq(flagVal('-AutoCancelMs'), '700', '短超时（活体腿用）传下去');
t.eq(flagVal('-OutFile'), 'x.json', 'stdout 被 PS 转录吃掉时的落盘出口');
t.ok(seen.indexOf('-SelfTest') >= 0, '自圈要显式开，默认永远不开');
t.eq(flagVal('-SelfX1'), '10', '自圈坐标按屏幕像素传');
t.eq(flagVal('-SelfY2'), '40', '右下角也传');
runOverlay({ runner: spy(regionRead) });
t.eq(flagVal('-MaxMs'), '20000', '调用方不给上界时桥自己补一个，不留给脚本猜');
t.ok(/20 秒后自动退出/.test(flagVal('-Hint')), '提示语要说清多久退：' + flagVal('-Hint'));
t.ok(flagVal('-Hint').indexOf('拖一块') === 0, '提示语先说要干什么');
runOverlay({ runner: spy(regionRead), hint: '' });
t.eq(seen.indexOf('-Hint'), -1, 'hint 给空串＝明确不要提示，不塞默认文案');
t.eq(runOverlay({ runner: spy(regionRead), maxMs: 6000 }).ok, true, '带参数不影响读数');
t.ok(/6 秒后自动退出/.test(flagVal('-Hint')), '上界改了提示语也跟着改：' + flagVal('-Hint'));

// 没圈成＝ok=false 且说不出矩形，绝不给调用方留一个"空区域"当证据
const cancel = runOverlay({ runner: fakeRunner({ overlay: 'deskmark.overlay/1', ok: false, cancelled: true, phase: 'cancelled', frozenOk: false, frozenVia: 'not-requested', reason: 'no-selection (Esc or timeout)', tookMs: 1200, screen: { x: 0, y: 0, w: 2560, h: 1440 }, scale: 1.25 }, 3) });
t.eq(cancel.ok, false, '按了 Esc 就是没圈成');
t.eq(cancel.cancelled, true, '取消与出错分得开');
t.eq(cancel.rect, undefined, '取消时不许凭空长出矩形');
t.ok(/Esc|timeout/.test(cancel.reason), '退出原因照实带回来：' + cancel.reason);

// 野字段与缺字段都要挡（探针脚本改字段而忘了改 schema，是这类桥最常见的烂法）
const wild = runOverlay({ runner: fakeRunner(Object.assign({}, regionRead, { hoverHwnd: 'x' })) });
t.ok(/E_OVERLAY_SCHEMA/.test(wild.error), '未声明字段当场拒：' + wild.error);
const missing = Object.assign({}, regionRead);
delete missing.screen;
t.ok(/E_OVERLAY_SCHEMA/.test(runOverlay({ runner: fakeRunner(missing) }).error), '缺 required 也拒');
t.ok(/E_OVERLAY_SCHEMA/.test(runOverlay({ runner: fakeRunner(Object.assign({}, regionRead, { rect: { x: 1, y: 1, w: 0, h: 5 } })) }).error), '零宽矩形不是合法圈选');
t.ok(/E_OVERLAY_JSON/.test(runOverlay({ runner: () => ({ status: 0, stdout: 'not json at all' }) }).error), '探针胡说话要报读不出');
t.ok(/E_OVERLAY_EMPTY/.test(runOverlay({ runner: () => ({ status: 1, stdout: '', stderr: 'E_X' }) }).error), '什么都没回就是要报错');

// 只写文件不写标准输出的那条路（ShowDialog 抢控制台时的兜底）
const viaFile = path.join(root, 'ovl.json');
fs.writeFileSync(viaFile, JSON.stringify(regionRead));
const ok3 = runOverlay({ runner: () => ({ status: 0, stdout: '', stderr: '' }), outFile: viaFile });
t.eq(ok3.ok && ok3.rect.h, 181, '标准输出空着时按 -OutFile 落的那份读');

t.eq(centerOf({ x: 0, y: 0, w: 10, h: 20 }).x, 5, '中心点取整');
t.eq(centerOf({ x: 120, y: 80, w: 221, h: 181 }).y, 171, '中心点用在探针取点上是合法的');

// —— enclosed：整块落在控件里才算圈到了它
const box = { x: 100, y: 100, w: 120, h: 80 };
t.eq(enclosed(box, { x: 110, y: 110, w: 60, h: 40 }), true, '控件整个在框内');
t.eq(enclosed(box, { x: 100, y: 100, w: 120, h: 80 }), true, '正好贴边算圈到');
t.eq(enclosed(box, { x: 101, y: 101, w: 120, h: 40 }), true, '右边超出 1px 在容差内（红框本来就画不准）');
t.eq(enclosed(box, { x: 90, y: 100, w: 120, h: 80 }), false, '控件比框大＝只圈到一部分，不算圈到它');
t.eq(enclosed(box, null), false, '没读到控件就是没读到');

function probeOf(rect, over) {
  return Object.assign(
    {
      probe: 'deskmark.probe/2',
      point: { x: 160, y: 140 },
      processId: 4242,
      processName: 'chrome',
      controlType: 'ControlType.Button',
      automationId: 'submit',
      name: '提交',
      className: 'btn',
      framework: 'Chrome',
      rect,
      scale: 1.25,
      monitor: '\\\\.\\DISPLAY1',
    },
    over || {}
  );
}

const inside = regionTarget(probeOf({ x: 110, y: 110, w: 60, h: 40 }), box, { scale: 1.25 });
t.eq(inside.kind, 'region', '圈块模式的 target 是 region');
t.eq(inside.region.rect.w, 120, '卷宗记的是用户圈的那块，不是控件自己的矩形');
t.eq(inside.element && inside.element.automationId, 'submit', '整块落在控件里＝这个控件的身份算数');
const partial = regionTarget(probeOf({ x: 90, y: 100, w: 400, h: 300 }), box, { scale: 1.25 });
t.eq(partial.element, undefined, '只圈到大控件一角，不许把它的 AutomationId 当成锚点');
t.eq(partial.app.process, 'chrome', '窗口归属仍然留下，Agent 知道是哪个程序');

// —— main() 的接线：用假圈选层与假探针跑完整流程，看落盘的那份卷宗
const box2 = path.join(root, 'box');
const store = createStore({ root: box2 });
function capture(fn) {
  const real = process.stdout.write.bind(process.stdout);
  let buf = '';
  const code0 = process.exitCode;
  process.stdout.write = (s) => {
    buf += String(s);
    return true;
  };
  process.exitCode = undefined;
  let code;
  try {
    fn();
  } finally {
    code = process.exitCode;
    process.stdout.write = real;
    process.exitCode = code0;
  }
  return { out: buf, code };
}

// 匣子清单是"最近动过"序，不是创建序；测试要拿差集认新那条，别按位取
function only(list) {
  t.eq(list.length, 1, '这一步应当只新增一条卷宗');
  return list[0];
}
function since(before) {
  return store.listIds().filter((i) => before.indexOf(i) < 0);
}

const cancelRun = capture(() => main({
  argv: ['--live', '--note=这里错了', '--save', '--root=' + box2, '--nocap', '--noprov'],
  runOverlay: () => cancel,
  runProbe: () => {
    throw new Error('不该被调');
  },
}));
t.eq(cancelRun.code, 3, '没圈成＝退出码 3，不是一条批注');
t.ok(/什么都没存/.test(cancelRun.out), '要说清什么都没存：' + cancelRun.out.trim().split('\n')[0]);
t.eq(store.listIds().length, 0, '取消不会在匣子里留下任何东西');

const ids0 = store.listIds();
const fullRun = capture(() => main({
  argv: ['--live', '--note=这块间距不对', '--intent=fix', '--save', '--root=' + box2, '--nocap', '--noprov'],
  runOverlay: () => ok1b(),
  runProbe: () => probeOf({ x: 130, y: 100, w: 60, h: 40 }),
}));
function ok1b() {
  return Object.assign({}, ok1, { rect: { x: 100, y: 100, w: 120, h: 80 } });
}
t.eq(fullRun.code, undefined, '圈成并存档不该带退出码：' + fullRun.code);
const savedFull = store.read(only(since(ids0)));
t.eq(savedFull.target.kind, 'region', '卷宗记的是区域圈选');
t.eq(savedFull.target.region.rect.h, 80, '落盘的矩形＝圈的那块');
t.eq(savedFull.target.element.automationId, 'submit', '整块包住时控件身份进卷宗');
t.eq(savedFull.anchors.strength, 'exact', '有 AutomationId+框架就该是 exact，不因圈选而降级');
t.ok(!savedFull.capture.degraded.some((d) => d.item === 'anchors.identity'), '锁到控件了就不该报"没锁定身份"');

const ids1 = store.listIds();
const partRun = capture(() => main({
  argv: ['--live', '--note=这一块', '--save', '--root=' + box2, '--nocap', '--noprov'],
  runOverlay: () => ok1b(),
  runProbe: () => probeOf({ x: 90, y: 100, w: 400, h: 300 }),
}));
t.eq(partRun.code, undefined, '只圈到一部分也是合法交付');
const savedPart = store.read(only(since(ids1)));
t.eq(savedPart.target.element, undefined, '没整个包住就不存控件身份');
t.ok(savedPart.capture.degraded.some((d) => d.item === 'anchors.identity'), '缺失台账要写明只能靠矩形找回');
t.ok(/圈选|区域/.test(require('../core/render.cjs').toMarkdown(savedPart)), '正文里要看得见这是圈的一块区域');

const ids2 = store.listIds();
const deadRun = capture(() => main({
  argv: ['--live', '--note=这块', '--save', '--root=' + box2, '--nocap', '--noprov'],
  runOverlay: () => ok1b(),
  runProbe: () => {
    throw new Error('E_PROBE_FAILED: 自绘 UI');
  },
}));
t.eq(deadRun.code, undefined, '圈了区域但中心读不到控件＝仍然存档，不报错退出');
const savedDead = store.read(only(since(ids2)));
t.eq(savedDead.target.kind, 'region', '区域仍是主角');
t.ok(savedDead.capture.degraded.some((d) => d.item === 'anchors.identity' && /自绘/.test(d.reason)), '探针失败原因要留在台账里：' + JSON.stringify(savedDead.capture.degraded));

const idsB = store.listIds();
const blindRun = capture(() => main({
  argv: ['--live', '--note=这里错了', '--save', '--root=' + box2, '--nocap', '--noprov'],
  runOverlay: () => ok1b(),
  runProbe: () => probeOf(null),
}));
t.eq(blindRun.code, undefined, '控件没矩形也不该崩');
t.ok(store.read(only(since(idsB))).capture.degraded.some((d) => d.item === 'anchors.identity'), '没矩形＝没圈到控件');

const ids3 = store.listIds();
const pointRun = capture(() => main({
  argv: ['--live', '--note=这个按钮', '--save', '--root=' + box2, '--nocap', '--noprov'],
  runOverlay: () => ok2,
  runProbe: () => probeOf({ x: 880, y: 388, w: 40, h: 24 }),
}));
t.eq(pointRun.code, undefined, '点选流程照旧走得通');
const savedPoint = store.read(only(since(ids3)));
t.eq(savedPoint.target.kind, 'uia', '点一个控件＝原来的 uia 目标，不因为走了圈选层而变成 region');

rmrf(root);
t.done();
process.stdout.write('圈选契约: 通过\n');
