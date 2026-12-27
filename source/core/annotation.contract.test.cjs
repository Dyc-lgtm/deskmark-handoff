'use strict';
// 标注构造与指纹契约（v2）：钉两件事——① 指纹不吃易变项；② 装袋缺失必须被机器记下来。
// 口径来自 ADR-0004，改这里等于改契约，必须同笔改 schema 与文档。
const path = require('path');
const { createSuite } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { buildAnnotation, validateAnnotation, buildAnchors, anchorClass, SCHEMA_ID } = require('./annotation.cjs');
const { normName, newId, INTENTS } = require('./norm.cjs');

const t = createSuite('core/annotation');

function baseTarget(over) {
  return Object.assign(
    {
      kind: 'uia',
      app: { process: 'notepad.exe', pid: 4242, windowTitle: '无标题 - 记事本', framework: 'Win32', elementAccess: true },
      element: {
        controlType: 'Button',
        automationId: 'saveBtn',
        name: '保存',
        className: 'Button',
        rect: { x: 100, y: 200, w: 80, h: 24 },
        ancestors: [{ controlType: 'Window', automationId: 'mainWindow', name: '无标题', className: 'Notepad', siblingIndex: 0 }],
      },
      region: { rect: { x: 100, y: 200, w: 80, h: 24 }, scale: 1.5, monitor: '\\\\.DISPLAY1' },
    },
    over || {}
  );
}

function build(target, over) {
  return buildAnnotation(Object.assign({ note: '这个按钮点了没反应', intent: 'fix', source: 'picker', target }, over || {}), {
    now: () => new Date('2026-12-27T08:00:00.000Z'),
  });
}

t.eq(SCHEMA_ID, 'deskmark.annotation/2', '内核认的契约必须是 v2');

const ann = build(baseTarget());
t.ok(validateAnnotation(ann).ok, '构造结果必须过 schema：' + JSON.stringify(validateAnnotation(ann).errors));
t.ok(/^dm-20261227-[0-9a-f]{6}$/.test(ann.id), 'id 带 UTC 日期前缀，目录按时间自然排序');
t.eq(ann.anchors.strength, 'exact', 'AutomationId + Framework 齐 → exact');
t.eq(ann.anchors.fingerprintVersion, 2, '新写的批注必须打 v2 指纹口径');
t.ok(/^sha1:[0-9a-f]{40}$/.test(ann.anchors.fingerprint), '指纹格式钉死');
t.ok(ann.capture && Array.isArray(ann.capture.degraded), '每条批注必须自带装袋台账');

// 换坐标 / 换 pid / 换窗口标题 / 换 runtimeId → 指纹必须不变（进指纹＝把批注绑在一次启动上）
const moved = build(baseTarget({
  app: Object.assign({}, baseTarget().app, { pid: 9999, windowTitle: '无标题 - 记事本 (已改)' }),
  element: Object.assign({}, baseTarget().element, { rect: { x: 900, y: 40, w: 80, h: 24 }, runtimeId: '7.88.99' }),
  region: { rect: { x: 900, y: 40, w: 80, h: 24 }, scale: 2, monitor: '\\\\.DISPLAY2' },
}));
t.eq(moved.anchors.fingerprint, ann.anchors.fingerprint, '位置与进程类易变项变了，指纹必须仍然相同');

// 可见文字改一个字 → 指纹不变，但 textHint 要把当时看到的字留住（ADR-0004 代价 2）
const renamed = build(baseTarget({ element: Object.assign({}, baseTarget().element, { name: '保存成功 ✔ (3)' }) }));
t.eq(renamed.anchors.fingerprint, ann.anchors.fingerprint, '文案变了不能把同一个元素算成另一个');
t.ok(renamed.anchors.parts.textHint.indexOf('保存成功') >= 0, 'textHint 要记下当时看到的字');
t.ok(!('name' in renamed.anchors.parts), 'anchors.parts 里不再存 name');
t.eq(normName('  Ab C '), 'abc', 'normName 去空白转小写');

// 一排长得一样的按钮：靠同级序号分开，否则第 3 个和第 7 个是同一条批注
const twin = (idx) => build(baseTarget({
  app: { process: 'a.exe', framework: 'Win32' },
  element: { controlType: 'Button', automationId: '', name: '项', className: '', siblingIndex: idx, rect: { x: 1, y: 1, w: 10, h: 10 } },
  ancestors: [],
}));
t.ok(twin(2).anchors.fingerprint !== twin(6).anchors.fingerprint, '同级序号必须进指纹');
t.eq(twin(2).anchors.strength, 'strong', '有结构位置+序号就够 strong，不许冒充 exact');

// 构建期类名（Tailwind 一把 600 字）绝不能进锚点：下次编译就不是它了
const tw = baseTarget({ element: Object.assign({}, baseTarget().element, { automationId: '', className: 'flex items-center justify-between px-3 py-1.5 text-[#0a0b0c] rounded-md hover:bg-slate-100 transition-colors' }) });
const bare = baseTarget({ element: Object.assign({}, baseTarget().element, { automationId: '', className: '' }) });
t.eq(build(tw).anchors.fingerprint, build(bare).anchors.fingerprint, 'Tailwind 串不得参与指纹');
t.eq(anchorClass('Button'), 'Button', '人写的短类名保留');
t.eq(anchorClass('css-1x2y3z'), '', '哈希尾巴类名丢弃');
t.eq(anchorClass('styles_save_button_a3f9c2'), '', 'css-modules 哈希后缀丢弃');

// 不吐元素的应用 → 必须压到 pixel-only，不许冒充可定位
const blind = build(baseTarget({ app: { process: 'game.exe', pid: 7, elementAccess: false } }));
t.eq(blind.anchors.strength, 'pixel-only', 'elementAccess=false 一律 pixel-only');
t.ok(blind.anchors.reason.length > 0, '弱档必须写清为什么弱（出口要给人看）');
const blindAgain = build(baseTarget({
  app: { process: 'game.exe', pid: 7, elementAccess: false },
  region: { rect: { x: 999, y: 999, w: 10, h: 10 }, monitor: '\\\\.DISPLAY2' },
}));
t.ok(blindAgain.anchors.fingerprint !== blind.anchors.fingerprint, 'pixel-only 的指纹按区域算，区域不同就不是同一处');

// 各 kind 的强度档位
t.eq(build(Object.assign({ kind: 'page', page: { route: '/native-ai/', selector: '#save', label: '保存' } })).anchors.strength, 'exact', '页面有选择器 → exact');
t.eq(build(Object.assign({ kind: 'page', page: { route: '/native-ai/', label: '保存' } })).anchors.strength, 'strong', '页面只有文案 → strong');
t.eq(build({ kind: 'file', file: { path: '<repo>\\core\\store.cjs', kind: 'file' } }).anchors.strength, 'exact', '文件路径即身份');
t.eq(build({ kind: 'region', region: { rect: { x: 1, y: 2, w: 3, h: 4 } }, app: { process: 'a.exe' } }).anchors.strength, 'pixel-only', '纯圈选 → 只有像素');
// 圈选整块圈住控件时，探针读到的身份不能被 kind 抹掉（12-27 活体腿：WinForms 面板圈中却被判 pixel-only）
const regionEl = {
  kind: 'region',
  app: { process: 'a.exe', framework: 'WinForms' },
  region: { rect: { x: 276, y: 288, w: 145, h: 105 }, scale: 1.25 },
  element: { controlType: 'Pane', className: 'WindowsForms10.Window.8.app.0.3f3f436_r13_ad1', siblingIndex: 0, siblingCount: 2 },
};
t.eq(build(regionEl).anchors.strength, 'strong', '圈选但锁到控件（无 AutomationId）→ 靠结构序号，不压成像素');
t.eq(build(Object.assign({}, regionEl, { element: { controlType: 'Pane', automationId: 'SearchBox' }, app: { process: 'a.exe', framework: 'WinForms' } })).anchors.strength, 'exact', '圈选且控件自带 AutomationId → exact');
t.eq(build(Object.assign({}, regionEl, { element: { controlType: 'Pane', className: 'css-1x2y3z' } })).anchors.strength, 'weak', '圈选只抓到类名且无序号 → weak，不冒充 strong');
t.eq(build(regionEl).anchors.fingerprint, build(Object.assign({}, regionEl, { region: { rect: { x: 277, y: 290, w: 143, h: 104 }, scale: 1.25 } })).anchors.fingerprint, '同一控件圈歪几个像素仍是同一处（非像素档指纹不吃坐标）');
t.eq(build({ kind: 'window', app: { process: 'a.exe' } }).anchors.strength, 'weak', '窗口级 → weak');

// 文件类批注自动补门牌：路径是现成的，别让 Agent 自己去猜它存不存在
const fileAnn = build({ kind: 'file', file: { path: '<repo>\\core\\store.cjs', kind: 'file', line: 88 } });
t.eq(fileAnn.provenance.docs[0].via, 'file-target', '文件批注自动带上门牌 docs');
t.eq(fileAnn.provenance.docs[0].line, 88, '行号跟过去');

// 装袋台账由机器算，不靠人记得写
t.ok(ann.capture.degraded.some((d) => d.item === 'image.target'), '没截图必须被点名（v2 生死线的脸）');
const full = build(baseTarget(), {
  evidence: { images: [{ file: 'target.png', kind: 'target', w: 80, h: 24 }, { file: 'window.png', kind: 'window', w: 1920, h: 1080 }] },
  provenance: { docs: [{ path: '<repo>\\core\\annotation.cjs', via: 'cmdline', exists: true }] },
  code: { selector: 'body > button#save', selectorConfidence: 'exact', file: '<repo>\\core\\annotation.cjs', line: 90, via: 'cdp' },
});
t.eq(full.capture.complete, true, '五类材料齐 → complete=true');
t.eq(full.capture.degraded.length, 0, '齐了就不该留缺失项');
const black = build(baseTarget(), { evidence: { images: [{ file: 'target.png', kind: 'target', allBlack: true, reason: 'DRM 保护窗口拍出来全黑' }] } });
t.ok(black.capture.degraded.some((d) => d.item === 'image.target'), '全黑截图等于没抓到，必须进缺失清单');

// 屏幕文字带密钥串时脱敏，带指令式文字时包成引用
const leaky = build(baseTarget(), { evidence: { text: '登录失败 token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5NXgL4Mqbaq0RIR7Q1vBGME' } });
t.ok(leaky.evidence.text.indexOf('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9') < 0, '屏幕文字里的 JWT 不许原样入库');
t.ok(leaky.evidence.text.indexOf('[已隐去:JWT]') >= 0, '脱敏要留下可见的痕迹，别静默吞字');
const html = build(baseTarget(), { code: { html: '<div class="x" onclick="steal()" href="https://e" style="color:red"><script>alert(1)</script>提交</div>' } });
t.ok(html.code.html.indexOf('onclick') < 0 && html.code.html.indexOf('href=') < 0 && html.code.html.indexOf('alert') < 0, 'HTML 片段要剥掉事件/外链/脚本');
t.ok(html.code.html.indexOf('提交') >= 0, '剥完还得留下看得懂的结构');

// 非法输入必须按错误码挡回来，不是悄悄改掉
t.throws(() => build(baseTarget(), { note: '' }), 'E_NOTE_REQUIRED', '空批注要挡');
t.throws(() => build(baseTarget(), { note: 'x'.repeat(4001) }), 'E_NOTE_TOO_LONG', '超长批注要挡（上限 4000 对齐 1042）');
t.throws(() => build(baseTarget(), { intent: 'destroy' }), 'E_INTENT', '未知意图要挡');
t.throws(() => build(baseTarget(), { source: 'carrier-pigeon' }), 'E_SOURCE', '未知来源要挡');
t.throws(() => build({ kind: 'whatever' }), 'E_TARGET_KIND', '未知 target.kind 要挡');
const withDeg = buildAnnotation({ note: 'n', intent: 'fix', source: 'picker', target: baseTarget(), capture: { at: '2026-12-27T08:00:00Z', tookMs: 812, degraded: [{ item: 'image.window', reason: '显示器被拔了' }, { item: 'image.window', reason: '重复项不该出现两次', dup: 1 }] } }, { now: () => new Date('2026-12-27T08:00:00Z') });
t.ok(withDeg.capture.degraded.some((d) => d.item === 'image.window' && d.reason.indexOf('显示器') >= 0), '调用方补的失败原因要留住');
t.eq(withDeg.capture.degraded.filter((d) => d.item === 'image.window').length, 1, '同一项只记一次，别把清单刷成噪音');
t.ok(!withDeg.capture.degraded.some((d) => 'dup' in d), 'degraded 条目只留 item/reason，多余字段在内核就被丢掉');
t.eq(withDeg.capture.tookMs, 812, '装袋耗时要留档（生死线测试要看这个数）');

// v2 废除 dead：桌面变化不许把档案标死
const deadish = build(baseTarget(), { status: 'dead' });
t.eq(deadish.status, 'draft', '写 dead 会被退回 draft（schema 枚举里已经没有这个值）');

// 资产名不许路径穿越（否则一条批注能把文件写到匣子外面）
const traversal = build(baseTarget(), { assets: { image: '../../evil.png', probe: 'source.json', bogusKey: 'x.md' } });
t.ok(!traversal.assets.image, '带 ../ 的资产名应被丢掉');
t.ok(!traversal.assets.bogusKey, '未登记的资产键名应被丢掉');
t.eq(traversal.assets.probe, 'source.json', '正常资产名保留');

// 超长字段截断而不是报错（探针回来的文本长度不可控）
const long = build(baseTarget({ element: Object.assign({}, baseTarget().element, { value: 'y'.repeat(9000) }) }));
t.ok(long.target.element.value.length <= 2000, 'element.value 截到 2000');
t.ok(INTENTS.length === 5, '意图档位固定 5 档');

const ids = [newId('2026-12-27T08:00:00Z'), newId('2026-12-27T08:00:00Z')];
t.ok(ids[0] !== ids[1], '同一秒两次取号不重复');
t.ok(buildAnchors(baseTarget()).fingerprint.length === 45, 'sha1: + 40 hex');

// 2026-12-27 活体抓到的坑：WinForms 把窗口句柄的十进制数当 AutomationId 吐回来（3344492 === nativeWindowHandle），
// 句柄每次启动都换。当成"应用自己命名的身份"＝给每条批注发一张这次开机专用的假精确票。
const hwndish = baseTarget({
  app: { process: 'powershell', pid: 22960, framework: 'WinForm', elementAccess: true },
  element: {
    controlType: 'Pane',
    automationId: '3344492',
    nativeWindowHandle: '3344492',
    name: '提交',
    className: 'WindowsForms10.Window.8.app.0.3f3f436_r13_ad1',
    rect: { x: 380, y: 300, w: 120, h: 80 },
    ancestors: [{ controlType: 'Window', automationId: '', name: 'DeskMark sandbox', className: 'WindowsForms10.Window.8.app.0.3f3f436_r13_ad1' }],
  },
});
const hw = build(hwndish);
t.ne(hw.anchors.strength, 'exact', '句柄当身份时不许报 exact');
t.ok(!hw.anchors.parts.automationId, '合成的 AutomationId 不进指纹');
t.ok(!hw.anchors.parts.className, '带 per-run 十六进制尾巴的 WinForms 类名不进指纹');
t.eq(anchorClass('WindowsForms10.Window.8.app.0.3f3f436_r13_ad1'), '', '同类名在 anchorClass 层就该被挡');
t.ok(hw.anchors.parts.textHint, '可见文字仍留作 textHint（认脸用，不当身份）');
const hw2 = build(baseTarget({
  app: { process: 'powershell', pid: 22960, framework: 'WinForm', elementAccess: true },
  element: Object.assign({}, hwndish.element, { automationId: '1234567', nativeWindowHandle: '3344492' }),
}));
t.ok(!hw2.anchors.parts.automationId, '纯数字 AutomationId 一律不当身份，哪怕与句柄不相等');
const hwReal = build(baseTarget({
  app: { process: 'powershell', pid: 22960, framework: 'WinForm', elementAccess: true },
  element: Object.assign({}, hwndish.element, { automationId: 'submitBtn', nativeWindowHandle: '3344492' }),
}));
t.eq(hwReal.anchors.strength, 'exact', '应用真起名字的控件仍算 exact，别把这条规则误伤到正常情况');
// 反面对拍：句柄既然不进指纹，两次启动（换了句柄）指纹就该相同——找回靠 structurePath/同级序号，
// 精度不够是 ADR-0004 代价 2 里认下来的账，但绝不该由句柄伪装成 exact。
const relaunch = build(baseTarget({
  app: { process: 'powershell', pid: 999, framework: 'WinForm', elementAccess: true },
  element: Object.assign({}, hwndish.element, { automationId: '7777777', nativeWindowHandle: '7777777' }),
}));
t.eq(relaunch.anchors.fingerprint, hw.anchors.fingerprint, '句柄不进指纹：换了句柄仍是同一个身份串（假精确比粗精度好治）');
t.ne(relaunch.anchors.strength, 'exact', '换一次启动也不许突然报 exact');
const twinHwnd = build(baseTarget({
  app: { process: 'powershell', pid: 22960, framework: 'WinForm', elementAccess: true },
  element: Object.assign({}, hwndish.element, { automationId: '3344492', nativeWindowHandle: '3344492', siblingIndex: 1 }),
}));
t.ne(twinHwnd.anchors.fingerprint, hw.anchors.fingerprint, '同级序号进了指纹，一排同样控件才不会混');

t.done();
