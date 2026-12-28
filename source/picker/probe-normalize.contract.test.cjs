'use strict';
// 探针归一化契约：PS 5.1 回来的东西坑很多，这里钉住"变形前先被兜住"。
// 不打真探针进程（那需要活体桌面），本测只覆盖解析与归一化；活体腿在 picker/pick.cjs 手工跑并记进验收读数。
const path = require('path');
const { createSuite } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { toTarget, normalizeProbe, loadProbeSchema, coveredBy, occlusionDegraded, runProbe } = require('./pick.cjs');
const { parseArgs } = require('../core/args.cjs');
const { validate } = require('../core/validate.cjs');
const { buildAnnotation } = require('../core/annotation.cjs');

const t = createSuite('picker/probe-normalize');const good = {
  probe: 'deskmark.probe/2',
  point: { x: 1200, y: 640 },
  monitor: '\\\\.DISPLAY1',
  scale: 1.5,
  controlType: 'ControlType.Button',
  localizedControlType: 'button',
  automationId: 'submit',
  name: '提交订单',
  className: 'Chrome_WidgetWin_1',
  framework: 'Chrome',
  value: '',
  clickable: true,
  rect: { x: 1200, y: 640, w: 96, h: 32 },
  runtimeId: '7.4f.1a',
  nativeWindowHandle: '131422',
  windowTitle: '订单中心 — Google Chrome',
  processId: 4242,
  processName: 'chrome',
  isEnabled: true,
  isOffscreen: false,
  hasKeyboardFocus: false,
  ancestors: [{ controlType: 'ControlType.Window', automationId: '', name: '订单中心', className: 'Chrome_WidgetWin_1' }],
};

t.ok(validate(loadProbeSchema(), good).ok, '标准探针要过 probe schema：' + JSON.stringify(validate(loadProbeSchema(), good).errors));

// PS 5.1 ConvertTo-Json 把空数组写成 {} 或 null —— 不兜住就会变成"这个元素没有祖先链"
t.ok(Array.isArray(normalizeProbe(Object.assign({}, good, { ancestors: {} })).ancestors), 'ancestors={} 要归一成数组');
t.ok(Array.isArray(normalizeProbe(Object.assign({}, good, { ancestors: null })).ancestors), 'ancestors=null 要归一成数组');
t.eq(normalizeProbe(Object.assign({}, good, { ancestors: {} })).ancestors.length, 0, '归一后是空数组不是空对象');

const target = toTarget(good);
t.eq(target.kind, 'uia', '探针默认产 uia 目标');
t.eq(target.element.controlType, 'Button', 'ControlType. 前缀要剥掉（Agent 不需要我们的枚举名）');
t.eq(target.app.elementAccess, true, '有身份 → elementAccess=true');
t.eq(target.app.process, 'chrome', '进程名带过来');
t.eq(target.region.rect.w, 96, '区域坐标带过来');
t.eq(target.region.scale, 1.5, 'DPI 倍率带过来（1.5 是这台机器的实测档）');
t.eq(target.element.ancestors[0].controlType, 'Window', '祖先链同样剥前缀');
t.ok(!('value' in target.element), '空 value 不落字段（不给下游制造"有文本"的错觉）');
t.ok(!('isOffscreen' in target.element), '探针私有字段不进契约（schema 未声明，进来了会被校验打回）');

// 自绘/受保护窗口：三样身份全空 → 必须老实标 elementAccess=false
const blindProbe = Object.assign({}, good, { automationId: '', name: '', className: '', framework: '' });
const blindTarget = toTarget(blindProbe);
t.eq(blindTarget.app.elementAccess, false, '身份全空 → elementAccess=false');
const blindAnn = buildAnnotation({ note: '这块画布上的按钮', intent: 'fix', source: 'picker', target: blindTarget });
t.eq(blindAnn.anchors.strength, 'pixel-only', '不吐元素的应用只能给像素，不许假称可定位');

// 超长/含控制符的名字要截断清洗，不能把垃圾带进契约
const dirty = Object.assign({}, good, { name: '保\u0000存 '.repeat(60), windowTitle: 'x'.repeat(900) });
const dirtyTarget = toTarget(dirty);
t.ok(dirtyTarget.element.name.indexOf('\u0000') < 0, 'NUL 之类控制符要清掉');
t.ok(dirtyTarget.element.name.length <= 300, 'name 截到 300');
t.ok(dirtyTarget.app.windowTitle.length <= 300, '窗口标题截到 300');
t.ok(buildAnnotation({ note: '脏数据也要能成一条', intent: 'repro', source: 'picker', target: dirtyTarget }), '清洗后的探针能构造合法标注');

// ── 探针 v2：同级序号进锚点，遮挡字段只留在现场读数里 ─────────────────────────
const v2 = Object.assign({}, good, {
  siblingIndex: 6,
  siblingCount: 9,
  ancestors: [{ controlType: 'ControlType.ListItem', automationId: '', name: '', className: 'row', siblingIndex: 3, nativeWindowHandle: '999' }],
  topHwnd: '3345948',
  rootHwnd: '3345948',
  topProcessId: 4242,
  topProcessName: 'chrome',
  topWindowClass: 'Chrome_WidgetWin_1',
  covered: false,
});
t.ok(validate(loadProbeSchema(), v2).ok, 'v2 探针要过 probe schema：' + JSON.stringify(validate(loadProbeSchema(), v2).errors));
const v2Target = toTarget(v2);
t.eq(v2Target.element.siblingIndex, 6, '同级序号进契约：一排同样子元素靠它区分第几个');
t.eq(v2Target.element.siblingCount, 9, '同级总数一并带着，Agent 能判断是不是数错了');
t.eq(v2Target.element.ancestors[0].siblingIndex, 3, '祖先那一层的序号也要带上');
t.ok(!('nativeWindowHandle' in v2Target.element.ancestors[0]), '祖先的窗口句柄属现场读数，不进契约');
t.ok(!('topHwnd' in v2Target.element) && !('covered' in v2Target.element), '遮挡是这一次取点的状态，不能被存成元素的固有身份');
// 超出走查上限时探针回 -1，含义是"不知道"，绝不能落成"第 -1 个"或"第 0 个"
const capped = toTarget(Object.assign({}, good, { siblingIndex: -1, siblingCount: -1 }));
t.ok(!('siblingIndex' in capped.element), '序号 -1＝未知，字段整个缺席');
t.ok(!('siblingCount' in capped.element), '总数 -1＝未知，字段整个缺席');
const noSib = toTarget(good);
t.ok(!('siblingIndex' in noSib.element), '老探针没这个字段也不能凭空补 0');

// 顶层窗口句柄进卷宗（app.rootHwnd），遮挡状态不进（下一轮核对才有意义）
t.eq(v2Target.app.rootHwnd, '3345948', '元素所属顶层窗口要存进卷宗，现场核对拿它分清"被压着"还是"关了"');
t.eq(toTarget(good).app.rootHwnd, undefined, '老探针没这个字段就别凭空写个 0 进去');

// 探针调用参数（runner 注入口，不起真 PowerShell）
function probeArgs(o) {
  let seen = [];
  runProbe(Object.assign({}, o, {
    runner: (ps, args) => { seen = args; return { status: 0, stdout: JSON.stringify(good), stderr: '' }; },
  }));
  return seen;
}
t.ok(probeArgs({ x: 1200, y: 640 }).join(' ').indexOf('-X 1200 -Y 640') > 0, '坐标要传下去');
t.ok(probeArgs({ x: 1, y: 2, expectRoot: '555' }).indexOf('555') > 0, '卷宗句柄要作为 -ExpectRoot 传下去');
t.ok(probeArgs({ x: 1, y: 2 }).indexOf('-ExpectRoot') < 0, '没句柄就不传这个参数，让探针走"只报打架"那一档');
t.ok(probeArgs({ x: 1, y: 2, expectRoot: 0 }).indexOf('-ExpectRoot') < 0, '句柄是 0 也不算"传了"');

// 遮挡口径（locate 的 occluded 与取点时的 degraded 都用这一句）
t.eq(coveredBy(good), '', 'covered 缺席＝判不了，不能顺手说没被挡');
t.eq(coveredBy(Object.assign({}, v2, { covered: false })), '', 'covered=false → 不报遮挡');
const occOther = coveredBy(Object.assign({}, v2, { covered: true, topProcessId: 777, topProcessName: 'wemeet', topWindowClass: 'TXCompatWnd' }));
t.ok(/wemeet/.test(occOther) && /TXCompatWnd/.test(occOther), '要说清是被谁压着：' + occOther);
t.ok(occOther.indexOf('同一程序') < 0, '别的应用压着时不要提"同一程序"');
const occSelf = coveredBy(Object.assign({}, v2, { covered: true }));
t.ok(/同一程序的另一个窗口/.test(occSelf), '同程序另一个窗口压上来也要说明白，否则人以为是自己：' + occSelf);
const occNoName = coveredBy(Object.assign({}, v2, { covered: true, topProcessName: '', topProcessId: 999 }));
t.ok(/pid 999/.test(occNoName), '进程名拿不到时至少给 pid，不能只印一个括号：' + occNoName);
t.ok(/同一程序/.test(coveredBy(Object.assign({}, v2, { covered: true, topProcessName: 'notepad', topProcessId: 7 }), { process: 'notepad.exe' })),
  '卷宗写 notepad.exe、探针回 notepad，也要认出是同一个程序');
t.ok(coveredBy(Object.assign({}, v2, { covered: true, topProcessName: 'notepad', topProcessId: 7 }), { process: 'chrome.exe' }).indexOf('同一程序') < 0,
  '不同程序压上来不许扣"同一程序"的帽子');

// 遮挡同时是一条装袋台账（F-003：把"被压着"存成"我截到了目标"是假证据）
const occDeg = occlusionDegraded(Object.assign({}, v2, { covered: true, topProcessName: 'wemeet' }));
t.eq(occDeg.length, 1, '被压着要落一条台账');
t.eq(occDeg[0].item, 'capture.occluded', '条目名固定，出口按类说话');
t.ok(/wemeet/.test(occDeg[0].reason), '理由里要点名是谁压着');
t.eq(occlusionDegraded(good).length, 0, '判不了就不写，不许用"没被挡"冒充结论');

// 命令行参数解析
const a = parseArgs(['--point=1200,640', '--save', '--note=这里错了']);
t.eq(a.kv.point, '1200,640', '--kv 解析');
t.eq(a.flags.save, true, '--flag 解析');
t.eq(a.kv.note, '这里错了', '含中文的参数值');
t.eq(Object.keys(parseArgs(['nope', '--x'])).length, 2, '只吃 -- 前缀');

t.done();
