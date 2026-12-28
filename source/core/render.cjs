'use strict';
// 出口渲染：同一条标注 → Markdown / 纯文本 / JSON 信封。所有适配器都用这里，不许各自拼字符串。
// 两条铁律：① 只加不减——再弱的出口也要带上 note、intent、strength 和一句人话位置；
// ② 缺什么必须写在明处——capture.degraded 与屏幕引用文字一律原样进正文（ADR-0004）。
const path = require('path');
const { clean } = require('./norm.cjs');
const { quoteBlock } = require('./packet.cjs');

const INTENT_CN = { fix: '改它', explain: '讲清楚', repro: '复现问题', reference: '只作参考', request: '要这个能力' };
const STRENGTH_CN = {
  exact: '元素有应用自己命名的 ID，改版后大概率还认得',
  strong: '靠结构位置/类名认得，界面大改可能失效',
  weak: '只有类名或窗口级信息，位置可能偏',
  'pixel-only': '这个应用不向外暴露元素，只有屏幕像素坐标',
};
const KIND_CN = { uia: '桌面控件', region: '圈选区域', window: '整个窗口', page: '页面元素', file: '文件' };
const RESULT_CN = { delivered: '已投递', rendered: '已出正文（未确认对方收到）', failed: '投递失败' };
const STATE_CN = { present: '还在原位', moved: '找回来了，位置变了', occluded: '找得到，但被别的窗口压着', gone: '当前找不到了', unknown: '没核对/无法确认' };
const IMAGE_CN = { target: '目标特写', context: '周围一圈（红框指出目标）', window: '整个窗口', screen: '整屏' };
const DOC_VIA_CN = {
  cmdline: '来自启动命令行', title: '来自窗口标题', 'uia-value': '来自控件文本',
  cdp: '来自页面运行时', 'file-target': '批注本身就是文件', manual: '人工填写',
};

function whereLine(target) {
  const app = (target && target.app) || {};
  const bits = [];
  if (app.process) bits.push(app.process);
  if (app.framework) bits.push(app.framework);
  if (app.windowTitle) bits.push('「' + app.windowTitle + '」');
  return bits.length ? bits.join(' · ') : '未识别的应用/窗口';
}

function elementLine(target) {
  const el = (target && target.element) || {};
  const bits = [];
  if (el.controlType) bits.push(el.controlType);
  if (el.name) bits.push('“' + el.name + '”');
  const meta = [];
  if (el.automationId) meta.push('AutomationId=' + el.automationId);
  if (el.className) meta.push('Class=' + el.className);
  if (el.siblingIndex != null) meta.push('同级第 ' + (el.siblingIndex + 1) + ' 个' + (el.siblingCount ? '/' + el.siblingCount : ''));
  if (meta.length) bits.push('(' + meta.join(', ') + ')');
  return bits.length ? bits.join(' ') : '（无元素身份）';
}

function ancestorLine(target) {
  const list = ((target || {}).element || {}).ancestors || [];
  if (!list.length) return '';
  return list
    .map((a) => [a.controlType, a.automationId || a.className || a.name].filter(Boolean).join(' ') + (a.siblingIndex != null ? '#' + a.siblingIndex : ''))
    .filter(Boolean)
    .join('  ←  ');
}

function rectLine(target) {
  const r = ((target || {}).element || {}).rect || ((target || {}).region || {}).rect || null;
  if (!r) return '';
  const reg = target.region || {};
  const scale = reg.scale ? ' @' + reg.scale + 'x' : '';
  const mon = reg.monitor ? ' ' + reg.monitor : '';
  return 'x=' + r.x + ' y=' + r.y + ' w=' + r.w + ' h=' + r.h + scale + mon;
}

function pageLine(target) {
  const p = (target || {}).page || {};
  const bits = [];
  if (p.route) bits.push('route=' + p.route);
  if (p.selector) bits.push('selector=' + p.selector);
  if (p.label) bits.push('label=“' + p.label + '”');
  return bits.join('  ');
}

function locateHint(ann) {
  const a = (ann && ann.anchors) || {};
  const p = a.parts || {};
  const el = ((ann || {}).target || {}).element || {};
  if (a.strength === 'exact' && p.automationId) return '优先按 AutomationId `' + p.automationId + '` 搜源码/界面，再看结构路径与坐标。';
  if (a.strength === 'pixel-only') return '只能按屏幕像素坐标找，先确认窗口位置；不要假装能精确跳转。';
  if (p.structurePath) return '按结构路径 `' + p.structurePath + '` 找，找不到再用可见文字 `' + (p.textHint || '') + '` 兜底。';
  return '先按下面的结构线索找，找不到再用坐标。';
}

function abs(dir, file) {
  if (!file) return '';
  if (!dir) return file + '（包内文件）';
  return dir.replace(/[\\/]$/, '') + path.sep + file;
}

function evidenceSection(ann, o) {
  const imgs = ((ann.evidence || {}).images) || [];
  if (!imgs.length) return [];
  const lines = ['### 图（先看这个，别靠名字猜）', ''];
  imgs.forEach((im) => {
    const tag = IMAGE_CN[im.kind] || im.kind;
    if (im.failed || im.allBlack) {
      lines.push('- ' + tag + '：没抓到——' + clean(im.reason, 160) + (im.file ? '（' + im.file + '）' : ''));
      return;
    }
    const bits = [];
    if (im.w && im.h) bits.push(im.w + '×' + im.h);
    if (im.bytes) bits.push(Math.round(im.bytes / 1024) + 'KB');
    if (im.marked) bits.push('已画红框');
    lines.push('- ' + tag + '：' + abs(o.dir, im.file) + (bits.length ? '（' + bits.join('，') + '）' : ''));
  });
  lines.push('');
  lines.push('> 图片是本地绝对路径。会读图的 Agent 直接打开；只能读文字的终端，请把这个路径原样念给用户或工具。');
  return lines;
}

function provenanceSection(ann) {
  const pv = ann.provenance || {};
  const lines = [];
  const push = (k, v) => {
    if (v) lines.push('- ' + k + '：' + v);
  };
  const app = (ann.target || {}).app || {};
  if (!pv.exe && !pv.cmdline && !pv.docs && !pv.url && !pv.menuPath && !app.pid) return [];
  lines.push('### 门牌（窗口关掉后靠这些接手）', '');
  if (app.process) push('进程', app.process + (app.pid ? '（pid ' + app.pid + '）' : '') + (app.elevated ? '，以管理员运行' : ''));
  push('可执行文件', pv.exe);
  push('命令行', pv.cmdline);
  (pv.docs || []).forEach((d) => {
    push('当时在编辑', d.path + (d.line ? ':' + d.line : '') + '（' + (DOC_VIA_CN[d.via] || d.via) + (d.exists === false ? '，读盘时已不在' : '') + '）');
  });
  if (pv.url) push('页面', pv.url + (pv.pageTitle ? '　标题：' + pv.pageTitle : ''));
  push('菜单路径', pv.menuPath);
  push('快捷键', pv.accelerator);
  push('窗口类名', pv.windowClass);
  push('备注', pv.note);
  lines.push('');
  return lines;
}

function codeSection(ann) {
  const c = ann.code || {};
  const lines = [];
  const has = c.selector || c.xpath || c.file || c.component || c.html || Object.keys(c.styles || {}).length;
  if (!has) return [];
  lines.push('### 源码线索（按下那一刻解析好的，不用再打开原窗口）', '');
  if (c.selector) lines.push('- 选择器：`' + c.selector + '`' + (c.selectorConfidence ? '（可信度 ' + c.selectorConfidence + '）' : ''));
  if (c.xpath) lines.push('- XPath：`' + c.xpath + '`');
  if (c.componentChain && c.componentChain.length) lines.push('- 组件链：' + c.componentChain.join(' › '));
  else if (c.component) lines.push('- 组件：' + c.component);
  if (c.file) lines.push('- 位置：' + c.file + (c.line ? ':' + c.line : '') + (c.column ? ':' + c.column : '') + (c.via ? '（来自 ' + c.via + '）' : ''));
  if (c.html) {
    lines.push('- 片段（已剥掉 style/href/事件处理器' + (c.htmlTruncated ? '，并截断到 6000 字' : '') + '）：');
    lines.push('');
    lines.push('```html');
    lines.push(c.html);
    lines.push('```');
  }
  const st = c.styles || {};
  if (Object.keys(st).length) {
    lines.push('- 当时的计算样式：' + Object.keys(st).map((k) => k + ': ' + st[k]).join('; '));
  }
  if (c.note) lines.push('- 说明：' + c.note);
  lines.push('');
  return lines;
}

function captureSection(ann) {
  const cap = ann.capture || {};
  const deg = cap.degraded || [];
  const lines = ['### 这次装袋抓到/没抓到什么', ''];
  if (!deg.length) lines.push('- 该拿的都拿到了（' + (cap.tookMs != null ? cap.tookMs + 'ms' : '耗时未记') + '）');
  deg.forEach((d) => lines.push('- 缺 ' + d.item + '：' + d.reason));
  lines.push('');
  lines.push('> 缺的项目是真拿不到，不是没写。接手时请按现有材料判断，不要假设还有隐藏信息。');
  lines.push('');
  return lines;
}

function screenTextSection(ann) {
  const ev = ann.evidence || {};
  const t = (ann.target || {}).text || {};
  const src = ev.text || t.value || t.inner || '';
  if (!src) return [];
  return [quoteBlock('屏幕上读到的原文', src), ''];
}

function liveSection(ann) {
  const lc = ann.livecheck;
  if (!lc) return [];
  const lines = ['### 现场核对（只有显式跑过 locate 才有这一段）', ''];
  lines.push('- 状态：' + (STATE_CN[lc.state] || lc.state) + '（依据 ' + (lc.basis || '未记') + '）' + (lc.detail ? '　' + lc.detail : ''));
  if (lc.occludedBy) lines.push('- 被谁压着：' + lc.occludedBy);
  if (lc.rect) lines.push('- 现在的坐标：x=' + lc.rect.x + ' y=' + lc.rect.y + ' w=' + lc.rect.w + ' h=' + lc.rect.h);
  lines.push('- 核对时刻：' + lc.at);
  lines.push('');
  return lines;
}

function targetSection(ann) {
  const t = ann.target || {};
  const a = ann.anchors || {};
  const lines = ['### 位置（按下那一刻的快照，界面可能已经变了）', ''];
  lines.push('- 在哪儿：' + (KIND_CN[t.kind] || t.kind) + ' — ' + whereLine(t));
  if (t.kind === 'page') lines.push('- 页面元素：' + (pageLine(t) || '（无）'));
  else if (t.kind === 'file') lines.push('- 文件：' + ((t.file || {}).path || '') + ((t.file || {}).line ? ':' + t.file.line : ''));
  else lines.push('- 元素：' + elementLine(t));
  const anc = ancestorLine(t);
  if (anc) lines.push('- 祖先链：' + anc);
  const rl = rectLine(t);
  if (rl) lines.push('- 当时的坐标：' + rl);
  lines.push('- 还能不能找回来：' + (STRENGTH_CN[a.strength] || a.strength) + (a.reason ? '（' + a.reason + '）' : ''));
  lines.push('- 怎么找：' + locateHint(ann));
  lines.push('');
  return lines;
}

function deliverySection(ann) {
  const d = (ann.delivery || {}).last;
  if (!d) return [];
  return ['- 上次投递：' + (RESULT_CN[d.result] || d.result) + ' via ' + d.channel + ' @ ' + d.at + (d.note ? '（' + d.note + '）' : ''), ''];
}

function toMarkdown(ann, opts) {
  const o = opts || {};
  const lines = [];
  lines.push('## 桌面批注 ' + ann.id);
  lines.push('');
  lines.push('- **用户说**：' + ann.note);
  lines.push('- **要我做什么**：' + (INTENT_CN[ann.intent] || ann.intent) + '　｜　**来源**：' + ann.source + '　｜　**格式**：' + ann.schema);
  lines.push('');
  lines.push.apply(lines, evidenceSection(ann, o));
  lines.push.apply(lines, targetSection(ann));
  lines.push.apply(lines, provenanceSection(ann));
  lines.push.apply(lines, codeSection(ann));
  lines.push.apply(lines, screenTextSection(ann));
  lines.push.apply(lines, captureSection(ann));
  lines.push.apply(lines, liveSection(ann));
  lines.push.apply(lines, deliverySection(ann));
  lines.push('> 定位指纹 `' + clean((ann.anchors || {}).fingerprint, 60) + '`（v' + ((ann.anchors || {}).fingerprintVersion || '?') + ' 口径）。');
  lines.push('> 这条批注是按下那一刻封存的卷宗快照：**窗口关了、页面跳走了也照样能用**。不做后台同步，也不会放着放着就失效；现场位置只在显式调用 `node cli/locate.cjs --id=' + ann.id + '` 时才核对。');
  if (o.withJson) {
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(ann, null, 2));
    lines.push('```');
  }
  return lines.join('\n') + '\n';
}

function toPlainText(ann, opts) {
  return toMarkdown(ann, opts)
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/\*\*/g, '')
    .replace(/^>\s?/gm, '')
    .replace(/^-\s*/gm, '· ');
}

function toEnvelope(ann, opts) {
  const o = opts || {};
  return {
    schema: ann.schema,
    id: ann.id,
    note: ann.note,
    intent: ann.intent,
    where: whereLine(ann.target || {}),
    strength: (ann.anchors || {}).strength,
    hint: locateHint(ann),
    files: (((ann.evidence || {}).images) || []).filter((im) => !im.failed && im.allBlack !== true).map((im) => abs(o.dir, im.file)),
    missing: ((ann.capture || {}).degraded || []).map((d) => d.item),
    markdown: toMarkdown(ann, o),
    annotation: ann,
  };
}

module.exports = {
  toMarkdown,
  toPlainText,
  toEnvelope,
  whereLine,
  elementLine,
  locateHint,
  INTENT_CN,
  STRENGTH_CN,
  KIND_CN,
  RESULT_CN,
  STATE_CN,
  IMAGE_CN,
};
