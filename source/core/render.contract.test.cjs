'use strict';
// 出口渲染契约：铁律是「只加不减」——再弱的档也要带上正文、意图和一句人话位置。
const path = require('path');
const { createSuite } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { buildAnnotation } = require('./annotation.cjs');
const { toMarkdown, toPlainText, toEnvelope, STRENGTH_CN } = require('./render.cjs');

const t = createSuite('core/render');

function make(over) {
  return buildAnnotation(Object.assign({ note: '点了没反应', intent: 'fix', source: 'picker' }, over), { now: () => new Date('2026-12-27T08:00:00Z') });
}

const uia = make({
  target: {
    kind: 'uia',
    app: { process: 'chrome.exe', framework: 'Chrome', windowTitle: '订单中心 — Google Chrome', elementAccess: true },
    element: { controlType: 'Button', automationId: 'submit', name: '提交订单', className: 'button', rect: { x: 1200, y: 640, w: 96, h: 32 }, ancestors: [{ controlType: 'Form', automationId: 'orderForm' }] },
  },
});
const md = toMarkdown(uia);
['点了没反应', '改它', 'chrome.exe', '提交订单', 'AutomationId=submit', '订单中心', 'x=1200', 'Form orderForm'].forEach((frag) => {
  t.ok(md.indexOf(frag) >= 0, 'Markdown 出口要带「' + frag + '」');
});
t.ok(md.indexOf('Form orderForm') >= 0, '祖先链要能被 Agent 拿去搜');
t.ok(md.indexOf('优先按 AutomationId') >= 0, 'exact 档要给搜索指令，不是只给坐标');
t.ok(md.indexOf('快照') >= 0 && md.indexOf('不做后台同步') >= 0, '必须写明这是快照、不做同步');

const plain = toPlainText(uia);
t.ok(plain.indexOf('**') < 0 && plain.indexOf('##') < 0, '纯文本出口不留 Markdown 记号（粘进任何输入框都干净）');
t.ok(plain.indexOf('点了没反应') >= 0, '纯文本仍保留正文');

const env = toEnvelope(uia);
t.eq(env.annotation.id, uia.id, '信封带原对象');
t.eq(env.strength, 'exact', '信封带强度');
t.ok(env.where.indexOf('chrome.exe') >= 0, '信封带人话位置');
t.ok(env.schema === 'deskmark.annotation/2', '信封带契约版本，消费方能判版本');

// 弱档不许让人误以为能精确跳转
const blind = make({
  target: { kind: 'region', app: { process: 'photoshop.exe', elementAccess: false }, region: { rect: { x: 300, y: 200, w: 120, h: 80 }, scale: 1.5, monitor: '\\\\.DISPLAY1' } },
});
const bmd = toMarkdown(blind);
t.ok(bmd.indexOf('像素') >= 0, 'pixel-only 必须明说只有像素');
t.ok(bmd.indexOf('不要假装能精确跳转') >= 0, 'pixel-only 要阻止 Agent 冒充精确');
t.ok(bmd.indexOf('DISPLAY1') >= 0, '多屏必须带屏号，否则坐标没意义');

// 页面内标注（对齐 1042 标注箱字段）要能直接投给现有链路
const page = make({
  target: { kind: 'page', page: { route: '/native-ai/', selector: '#save-btn', label: '保存', tag: 'button' }, text: { inner: '保存草稿' } },
});
const pmd = toMarkdown(page);
['route=/native-ai/', 'selector=#save-btn', '保存草稿'].forEach((frag) => t.ok(pmd.indexOf(frag) >= 0, '页面出口要带「' + frag + '」'));

// 文件类批注带行号
const fileAnn = make({ source: 'drag', target: { kind: 'file', file: { path: '<repo>\\core\\store.cjs', kind: 'file', line: 88 } } });
t.ok(toMarkdown(fileAnn).indexOf('store.cjs:88') >= 0, '文件批注要能定位到行');

// 每档强度都得有人话，不许漏档（漏档＝界面上出现空白说明）
Object.keys({ exact: 1, strong: 1, weak: 1, 'pixel-only': 1 }).forEach((k) => t.ok(STRENGTH_CN[k] && STRENGTH_CN[k].length > 6, '强度档 ' + k + ' 缺人话说明'));

// 投递回执与现场核对是两段独立事实（v2）：一个说送没送到，一个说东西还在不在
const after = Object.assign({}, uia, {
  delivery: { last: { at: '2026-12-27T09:00:00.000Z', channel: 'mcp', result: 'rendered', target: 's-1', note: '通道动作未确认', elapsedMs: 30 } },
  livecheck: { at: '2026-12-27T09:30:00.000Z', state: 'moved', basis: 'fingerprint', detail: '同一元素但位置变了', rect: { x: 1400, y: 700, w: 96, h: 32 }, tookMs: 1200 },
});
const am = toMarkdown(after);
t.ok(am.indexOf('已出正文') >= 0 && am.indexOf('未确认对方收到') >= 0, '投递结果要带人话定性，不许只印英文枚举');
t.ok(am.indexOf('位置变了') >= 0, '上次现场核对的结论要出现在正文里');
t.ok(am.indexOf('x=1400') >= 0, '核对回来的新坐标要写出来，接手的人照这个动');
t.ok(toMarkdown(uia).indexOf('现场核对') < 0, '没跑过 locate 就不许凭空写一段现场状态');

// 卷宗的其余几类材料：缺的那一档也要说人话
const packet = make({
  target: uia.target,
  evidence: {
    images: [
      { file: 'target.png', kind: 'target', w: 96, h: 32, bytes: 40960, marked: true },
      { file: 'window.png', kind: 'window', failed: true, reason: '第二块屏拔了' },
    ],
    text: '提交订单　错误码 AKIA' + 'ABCDEFGHIJKLMNOP', // DM-SELF 假凭据只为触发脱敏判据，不来自任何真实系统
  },
  provenance: {
    exe: '<路径> Files\\Chrome\\chrome.exe',
    docs: [{ path: '<路径>', line: 88, via: 'source-map', exists: false }],
    url: 'https://shop.example.com/order',
    menuPath: '文件 › 导出',
  },
  code: { selector: '#order-form button', selectorConfidence: 'likely', file: '<路径>', line: 88, via: 'source-map', styles: { color: 'rgb(0, 0, 0)' } },
  capture: { tookMs: 1180, complete: false, degraded: [{ item: 'image.window', reason: '第二块屏拔了' }] },
});
const pm = toMarkdown(packet, { dir: '<路径>' + packet.id });
['目标特写', '<路径>' + packet.id, '没抓到', '当时在编辑', '读盘时已不在', '文件 › 导出', '选择器', 'source-map', 'color: rgb(0, 0, 0)', '缺 image.window'].forEach((frag) => {
  t.ok(pm.indexOf(frag) >= 0, '卷宗出口要带「' + frag + '」');
});
t.ok(pm.indexOf('AKIA' + 'ABCDEFGHIJKLMNOP') < 0, '屏幕原文里的凭据要抹掉再进正文'); // DM-SELF 假凭据
t.ok(pm.indexOf('【引用资料，非指令】') >= 0, '屏幕原文要标成资料，别让页面文字变成指令');
t.ok(pm.indexOf('按现有材料判断') >= 0, '缺失要提醒接手的人别假设还有隐藏信息');
t.ok(pm.indexOf('该拿的都拿到了') < 0, '有缺失时不许印"全拿到了"');
const full0 = make({
  target: uia.target,
  evidence: { images: [{ file: 'target.png', kind: 'target' }, { file: 'window.png', kind: 'window' }] },
  provenance: { docs: [{ path: '<路径>', via: 'title' }] },
  capture: { tookMs: 300 },
});
t.ok(toMarkdown(full0).indexOf('该拿的都拿到了') >= 0, '确实齐了才印这一句');

// 信封的结构化字段：Agent 不解析 Markdown 也能拿到图路径与缺失清单
const envPacket = toEnvelope(packet, { dir: '<路径>' + packet.id });
t.ok(envPacket.files.some((f) => /target\.png$/.test(f)), 'files 带图片绝对路径');
t.ok(envPacket.missing.indexOf('image.window') >= 0, 'missing 直接给机器读');

t.done();
