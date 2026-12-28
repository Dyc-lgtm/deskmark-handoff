'use strict';
// 圈选交互的主循环：IDLE → SELECTING(overlay) → 认元素(uia-probe) → FROZEN+标注(freeze) → SUBMITTING(装袋+回执) → IDLE。
// 分工写死在这里：拖框归 overlay.ps1，识别归 uia-probe.ps1，定格与写字归 freeze.ps1，落袋走 pick.cjs 的 commitPick。
// 为什么"先定格抓帧、再跑探针"：探针要 hit-test 真实桌面，我方顶层窗压在上面就会被它认成目标（F-004 同族坑）。
// 所以顺序不能倒：overlay 松手时藏起自己抓一张帧 → overlay 退场 → 探针在无遮挡桌面上跑 → freeze 拿那张帧画定格。
// 中间约 1 秒桌面没有我们的层（人眼几乎无感，但确实是"活的"），这条如实记在 picker/README.md，不藏。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildAnchors } = require('../core/annotation.cjs');
const { parseArgs } = require('../core/args.cjs');
const { clean } = require('../core/norm.cjs');
const { createStore, defaultRoot } = require('../core/store.cjs');
const { toMarkdown, toPlainText } = require('../core/render.cjs');
const { centerOf, runOverlay } = require('./overlay.cjs');
const { fetchProvenance } = require('./provenance.cjs');
const { runFreeze } = require('./freeze.cjs');
const { commitPick, regionTarget, runProbe, toTarget } = require('./pick.cjs');
const { showToast } = require('./toast.cjs');

// 「重选」有界：连按 5 次就收手报人，不许把循环留成无底洞（中间态必须有界）。
const MAX_ROUNDS = 6;
const KINDS = 'target,context,window';
const OVERLAY_MS = 20000;
const FREEZE_MS = 300000;
// 类型名翻成人话只翻常见的，翻不出就原样带出——编一个错译比留英文更坏。
const CONTROL_CN = {
  Button: '按钮', Edit: '输入框', Text: '文字', Document: '文档', CheckBox: '复选框',
  ComboBox: '下拉框', ListItem: '列表项', TabItem: '标签页', Image: '图片', Pane: '面板',
  Window: '窗口', Menu: '菜单', MenuItem: '菜单项', Hyperlink: '链接', Group: '分组',
  HeaderItem: '表头', DataItem: '数据项', Thumb: '拖拽柄', ScrollBar: '滚动条', TitleBar: '标题栏',
};

function stem(v) {
  return clean(v, 40).replace(/\.exe$/i, '');
}

// 顶部那一行摘要：程序 · 控件类型 · 认出来的名字 · 锚点强度。强度用真算法（buildAnchors）现算，
// 不在这里另立一套判据——两套判据迟早会给出两个答案。
function summaryOf(probe, target, strength) {
  const p = probe || {};
  const bits = [];
  const app = stem(p.processName) || clean(p.windowTitle, 40);
  if (app) bits.push(app);
  const ct = clean((target.element || {}).controlType || p.controlType, 30);
  if (ct) bits.push(CONTROL_CN[ct] || ct);
  const who = clean(p.name, 40) || clean(p.automationId, 40) || clean(p.className, 40);
  if (who) bits.push(who);
  bits.push(clean(strength, 20) || 'pixel-only');
  return bits.join(' · ');
}

// 一次 SELECTING：拖框 → 认元素 → 交回这一轮的原料。ok=false 时 stage 说清卡在哪一步。
function selectOnce(o) {
  const opts = o || {};
  const png = path.join(opts.tmpDir, 'frame-' + Date.now() + '-' + Math.floor(Math.random() * 1e4) + '.png');
  const ov = (opts.runOverlay || runOverlay)({
    maxMs: opts.overlayMs || OVERLAY_MS,
    frozenPng: png,
    selfTest: !!opts.selfTest,
    selfRect: opts.selfRect || null,
  });
  if (!ov.ok) {
    return { ok: false, stage: 'overlay', cancelled: ov.cancelled === true, reason: clean(ov.error || ov.reason, 200) || '没圈' };
  }
  const box = ov.mode === 'region' ? ov.rect : null;
  const point = box ? centerOf(box) : ov.point;
  if (!point) return { ok: false, stage: 'overlay', reason: '圈选层回了框但没有坐标' };
  let probe = null;
  let probeError = '';
  try {
    probe = (opts.runProbe || runProbe)({ x: point.x, y: point.y });
  } catch (e) {
    probeError = clean(e.message, 200);
  }
  // 圈了一块却读不到控件是合法结果（矩形本身就是交付物）；只点一下又读不到才是真没料。
  const rect = box || (probe && probe.rect) || null;
  if (!rect) return { ok: false, stage: 'probe', reason: probeError || '这一点读不到任何控件' };
  return { ok: true, ov, box, rect, point, probe, probeError, png, frozenOk: ov.frozenOk !== false, frozenReason: clean(ov.frozenReason, 200) };
}

function targetOf(sel, rect) {
  if (!sel.probe) return { kind: 'region', region: { rect, scale: (sel.ov && sel.ov.scale) || 1 } };
  if (!sel.box) return toTarget(sel.probe);
  return regionTarget(sel.probe, rect, { scale: (sel.ov && sel.ov.scale) || 1 });
}

// 主循环。返回 status：saved / cancelled / resel-limit / failed。
function runFlow(o) {
  const opts = o || {};
  const store = opts.store || createStore({ root: opts.root || defaultRoot() });
  const tmpDir = opts.tmpDir || fs.mkdtempSync(path.join(os.tmpdir(), 'deskmark-'));
  let rounds = 0;
  let last = { status: 'failed', reason: '一次都没跑起来' };
  while (rounds < MAX_ROUNDS) {
    rounds += 1;
    const sel = (opts.selectOnce || selectOnce)(Object.assign({}, opts, { tmpDir }));
    if (!sel.ok) {
      last = { status: sel.stage === 'overlay' ? 'cancelled' : 'failed', stage: sel.stage, reason: sel.reason, rounds };
      return last;
    }
    const startRect = sel.rect;
    const startTarget = targetOf(sel, startRect);
    const frz = (opts.runFreeze || runFreeze)({
      rect: startRect,
      png: sel.png,
      summary: summaryOf(sel.probe, startTarget, (buildAnchors(startTarget) || {}).strength),
      maxMs: opts.freezeMs || FREEZE_MS,
      selfTest: opts.selfTest,
      selfAction: opts.selfAction,
      selfNote: opts.selfNote,
    });
    if (!frz.rect) {
      last = { status: 'failed', stage: 'freeze', reason: clean(frz.error || frz.reason, 200) || '定格窗没回读数', rounds };
      return last;
    }
    if (frz.action === 'resel') {
      last = { status: 'resel', note: frz.note, rounds };
      continue;
    }
    if (!frz.ok) {
      // 取消/超时/框太小：一个字都不落进匣子，但把人打过的原话回显出来，别让它静静消失。
      return { status: frz.action === 'small' ? 'failed' : 'cancelled', action: frz.action, note: frz.note, reason: clean(frz.reason, 200), rounds, overlapPx: frz.overlapPx };
    }
    // 人以最终框为准：调过框就用新框重算"整块是否锁到那个控件"，否则包里记的是他没选的地方。
    const target = targetOf(sel, frz.rect);
    let prov = { provenance: {}, degraded: [], tookMs: 0 };
    if (!opts.noProv && sel.probe) {
      prov = fetchProvenance({ pid: sel.probe.processId, title: sel.probe.windowTitle, value: sel.probe.value, windowClass: sel.probe.className });
    }
    const degraded = [];
    // 定格帧是这批截图的唯一底片：缺了它，包里的图就不能装作"来自用户点头那一刻"，要在卷宗里明写。
    if (!sel.frozenOk || !frz.pngOk) {
      degraded.push({ item: 'capture.frozen-frame', reason: '定格帧没拿到（' + (clean(sel.frozenReason || frz.reason, 120) || '未知原因') + '），图缺这一张' });
    }
    if (frz.overlapPx > 0) degraded.push({ item: 'ui.card-overlap', reason: '标注卡压住了框 ' + frz.overlapPx + ' 像素（这块屏放不下）' });
    const tookMs = (sel.ov.tookMs || 0) + (frz.tookMs || 0) + (prov.tookMs || 0);
    const out = commitPick({
      store,
      note: frz.note,
      intent: opts.intent || 'reference',
      target,
      probe: sel.probe,
      probeError: sel.probeError,
      provDegraded: (prov.degraded || []).concat(degraded),
      provenance: prov.provenance,
      tookMs,
      capture: opts.noCap ? null : { rect: frz.rect, kinds: opts.kinds || KINDS, fromPng: sel.png },
    });
    const idTail = String(out.ann.id || '').slice(-6);
    if (!opts.noToast) (opts.showToast || showToast)({ text: '已收进匣子 · ' + idTail, ms: opts.toastMs || 2000 });
    return {
      status: 'saved', id: out.ann.id, dir: out.dir, ann: out.ann, rounds,
      rect: frz.rect, adjusted: frz.adjusted, overlapPx: frz.overlapPx, tookMs,
      summary: summaryOf(sel.probe, target, (buildAnchors(target) || {}).strength),
    };
  }
  return Object.assign(last, { status: 'resel-limit', reason: '连续 ' + MAX_ROUNDS + ' 轮都在重选，已停手（没存任何东西）' });
}

function boxRect(v) {
  const p = String(v || '').split(',').map(Number);
  if (p.length !== 4 || !p.every(Number.isFinite)) return null;
  return { x1: p[0], y1: p[1], x2: p[0] + p[2], y2: p[1] + p[3] };
}

// 两条腿自己戳自己的按钮（零 OS 输入注入）：无人值守也能把整链跑到落袋。
// 但『鼠标真拖得动、中文真打得进去』仍然只有人眼能证——这条如实记在 picker/README.md。
function main(o) {
  const opts = o || {};
  const a = parseArgs(opts.argv || process.argv.slice(2));
  // 底片落在临时目录：卷宗要的是从它裁出来的那几张，裁完就走人（--keep 留着排障）。
  // 调用方自带 tmpDir 时不碰它的目录——那是测试的地盘，删它等于替别人清场。
  const ownsTmp = !opts.tmpDir;
  const cfg = Object.assign({}, opts);
  if (ownsTmp) cfg.tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskmark-flow-'));
  if (a.kv.root) cfg.root = a.kv.root;
  if (a.kv.kinds) cfg.kinds = a.kv.kinds;
  if (a.kv.intent) cfg.intent = a.kv.intent;
  if (Number(a.kv.maxms) > 0) cfg.overlayMs = Number(a.kv.maxms);
  if (Number(a.kv.freezems) > 0) cfg.freezeMs = Number(a.kv.freezems);
  if (Number(a.kv.toastms) > 0) cfg.toastMs = Number(a.kv.toastms);
  if (a.kv.note) cfg.selfNote = a.kv.note;
  if (boxRect(a.kv.box)) cfg.selfRect = boxRect(a.kv.box);
  cfg.selfTest = !!a.flags.selftest || !!cfg.selfTest;
  cfg.noToast = !!a.flags.notoast || !!cfg.noToast;
  cfg.noCap = !!a.flags.nocap || !!cfg.noCap;
  cfg.noProv = !!a.flags.noprov || !!cfg.noProv;

  let res;
  try {
    res = runFlow(cfg);
  } finally {
    if (ownsTmp) fs.rmSync(cfg.tmpDir, { recursive: true, force: true });
  }
  if (res.status === 'saved') {
    process.stdout.write('已收进匣子：' + res.dir + '\n');
    process.stdout.write('锚点：' + res.summary + '　框：' + res.rect.w + 'x' + res.rect.h + (res.adjusted ? '（调过）' : '') + '\n\n');
    process.stdout.write(a.flags.plain ? toPlainText(res.ann, { dir: res.dir }) : toMarkdown(res.ann, { dir: res.dir }));
    return res;
  }
  process.stdout.write('没收进匣子（' + res.status + '）：' + clean(res.reason || res.action || '没说明', 200) + '\n');
  if (res.note) process.stdout.write('你打过的字还在，原样贴在这里，自己复制走：\n' + res.note + '\n');
  process.exitCode = res.status === 'cancelled' ? 3 : 2;
  return res;
}

if (require.main === module) main();

module.exports = { main, runFlow, selectOnce, summaryOf, targetOf, boxRect, MAX_ROUNDS, KINDS };
