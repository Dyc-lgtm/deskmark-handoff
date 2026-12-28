'use strict';
// 圈选主循环的契约：全程假读数，不起 PowerShell、不动真鼠标。
// 要钉住四件事：① 人以最终框为准（调过框就按新框记，不记他手滑放开那一刻的位置）；
// ② 任何退出路径都不许把字丢了或把没成的写成成了；③「重选」有界；④ 摘要那行用真锚点强度，不自立判据。
const path = require('path');
const { createSuite, tmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { runFlow, summaryOf, MAX_ROUNDS, KINDS } = require('./flow.cjs');
const { createStore } = require('../core/store.cjs');

const t = createSuite('picker/flow');
const root = tmpDir('flow');

const BOX = { x: 100, y: 100, w: 200, h: 80 };
const CONTROL = { x: 120, y: 110, w: 40, h: 24 };
const SNUG = { x: 110, y: 100, w: 60, h: 44 };
const WIDE = { x: 60, y: 80, w: 400, h: 200 };

function ov(over) {
  return Object.assign({
    ok: true, mode: 'region', rect: BOX, scale: 1, tookMs: 140,
    screen: { x: 0, y: 0, w: 2560, h: 1440 },
    frozenOk: true, frozenReason: '', frozenPng: 'x.png',
  }, over || {});
}
function probe(over) {
  return Object.assign({
    processId: 4242, processName: 'chrome.exe', windowTitle: '示例页',
    controlType: 'Button', name: '刷新', className: 'Chrome_Button', automationId: 'btn-refresh',
    rect: CONTROL, nativeWindowHandle: '909', clickable: true, ancestors: [], scale: 1,
  }, over || {});
}
function frz(over) {
  return Object.assign({
    ok: true, action: 'save', note: '把这个按钮的边改成红色', rect: SNUG, startRect: BOX, adjusted: true,
    overlapPx: 0, pngOk: true, focused: true, warn: '', reason: '', tookMs: 900, card: { x: 0, y: 0, forced: false },
  }, over || {});
}
function idsBefore(store) {
  return store.listIds();
}
function onlyNew(store, before) {
  const news = store.listIds().filter((x) => before.indexOf(x) < 0);
  return news.length === 1 ? store.read(news[0]) : null;
}

// —— 1. 走通一条：定格 → 认元素 → 保存，卷宗按最终框记 ——
{
  const store = createStore({ root });
  const before = idsBefore(store);
  const toasts = [];
  const res = runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => ov(), runProbe: () => probe(), runFreeze: () => frz(),
    showToast: (o) => toasts.push(o.text),
  });
  t.eq(res.status, 'saved', '一条链走得通');
  t.eq(res.rounds, 1, '一次就成不该重跑');
  const ann = onlyNew(store, before);
  t.ok(ann, '匣子里确实多了一条');
  t.eq(ann.note, '把这个按钮的边改成红色', '批注原话进卷宗');
  t.eq(ann.target.kind, 'region', '圈了一块就是区域');
  t.eq(ann.target.region.rect.w, SNUG.w, '记的是他调完之后的框，不是松手那一刻');
  t.eq((ann.target.element || {}).automationId, 'btn-refresh', '框收进了控件范围才敢把控件身份当锚点');
  t.eq(toasts.length, 1, '成功才回执');
  t.ok(/^已收进匣子 · /.test(toasts[0]), '回执带编号尾巴：' + toasts[0]);
  t.ok(/· strong$/.test(res.summary), '摘要第四段用真锚点强度：' + res.summary);
  t.ok(res.summary.indexOf('按钮') >= 0, '控件类型说人话：' + res.summary);
  t.ok(!ann.capture.degraded.some((d) => d.item === 'capture.frozen-frame'), '图齐的时候不许虚报缺图');
  t.eq(KINDS, 'target,context,window', '默认三张图');
}

// —— 1b. 框只盖住控件的一角（控件比框大）：身份整条丢掉，按区域记 ——
// 判据在 pick.cjs → enclosed()，契约写在 docs/contract/标注数据格式-v2.md：框要包住整个控件才敢留身份。
{
  const store = createStore({ root });
  const before = idsBefore(store);
  const res = runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => ov(), runProbe: () => probe({ rect: WIDE, controlType: 'Pane', automationId: '' }),
    runFreeze: () => frz({ rect: SNUG }),
  });
  const ann = onlyNew(store, before);
  t.ok(!ann.target.element, '只圈到一部分 → 控件身份整条丢掉');
  t.ok(/pixel-only/.test(res.summary), '摘要跟着降级说人话：' + res.summary);
}

// —— 2. 圈选层就被 Esc：什么都没发生，也不许留半条 ——
{
  const store = createStore({ root });
  const before = idsBefore(store);
  let calls = 0;
  const res = runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => { calls++; return { ok: false, cancelled: true, reason: '没圈（按 Esc 或到点自己退）' }; },
    runProbe: () => { throw new Error('不该被调到'); },
    runFreeze: () => { throw new Error('不该被调到'); },
  });
  t.eq(res.status, 'cancelled', '按 Esc＝取消，不是失败');
  t.eq(calls, 1, '没圈成不进定格窗');
  t.eq(onlyNew(store, before), null, '取消什么都不落');
}

// —— 3.「重选」有界：一直重选要自己停手，不能把桌面锁死 ——
{
  const store = createStore({ root });
  const before = idsBefore(store);
  let ovCalls = 0;
  const res = runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => { ovCalls++; return ov(); },
    runProbe: () => probe(),
    runFreeze: () => frz({ ok: false, action: 'resel', rect: BOX, adjusted: false }),
  });
  t.eq(res.status, 'resel-limit', '重选到上限自己收手');
  t.eq(ovCalls, MAX_ROUNDS, '轮数被写死的上限挡住：' + ovCalls);
  t.eq(onlyNew(store, before), null, '重选途中不落任何卷宗');
  t.ok(/没存任何东西/.test(res.reason), '停手要说清没存：' + res.reason);
}

// —— 4. 取消/超时也要把人打过的字还给他 ——
{
  const store = createStore({ root });
  const before = idsBefore(store);
  const res = runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => ov(), runProbe: () => probe(),
    runFreeze: () => frz({ ok: false, action: 'timeout', note: '写到一半手滑按了 Esc', reason: 'E_FROZEN_TIMEOUT' }),
  });
  t.eq(res.status, 'cancelled', '超时按取消算，不算故障');
  t.eq(res.note, '写到一半手滑按了 Esc', '字要带回来，不能静静消失');
  t.eq(onlyNew(store, before), null, '没点头就不进匣子');
}

// —— 5. 框太小（机器拦下的一次保存）要说成失败，好让启动器给出非零码 ——
{
  const store = createStore({ root });
  const before = idsBefore(store);
  const res = runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => ov(), runProbe: () => probe(),
    runFreeze: () => frz({ ok: false, action: 'small', note: '就一个点', warn: '框太小了，重新拖一块' }),
  });
  t.eq(res.status, 'failed', '框太小是这轮没成，不是用户主动收手');
  t.eq(onlyNew(store, before), null, '没存');
}

// —— 6. 读不到控件的圈块：合法降级，矩形自己就是交付物 ——
{
  const store = createStore({ root });
  const before = idsBefore(store);
  const res = runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => ov(),
    runProbe: () => { throw new Error('E_PS_SPAWN: 目标以管理员运行'); },
    runFreeze: () => frz({ rect: BOX, startRect: BOX, adjusted: false }),
  });
  const ann = onlyNew(store, before);
  t.eq(res.status, 'saved', '自绘 UI 圈一块照样能存');
  t.eq(ann.target.region.rect.x, BOX.x, '只有矩形时按矩形记');
  t.ok(ann.capture.degraded.some((d) => d.item === 'anchors.identity' && /管理员/.test(d.reason)), '读不到的原因留在台账里：' + JSON.stringify(ann.capture.degraded));
  t.ok(/pixel-only/.test(res.summary), '没身份就老实说只能靠像素：' + res.summary);
}

// —— 7. 定格帧没抓到：照存，但包里必须写清缺了底片 ——
{
  const store = createStore({ root });
  const before = idsBefore(store);
  runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => ov({ frozenOk: false, frozenReason: 'E_SAVE_PNG: 磁盘满' }),
    runProbe: () => probe(), runFreeze: () => frz({ pngOk: false }),
  });
  const ann = onlyNew(store, before);
  t.ok(ann.capture.degraded.some((d) => d.item === 'capture.frozen-frame' && /磁盘满/.test(d.reason)), '缺底片要写明：' + JSON.stringify(ann.capture.degraded));
}

// —— 8. 标注卡压住框：这是"不遮框"这条验收没做到，要进包里而不是只印在屏上 ——
{
  const store = createStore({ root });
  const before = idsBefore(store);
  runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => ov(), runProbe: () => probe(),
    runFreeze: () => frz({ overlapPx: 37, card: { x: 0, y: 0, forced: true } }),
  });
  const ann = onlyNew(store, before);
  t.ok(ann.capture.degraded.some((d) => d.item === 'ui.card-overlap' && /37/.test(d.reason)), '压住几像素要报数：' + JSON.stringify(ann.capture.degraded));
}

// —— 9. 探针活着但点选（没圈块）：目标仍是 uia，不因为走了定格窗而降级 ——
{
  const store = createStore({ root });
  const before = idsBefore(store);
  runFlow({
    store, tmpDir: root, noCap: true, noProv: true,
    runOverlay: () => ov({ mode: 'point', rect: null, point: { x: 140, y: 122 } }),
    runProbe: () => probe(), runFreeze: () => frz({ rect: CONTROL, startRect: CONTROL }),
  });
  const ann = onlyNew(store, before);
  t.eq(ann.target.kind, 'uia', '单击取点＝控件目标');
  t.eq(ann.target.element.automationId, 'btn-refresh', '身份照原样带上');
}

// —— 10. 摘要行：程序名去 .exe、类型翻人话、名字三级兜底、强度永不编造 ——
t.eq(summaryOf(probe(), { element: { controlType: 'Button' } }, 'strong'), 'chrome · 按钮 · 刷新 · strong', '摘要四段');
t.eq(summaryOf(null, {}, undefined), 'pixel-only', '什么都没有时只说 pixel-only');
t.eq(summaryOf({ controlType: 'TreeItem', className: 'MozillaWindowClass' }, {}, 'weak'), 'TreeItem · MozillaWindowClass · weak', '翻不出的类型原样带，不编错译');

rmrf(root);
if (t.done()) process.stdout.write('圈选主循环: 通过\n');
