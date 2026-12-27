'use strict';
// 取元素桥：起 PowerShell 探针 → 校验 → 归一化成契约 target →（可选）直接落一条草稿批注。
// 探针本身在 uia-probe.ps1；这里只做编排，不放识别逻辑（DM-003 归属）。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildAnnotation } = require('../core/annotation.cjs');
const { parseArgs } = require('../core/args.cjs');
const { clean, realAid } = require('../core/norm.cjs');
const { validate } = require('../core/validate.cjs');
const { createStore, defaultRoot } = require('../core/store.cjs');
const { captureInto } = require('./capture.cjs');
const { fetchProvenance } = require('./provenance.cjs');
const { runOverlay, centerOf } = require('./overlay.cjs');

const { toMarkdown, toPlainText } = require('../core/render.cjs');

const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const PROBE = path.join(__dirname, 'uia-probe.ps1');
const PROBE_SCHEMA = path.join(__dirname, '..', 'schema', 'probe.schema.json');
const TIMEOUT_MS = 15000;

let probeSchema = null;
function loadProbeSchema() {
  if (!probeSchema) probeSchema = JSON.parse(fs.readFileSync(PROBE_SCHEMA, 'utf8'));
  return probeSchema;
}

function stripControl(v, max) {
  return clean(v, max);
}

// PS 5.1 的 ConvertTo-Json 会把空数组写成 {} 或 null，先归一成数组（已知坑，别让它变成"没有祖先"）
function normalizeProbe(raw) {
  const o = Object.assign({}, raw);
  if (!Array.isArray(o.ancestors)) o.ancestors = [];
  return o;
}

function runProbe(opts) {
  const o = opts || {};
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PROBE];
  if (Number.isFinite(o.x) && Number.isFinite(o.y)) args.push('-X', String(o.x), '-Y', String(o.y));
  // 现场核对时把卷宗存的顶层窗口句柄交给探针：只有它能把「被压着」和「窗口关了」分开
  const expect = Number(o.expectRoot);
  if (Number.isFinite(expect) && expect > 0) args.push('-ExpectRoot', String(Math.round(expect)));
  const r = (o.runner || spawnSync)(PS, args, { encoding: 'utf8', windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 });
  if (r.error) throw new Error('E_PS_SPAWN: ' + r.error.message);
  const out = String(r.stdout || '').trim();
  if (r.status !== 0 || !out) {
    const err = (String(r.stderr || '').split(/\r?\n/).find((l) => l.indexOf('E_') >= 0) || '').trim();
    throw new Error('E_PROBE_FAILED' + (err ? ': ' + err : ' (exit ' + r.status + ')'));
  }
  const line = out.split(/\r?\n/).filter(Boolean).pop();
  let raw;
  try {
    raw = JSON.parse(line);
  } catch (_e) {
    throw new Error('E_PROBE_JSON');
  }
  const probe = normalizeProbe(raw);
  const res = validate(loadProbeSchema(), probe);
  if (!res.ok) {
    const e = new Error('E_PROBE_SCHEMA: ' + res.errors.slice(0, 3).join(' | '));
    e.errors = res.errors;
    throw e;
  }
  return probe;
}

// 探针走查超上限时回 -1，含义是"不知道第几个"，不是"第 -1 个"——负数一律当字段缺席
function idxOr(v, min) {
  const n = Number(v);
  return Number.isFinite(n) && n >= min ? n : undefined;
}

// 探针 v2 的遮挡读数 → 一句人话。ownApp 是"本该在这个位置上的那个窗口"归属：
// 取点时它就是探针刚读到的元素自己；现场核对时它是卷宗里存的那条，两者不能混（F-003）。
function coveredBy(probe, ownApp) {
  const p = probe || {};
  if (!p.covered) return '';
  const who = clean(p.topProcessName, 60) || ('pid ' + Number(p.topProcessId || 0));
  const cls = clean(p.topWindowClass, 60);
  const me = ownApp || { pid: p.processId, process: p.processName };
  const topPid = Number(p.topProcessId || 0);
  // 卷宗里的进程名可能带 .exe（门牌读的是路径），探针回来的是 Get-Process 那种不带后缀的写法
  const stem = (s) => String(s || '').toLowerCase().replace(/\.exe$/, '');
  const sameApp = (Number(me.pid || 0) > 0 && Number(me.pid) === topPid)
    || (!!me.process && !!p.topProcessName && stem(me.process) === stem(p.topProcessName));
  return who + (cls ? '（' + cls + '）' : '') + (sameApp ? '·同一程序的另一个窗口' : '');
}

// 取点那一刻就被压着，是这次装袋的降级：截图截到的可能是压在上面那个界面，得在包里写清楚（F-003）
function occlusionDegraded(probe) {
  const who = coveredBy(probe);
  if (!who) return [];
  return [{ item: 'capture.occluded', reason: '这块位置当时被 ' + who + ' 压着，截图里看到的可能是那个窗口' }];
}

// elementAccess 是启发式：探针能回来但三样身份全空，通常意味着这是个不吐元素的壳
// （自绘 UI / 受保护窗口 / 提权进程读不到）。精确判定要 UIAccess 签名，见 AGENTS.md 硬约束。
function toTarget(probe) {
  const hasIdentity = !!(probe.automationId || probe.name || probe.className);
  const element = {
    controlType: stripControl((probe.controlType || '').replace(/^ControlType\./, ''), 40),
    automationId: realAid(probe.automationId, probe.nativeWindowHandle),
    name: stripControl(probe.name, 300),
    className: stripControl(probe.className, 120),
    value: stripControl(probe.value, 2000),
    runtimeId: stripControl(probe.runtimeId, 120),
    siblingIndex: idxOr(probe.siblingIndex, 0),
    siblingCount: idxOr(probe.siblingCount, 1),
    nativeWindowHandle: stripControl(probe.nativeWindowHandle, 40),
    clickable: !!probe.clickable,
    rect: probe.rect || null,
    ancestors: (probe.ancestors || []).slice(0, 6).map((a) => ({
      controlType: stripControl((a.controlType || '').replace(/^ControlType\./, ''), 40),
      automationId: realAid(a.automationId),
      name: stripControl(a.name, 300),
      className: stripControl(a.className, 120),
      siblingIndex: idxOr(a.siblingIndex, 0),
    })),
  };
  Object.keys(element).forEach((k) => {
    if (element[k] === '' || element[k] === null || element[k] === undefined || (Array.isArray(element[k]) && !element[k].length)) delete element[k];
  });
  const text = stripControl(probe.value, 4000);
  const app = {
    process: stripControl(probe.processName, 120),
    pid: probe.processId,
    rootHwnd: stripControl(probe.rootHwnd, 40),
    windowTitle: stripControl(probe.windowTitle, 300),
    framework: stripControl(probe.framework, 40),
    elementAccess: hasIdentity,
  };
  Object.keys(app).forEach((k) => {
    if (app[k] === '' || app[k] === null || app[k] === undefined) delete app[k];
  });
  // 空字段不落 JSON：否则下游会把 "text": {"value": ""} 读成"这里读到过文本"
  return {
    kind: 'uia',
    app: Object.keys(app).length ? app : undefined,
    element,
    region: probe.rect ? { rect: probe.rect, scale: probe.scale, monitor: stripControl(probe.monitor, 60) } : null,
    text: text ? { value: text } : undefined,
  };
}

// 圈了一块，不等于圈到了中心那个控件：只有整块都落在它的矩形里才敢把它的身份当锚点，
// 否则一次跨元素的圈选会被记成"我要改这个按钮"，Agent 照着改就改错了地方。
function enclosed(box, inner, tol) {
  const t = Number.isFinite(Number(tol)) ? Number(tol) : 2;
  if (!box || !inner) return false;
  return box.x - t <= inner.x && box.y - t <= inner.y
    && box.x + box.w + t >= inner.x + inner.w && box.y + box.h + t >= inner.y + inner.h;
}

function regionTarget(probe, box, opts) {
  const o = opts || {};
  const base = toTarget(probe);
  const elRect = (base.element || {}).rect;
  const out = {
    kind: 'region',
    app: base.app,
    region: { rect: box, scale: Number(o.scale || (probe && probe.scale) || 1), monitor: clean(probe && probe.monitor, 60) },
    text: base.text,
  };
  if (enclosed(box, elRect, o.tol)) out.element = base.element;
  return out;
}

// 圈选中心读不到控件时的降级说法：只算一次规则，别在两条路上各写一遍（写两遍就会写歪）。
function pickDegraded(o) {
  const probe = o.probe || null;
  const out = (probe ? occlusionDegraded(probe) : []).concat(o.provDegraded || []);
  if (!probe && out.every((d) => d.item !== 'anchors.identity')) {
    out.push({ item: 'anchors.identity', reason: '圈选中心读不到控件（' + clean(o.probeError, 120) + '），只能靠这块矩形找回' });
  }
  return out;
}

// 装袋只此一条路：草稿 → 截图证据 → 资产。--live 与定格流程共用（DM-003 归属）。
// 给了 capture 才截图；capture.fromPng 走人已点头的定格帧，不给就回现场重截（两种都算"按下那一刻"，见 ADR-0004）。
function commitPick(o) {
  const store = o.store;
  const probe = o.probe || null;
  let saved = store.add({
    note: o.note,
    intent: o.intent || 'reference',
    source: o.source || 'picker',
    target: o.target,
    provenance: o.provenance || {},
    capture: { tookMs: o.tookMs || 0, degraded: pickDegraded(o) },
  });
  if (o.capture) {
    const cap = Object.assign({}, o.capture);
    if (probe && probe.nativeWindowHandle && !cap.handle) cap.handle = probe.nativeWindowHandle;
    saved = captureInto(store, saved, cap).ann;
  }
  const dir = store.dirOf(saved.id);
  saved.assets = Object.assign({}, saved.assets, { readme: 'annotation.md', probe: 'source.json' });
  store.writeAsset(saved.id, 'annotation.md', toMarkdown(saved, { dir }));
  if (probe) store.writeAsset(saved.id, 'source.json', JSON.stringify(probe, null, 2) + '\n');
  saved = store.patch(saved.id, (x2) => {
    x2.assets = saved.assets;
    return x2;
  });
  return { ann: saved, dir };
}

// main 收 opts 是为了让契约测试能把"圈选层读数"整个塞进来（无人值守时不靠真鼠标）
function main(opts) {
  const mo = opts || {};
  const t0 = Date.now();
  const a = parseArgs(mo.argv || process.argv.slice(2));
  const askOverlay = mo.runOverlay || runOverlay;
  const askProbe = mo.runProbe || runProbe;
  let x;
  let y;
  let box = null;
  let ov = null;
  if (a.kv.point) {
    const parts = String(a.kv.point).split(',');
    x = Math.round(Number(parts[0]));
    y = Math.round(Number(parts[1]));
  }
  // --live＝先上圈选层，看见了自己圈的东西再取点。默认不开：闸门与脚本要能无人值守跑。
  if (a.flags.live) {
    const max = Number(a.kv.maxms);
    ov = askOverlay(Number.isFinite(max) && max > 0 ? { maxMs: max } : {});
    if (!ov.ok) {
      process.stdout.write('没圈成：' + (ov.error || ov.reason || '未知原因') + '（什么都没存）\n');
      process.exitCode = 3;
      return;
    }
    if (ov.mode === 'point') {
      x = ov.point.x;
      y = ov.point.y;
    } else {
      box = ov.rect;
      const c = centerOf(box);
      x = c.x;
      y = c.y;
    }
  }
  let probe = null;
  let probeError = '';
  try {
    probe = askProbe({ x, y });
  } catch (e) {
    probeError = e.message;
    if (!box) {
      process.stdout.write('探针失败：' + probeError + '\n');
      process.stdout.write('常见原因：目标应用以管理员运行（普通进程读不到它的元素）、或自绘 UI 不暴露元素。\n');
      process.exitCode = 2;
      return;
    }
  }
  // 圈了一块但中心读不到控件，是合法结果不是失败：矩形本身就是卷宗要交付的东西
  const target = probe ? (box ? regionTarget(probe, box, { scale: ov && ov.scale }) : toTarget(probe))
    : { kind: 'region', region: { rect: box, scale: (ov && ov.scale) || 1 } };
  if (a.flags.raw) {
    process.stdout.write(JSON.stringify(probe, null, 2) + '\n');
    return;
  }
  if (!a.kv.note) {
    process.stdout.write(JSON.stringify(target, null, 2) + '\n');
    return;
  }
  const crop = box || (probe && probe.rect) || null;
  // 门牌＝窗口一关就再也问不回来的来路（命令行、父进程、标题里挖出的文件路径）
  let prov = { provenance: {}, degraded: [], tookMs: 0 };
  if (!a.flags.noprov && probe) {
    prov = fetchProvenance({ pid: probe.processId, title: probe.windowTitle, value: probe.value, windowClass: probe.className });
  }
  const pickMs = Date.now() - t0;
  const degraded = pickDegraded({ probe, probeError, provDegraded: prov.degraded });
  if (!a.flags.save) {
    process.stdout.write(toMarkdown(buildAnnotation(
      { note: a.kv.note, intent: a.kv.intent || 'reference', source: 'picker', target, provenance: prov.provenance, capture: { tookMs: pickMs, degraded } },
      { now: () => new Date() }
    )));
    return;
  }
  const store = createStore({ root: a.kv.root || defaultRoot() });
  const out = commitPick({
    store,
    note: a.kv.note,
    intent: a.kv.intent || 'reference',
    target,
    probe,
    probeError,
    provDegraded: prov.degraded,
    provenance: prov.provenance,
    tookMs: pickMs,
    // 截图是卷宗的第一手证据；抓不到也要把"缺哪张、为什么缺"写进包里（--nocap 只用于排障）
    capture: (!a.flags.nocap && crop) ? { rect: crop, kinds: a.kv.kinds } : null,
  });
  process.stdout.write('已存进匣子：' + out.dir + '\n\n');
  const view = { dir: out.dir };
  process.stdout.write(a.flags.plain ? toPlainText(out.ann, view) : toMarkdown(out.ann, view));
}

if (require.main === module) main();

module.exports = { main, runProbe, toTarget, normalizeProbe, loadProbeSchema, coveredBy, occlusionDegraded, enclosed, regionTarget, commitPick, pickDegraded };
