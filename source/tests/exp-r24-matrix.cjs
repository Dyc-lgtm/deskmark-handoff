'use strict';
// R2-4 真实四族天花板普查：族 × 档位矩阵 + 每族"真实可用字段清单"（不许空缺）。
// 判据（Gemini 原话）：产出完整的 4×4 族×档位矩阵与每族真实可用字段清单即达成；用来替代拍脑袋的"L4=0.3"。
// 靶子来源（他自己要求"废弃只有 WinForms 的代表性"）：
//   ① WinForms（自绘 fixture）  ② WPF（真 AutomationId，fixture）  ③ Win32 原生（charmap，我自己起的独立进程）
//   ④ Edge 网页（独立临时 profile，绝不碰用户窗口）  ⑤ Electron（本机常驻 Capy：只读像素归属，不抬顶不动它）
// 隐私闸：外来应用（③④⑤）只记字段"有没有值/多长"，不把 name、value、windowTitle 的原文写进产物；
// 自建 fixture 的文案是我自己编的，可以原样留。
// 复算：node tests/exp-r24-matrix.cjs   （约 5-8 分钟）
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');
const { toTarget } = require('../picker/pick.cjs');
const { buildAnchors } = require('../core/annotation.cjs');
const { fetchProvenance } = require('../picker/provenance.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'r24');
const LEG = path.join(H.ROOT, 'tests', 'uia3-com.ps1');
const ZORDER_PS = path.join(H.ROOT, 'tests', 'fixtures', 'top-zorder.ps1');
const FIX_WPF = path.join(H.ROOT, 'tests', 'fixtures', 'wpf-form.ps1');
const FIX_WS = path.join(H.ROOT, 'tests', 'fixtures', 'sandbox-form.ps1');
const EDGE = '<路径> Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CHARMAP = '<windir>\\System32\\charmap.exe';
const CODE = '<路径> VS Code\\Code.exe';
// 现扫进程表判断"用户自己是不是开着这族应用"——开着就不起新实例（会把他的窗口混进读数）
function running(image) {
  const r = cp.spawnSync('tasklist', ['/FI', 'IMAGENAME eq ' + image + '.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 60000 });
  return String(r.stdout || '').split(/\r?\n/).filter((l) => l.indexOf(image + '.exe') >= 0).length > 0;
}
const PTS = Number(process.env.R24_POINTS || 10);
// R24_ONLY=win32,chromium 只重跑被环境挡掉的族（重型腿要串行，全量一轮 ~10 分钟）
const ONLY = (process.env.R24_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
// 靶窗在 main() 里各处登记；出错路径也必须清，否则崩一轮就把 fixture 窗留在屏幕上抢下一轮的像素（run13 即此）。
const CLEANUP = [];
function want(tag) { return !ONLY.length || ONLY.indexOf(tag) >= 0; }
function gate(tag, rect, pid, hwnd, opts) {
  if (!rect || !rect.w) return { skip: 'E_NO_RECT' };
  if (!want(tag)) return { skip: 'E_SKIPPED_BY_R24_ONLY' };
  const pre = H.preflight(rect, pid, hwnd, Object.assign({ dir: OUT, tag: 'gate-' + tag }, opts));
  log('  ' + tag + ' 像素预检 ' + pre.owned + '/' + pre.checked + ' 格归我' +
    (pre.foreign ? '（占着的是 ' + pre.foreign.proc + '/pid ' + pre.foreign.pid + '）' : ''));
  // 空对象而不是 null：调用方一律写成 gate.skip，null 会在「像素预检通过」这条正常路径上炸
  //（run13 就是这么死的——腿修好后预检首次真过，反而踩到这个从没执行过的分支）。
  return pre.owned ? { ok: true } : { skip: 'E_PIXEL_CONTESTED' + (pre.foreign ? '@' + pre.foreign.proc : '') };
}
const TIERS = ['exact', 'strong', 'weak', 'pixel-only'];
// 探针原始字段表（picker/uia-probe.ps1 的 $out）；"可用"＝这一族里真能填上值的字段
const FIELDS = ['controlType', 'localizedControlType', 'automationId', 'name', 'className', 'framework', 'value',
  'clickable', 'rect', 'runtimeId', 'nativeWindowHandle', 'windowTitle', 'processId', 'processName', 'isEnabled',
  'isOffscreen', 'hasKeyboardFocus', 'siblingIndex', 'siblingCount', 'rootHwnd', 'topHwnd', 'covered', 'ancestors'];

function log(...a) { console.log(a.join(' ')); }
function readJson(f) {
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return { parseError: e.message }; }
}
function allWindows() {
  const of = path.join(OUT, 'z-all.json');
  fs.rmSync(of, { force: true });
  cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ZORDER_PS, '-OutFile', of], { encoding: 'utf8', timeout: 90000 });
  const j = readJson(of);
  return (j && j.windows) || [];
}
// 按"窗本身"认领，不按我起的那个 pid：msedge 会把窗口交给 startup-boost 留下的进程，VS Code 会
// re-exec 换 pid。run16 的 Chromium「0/3 格归我」与 Electron(VS Code)「窗态=DEAD」都是这个形状——
// 句柄属于一个已经不持有可视窗的进程，抬它等于抬了个不存在的东西。
function waitWin(pred, ms) {
  const t0 = Date.now();
  for (;;) {
    const ws = allWindows().filter((w) => !w.cloaked && w.w > 60 && w.h > 60 && pred(w));
    if (ws.length) { ws.sort((a, b) => (b.w * b.h) - (a.w * a.h)); return ws[0]; }
    if (Date.now() - t0 > (ms || 20000)) return null;
    H.wait(700);
  }
}
function filled(v) {
  if (v === undefined || v === null) return false;
  if (typeof v === 'boolean') return true;
  if (Array.isArray(v)) return v.length > 0;
  return String(v).trim() !== '' && String(v) !== '0';
}
// 门牌腿：把探针已经看到的字符串交给现役门牌提取器，看能不能挖出 URL/文档路径。
// 外来族只留布尔与条数，不把 URL/路径原文落进产物（那里面可能带用户正在看的东西）。
function doorPlate(raw, own) {
  const r = fetchProvenance({ pid: Number(raw.processId) || 0, title: raw.windowTitle || '', value: raw.name || '', windowClass: raw.className || '' });
  const p = r.provenance || {};
  const out = { url: !!p.url, docs: (p.docs || []).length, ms: r.tookMs || 0 };
  if (own) out.urlText = String(p.url || '').slice(0, 120);
  return out;
}
function recordRow(fam, label, raw, ms, own) {
  const target = toTarget(raw);
  const a = buildAnchors(target);
  const row = {
    label, tier: a.strength, reason: a.reason, ms: Math.round(ms * 10) / 10,
    kind: target.kind, hasFingerprint: !!a.fingerprint,
    fields: FIELDS.filter((f) => filled(raw[f])),
  };
  if (own) {
    row.name = String(raw.name || '').slice(0, 40);
    row.title = String(raw.windowTitle || '').slice(0, 60);
    row.value = String(raw.value || '').slice(0, 40);
  } else {
    row.nameLen = String(raw.name || '').length;
    row.titleLen = String(raw.windowTitle || '').length;
    row.valueLen = String(raw.value || '').length;
  }
  return { row, target, anchors: a };
}

// 句柄路普查：从窗口句柄 FindAll(Descendants) 摊出真子孙元素，逐字段统计填充率。
// 为什么需要它——本机有个近全屏的常驻应用会吃掉外来窗的像素（charmap 10 个格点全丢），
// 只有不依赖像素的这条腿能给出"这一族到底有哪些字段真能用"的清单；档位分布仍靠像素路。
// 字段名走 UIA 属性表（与探针那套 vocabulary 不同），所以两套清单分开印，不合并、不冒充。
function walkInventory(fam) {
  if (!fam.handle) return { error: 'E_NO_HANDLE' };
  const tag = fam.name.replace(/[^a-z0-9]/gi, '');
  const pf = path.join(OUT, 'points-walk-' + tag + '.json');
  const of = path.join(OUT, 'out-walk-' + tag + '.json');
  fs.writeFileSync(pf, JSON.stringify([{ label: 'walk', family: fam.name, hwnd: String(fam.handle) }]));
  // R24_DUMP_NODES=1 时把两侧逐序号的 controlType/runtimeId/automationId 一起落盘。这是 WPF 那行
  // "UIA3=34／UIA2=28／配对 0" 能归因到"前置 6 个非客户区节点"的唯一读法——聚合数看不出来。
  const extra = process.env.R24_DUMP_NODES ? ['-DumpNodes'] : [];
  cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LEG, '-InFile', pf, '-OutFile', of,
    '-Rounds', '1', '-Walk', '40', '-WalkScope', '4'].concat(extra), { encoding: 'utf8', timeout: 180000 });
  const j = readJson(of);
  if (!j) return { error: 'leg rc/fail ' + tag };
  const w = (j.summary || {}).walk || {};
  const fill = w.fill || {};
  return {
    elems3: w.elems3, elems2: w.elems2, paired: w.paired, pairFail: w.pairFail,
    only3: w.only3, only2: w.only2,
    agreement: ((j.summary || {}).agreement || {}).rate, unusable: (j.summary || {}).unusable,
    fields: Object.keys(fill).map((k) => ({ field: k, r2: fill[k].r2, r3: fill[k].r3 })).sort((a, b) => b.r2 - a.r2),
  };
}

// 归属判据：pid 优先，句柄兜底。上一版只比 rootHwnd==我记的那扇窗，于是外来族全被判"不归属"——
// 但 Chromium/Electron 的一扇可视窗常有多个顶层/子帧窗，探针报的 rootHwnd 未必等于 waitMyWindow 挑出来的那扇。
// 这是量错标识符，不是"别人占了像素"，所以先按 pid 判，再留现场读数（见 sampleFamily 的 lastForeign）。
function ownerMatched(fam, t) {
  const a = t.app || {};
  if (fam.pid && String(a.pid || '') === String(fam.pid)) return true;
  return String(a.rootHwnd || '') === String(fam.handle);
}

// 只有第一次就"元素数不等或配对为 0"的族才补跑第二遍：同参数、同进程外、隔几秒。
// 目的不是加判据，是分清"UIA3 比 UIA2 多看见"和"这扇窗的树本来就在动"（WPF 列表虚拟化会让节点进出树）。
function invChecked(fam) {
  const a = walkInventory(fam);
  if (a.error || (a.paired > 0 && a.elems3 === a.elems2)) return { first: a, stable: true };
  H.wait(1500);
  const b = walkInventory(fam);
  return { first: a, second: b, stable: !b.error && b.elems3 === a.elems3 && b.elems2 === a.elems2 && b.paired === a.paired };
}

// 逐点采样。两点加固（都是 r24 run1/run2 的实测代价换来的）：
// 1) 我起的靶子族整批套续顶器（fam.keep）：一次取点 ~4s，空档里邻居会抢回最顶；预检那只在预检期间抬，
//    预检一停就采样＝上一轮 charmap 9/10、Edge 10/10 全丢的真因，不是这一族采不到。
// 2) 丢掉的点有界补采一轮：补回来的算数，补不回来的照实计入 drops（不把分母缩掉当没发生）。
function sampleFamily(fam) {
  if (!fam.tag) fam.tag = 'f' + (sampleFamily.n = (sampleFamily.n || 0) + 1);
  // 浏览器族的窗会在两遍之间自己换句柄/换进程（Edge 自最小化、VS Code 首窗被替换）。撒点前现取一次，
  // 取不到就如实记 E_WINDOW_LOST_BEFORE_SAMPLE，不拿旧句柄去抬一扇已经不存在的窗。
  if (fam.winPred) {
    const w = waitWin(fam.winPred, 12000);
    if (!w) { drops.missing = 'E_WINDOW_LOST_BEFORE_SAMPLE'; return { rows, drops }; }
    fam.handle = w.hwnd; fam.pid = Number(w.pid);
    fam.points = H.ownedPoints(w, PTS, fam.pid, { hwnd: w.hwnd, cols: 5, keep: fam.keep, dir: OUT, tag: 'g-' + fam.tag });
  }
  let passN = 0;
  const rows = [];
  const drops = { notOwner: 0, error: 0, retried: 0, recovered: 0, minRestored: 0 };
  const pass = (pts) => {
    const lost = [];
    // 2026-12-28 换成批量腿（tests/probe-batch.ps1，带 -Aware -Restore）：逐点各起一个 PS 要 4.1s，那 4s
    // 空档里 z 序能翻好几轮；更要紧的是单点腿看不见窗态，把"我方窗被最小化了"一路误记成"邻居抢顶"。
    // 判据没动：拿到的仍是同一份 deskmark.probe/2，照走 toTarget/recordRow/doorPlate。
    const b = H.probeBatch(pts.map((p) => ({
      label: p.label, x: Math.round(p.x), y: Math.round(p.y), expectRoot: fam.owned ? fam.handle : 0,
    })), {
      hwnd: fam.keep && fam.handle ? fam.handle : 0, aware: true, restore: true,
      dir: OUT, tag: 'b-' + fam.tag + (passN += 1), timeout: 600000,
    });
    if (!b.rows) { drops.error += pts.length; return pts; }
    const byLabel = {};
    for (const r of b.rows) byLabel[r.label] = r;
    for (const p of pts) {
      const r = byLabel[p.label];
      if (!r) { drops.error += 1; lost.push(p); continue; }
      if (r.error) { drops.error += 1; lost.push(p); continue; }
      if (r.wasMin) drops.minRestored += 1;
      if (fam.owned && !ownerMatched(fam, r.target)) {
        drops.notOwner += 1;
        // 丢的那条留下现场是谁占着，外加窗态：MIN/NOT-COVERING＝我方窗不在这块像素上，不是别人抢了顶带
        const a = (r.target && r.target.app) || {};
        drops.lastForeign = 'pid=' + a.pid + '/' + String(a.process || '').slice(0, 16) +
          ' rootHwnd=' + a.rootHwnd + '≠' + fam.handle + ' 窗态=' + (r.winState || '-');
        lost.push(p);
        continue;
      }
      const rec = recordRow(fam, p.label, r.raw, r.ms, fam.own);
      rec.row.plate = doorPlate(r.raw, fam.own);
      rows.push(rec.row);
    }
    return lost;
  };
  const runBatch = (pts) => (fam.keep && fam.handle
    ? H.withTop(fam.handle, Math.min(600000, Math.max(30000, pts.length * 12000)), () => pass(pts))
    : pass(pts));
  const lost = runBatch(fam.points);
  if (lost.length) {
    drops.retried = lost.length;
    const back = runBatch(lost);
    drops.recovered = lost.length - back.length;
  }
  return { rows, drops };
}

function runCleanup() {
  CLEANUP.splice(0).forEach((fn) => { try { fn(); } catch (e) { /* gone */ } });
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.readdirSync(OUT).forEach((f) => { if (/^(points-|out-|z-|page-|edge-profile-|result\.)/.test(f)) fs.rmSync(path.join(OUT, f), { recursive: true, force: true }); });
  const cleanup = CLEANUP;
  const families = [];

  log('=== 自建靶窗 ===');
  // 上一轮崩了就等于给下一轮埋一只"看起来像别人"的窗：run13 泄漏给 run14、run17 的 Chromium 丢点现场
  // 又是同一个 powershell 靶窗。开跑前先按命令行认领我方 fixture 收干净，归属读数才只反映真邻居。
  const sw = H.sweepStale({});
  const killed = (sw.rows || []).filter((x) => x.killed);
  log('  残留靶窗：' + (sw.ok ? (killed.length ? '清掉 ' + killed.length + ' 个（' + killed.map((x) => 'pid' + x.pid + '@' + x.ageMin + 'min').join(' ') + '）' : '0 个') : '没扫成（' + sw.error + '）'));
  const wf = want('winforms') ? H.spawnForm({ outDir: OUT, form: FIX_WS, name: 'wf', left: 120, top: 120, width: 600, height: 360, title: 'r24 winforms', timeoutMs: 600000 }) : null;
  if (wf) cleanup.push(() => H.killForm(wf.rec));
  const wp = want('wpf') ? H.spawnForm({ outDir: OUT, form: FIX_WPF, name: 'wp', left: 880, top: 120, width: 780, height: 700, title: 'r24 wpf', timeoutMs: 600000 }) : null;
  if (wp) cleanup.push(() => H.killForm(wp.rec));
  const ptsOf = (info, ids) => ids.map((id) => {
    const p = (info.parts || []).filter((x) => x.id === id)[0];
    return p && p.rect ? { label: id, x: p.rect.x + Math.round(p.rect.w / 2), y: p.rect.y + Math.round(p.rect.h / 2) } : null;
  }).filter(Boolean);
  // 自建族也照样要验归属：靶窗是我起的，不等于那一格的像素此刻归我（本机有别的东西抢顶时，
  // 不验就会把邻居窗的元素算进这一族的档位分布，run1/run2 的 owned:false 就是这个洞）。
  const wfGate = wf ? gate('winforms', wf.info.window, null, wf.info.handle, { keep: true }) : { skip: 'E_NO_TARGET' };
  families.push(wf && !wfGate.skip
    ? { name: 'WinForms', handle: wf.info.handle, points: ptsOf(wf.info, ['panel', 'btn', 'edit', 'row', 'dup0', 'dup1', 'dup2', 'label']), owned: true, own: true, keep: true }
    : { name: 'WinForms', points: [], owned: true, own: true, missing: (wfGate && wfGate.skip) || 'E_FORM_NOT_STARTED' });
  const wpGate = wp ? gate('wpf', wp.info.window, null, wp.info.handle, { keep: true }) : { skip: 'E_NO_TARGET' };
  families.push(wp && !wpGate.skip
    ? { name: 'WPF', handle: wp.info.handle, points: ptsOf(wp.info, ['btn', 'edit', 'label', 'panel', 'row', 'check', 'combo', 'list', 'fileA', 'dup0']), owned: true, own: true, keep: true }
    : { name: 'WPF', points: [], owned: true, own: true, missing: (wpGate && wpGate.skip) || 'E_FORM_NOT_STARTED' });

  log('=== Win32 原生（charmap）===');
  const cm = cp.spawn(CHARMAP, [], { stdio: 'ignore', detached: true });
  cm.unref();
  cleanup.push(() => { try { cp.spawnSync('taskkill', ['/PID', String(cm.pid), '/T', '/F'], { stdio: 'ignore', timeout: 60000 }); } catch (e) { /* gone */ } });
  const cmWin = H.waitMyWindow(cm.pid, 25000, OUT);
  const cmGate = cmWin ? gate('win32', cmWin, cm.pid, cmWin.hwnd, { keep: true }) : { skip: 'E_CHARMAP_WINDOW_NOT_FOUND' };
  // 像素腿被环境挡掉时，句柄路普查照跑：那条形同"这一族有哪些字段真能用"的清单不依赖像素。
  families.push(!cmGate.skip
    ? { name: 'Win32 原生', handle: cmWin.hwnd, pid: cm.pid, points: H.ownedPoints(cmWin, PTS, cm.pid, { hwnd: cmWin.hwnd, cols: 5, keep: true }), owned: true, own: false, keep: true }
    : { name: 'Win32 原生', handle: cmWin ? cmWin.hwnd : null, pid: cm.pid, points: [], owned: true, own: false, missing: cmGate.skip });

  log('=== Edge（独立临时 profile）===');
  if (!fs.existsSync(EDGE)) {
    families.push({ name: 'Chromium 网页', points: [], owned: true, own: false, missing: 'E_EDGE_NOT_FOUND' });
  } else {
    const n = Date.now().toString(36);
    const profile = path.join(OUT, 'edge-profile-' + n);
    const page = path.join(OUT, 'page-' + n + '.html');
    fs.writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>DeskMarkR24-' + n + '</title><body style="margin:0">' +
      '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px;padding:16px">' +
      Array.from({ length: 20 }, (_, i) => '<button id="c' + i + '" style="height:52px">cell ' + i + '</button>').join('') + '</div></body>');
    const edge = cp.spawn(EDGE, ['--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-sync',
      '--window-size=900,600', '--window-position=600,100', 'file:///' + page.replace(/\\/g, '/')], { stdio: 'ignore', detached: true });
    edge.unref();
    cleanup.push(() => { try { cp.spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore', timeout: 60000 }); } catch (e) { /* gone */ } });
    const ew = waitWin((w) => String(w.title || '').indexOf('DeskMarkR24-' + n) >= 0, 30000) || H.waitMyWindow(edge.pid, 12000, OUT);
    const ePid = ew ? Number(ew.pid) : edge.pid;
    if (ew && String(ePid) !== String(edge.pid)) {
      log('  Edge 的窗不在我起的 pid 上：起的是 ' + edge.pid + '，窗主是 ' + ePid + '（按窗主记账，不按launcher）');
      cleanup.push(() => { try { cp.spawnSync('taskkill', ['/PID', String(ePid), '/T', '/F'], { stdio: 'ignore', timeout: 60000 }); } catch (e) { /* gone */ } });
    }
    const ewGate = ew ? gate('chromium', ew, ePid, ew.hwnd, { keep: true }) : { skip: 'E_EDGE_WINDOW_NOT_FOUND' };
    families.push(!ewGate.skip
      ? { name: 'Chromium 网页', handle: ew.hwnd, pid: ePid, winPred: (w) => String(w.title || '').indexOf('DeskMarkR24-' + n) >= 0, points: H.ownedPoints(ew, PTS, ePid, { hwnd: ew.hwnd, cols: 5, keep: true }), owned: true, own: false, keep: true }
      : { name: 'Chromium 网页', handle: ew ? ew.hwnd : null, pid: ePid, points: [], owned: true, own: false, missing: ewGate.skip });
  }

  log('=== Electron（两臂：自起 VS Code＝我起的窗，可抬顶；本机常驻 Capy＝只借它此刻自然在最顶的像素，绝不抬它）===');
  // run15 只有 Capy 这条臂，而它被 Qoder 自己的窗压住（采 10 归属丢 20）——不抬用户程序是红线，
  // 所以补一臂我自己起、能抬顶的 Electron，档位矩阵才有这一族的可读数据。
  const capy = allWindows().filter((w) => /capy/i.test(String(w.proc || '')) && !w.cloaked && w.w > 300 && w.h > 300)
    .sort((a, b) => (b.w * b.h) - (a.w * a.h))[0];
  if (capy) {
    log('  capy hwnd=' + capy.hwnd + ' pid=' + capy.pid + ' rect=' + capy.x + ',' + capy.y + ' ' + capy.w + 'x' + capy.h);
    const cGate = gate('electron', capy, capy.pid, capy.hwnd, { raise: false });
    families.push(!cGate.skip
      ? { name: 'Electron(Capy·不抬)', handle: capy.hwnd, pid: capy.pid, points: H.ownedPoints(capy, PTS, capy.pid, { hwnd: capy.hwnd, cols: 5, raise: false }), owned: true, own: false }
      : { name: 'Electron(Capy·不抬)', handle: capy.hwnd, pid: capy.pid, points: [], owned: true, own: false, missing: cGate.skip });
  }
  if (want('electron') && fs.existsSync(CODE) && !running('Code')) {
    const udd = path.join(OUT, 'code-udd-' + Date.now().toString(36));
    const code = cp.spawn(CODE, ['--new-window', '--user-data-dir=' + udd, '--extensions-dir=' + udd + '-ext', '--disable-extensions', OUT],
      { stdio: 'ignore', detached: true });
    code.unref();
    cleanup.push(() => { try { cp.spawnSync('taskkill', ['/PID', String(code.pid), '/T', '/F'], { stdio: 'ignore', timeout: 60000 }); } catch (e) { /* gone */ } });
    cleanup.push(() => { try { fs.rmSync(udd, { recursive: true, force: true }); fs.rmSync(udd + '-ext', { recursive: true, force: true }); } catch (e) { /* gone */ } });
    const cw = waitWin((w) => /code/i.test(String(w.proc || '')) && /Visual Studio Code/i.test(String(w.title || '')), 40000) || H.waitMyWindow(code.pid, 12000, OUT);
    const cPid = cw ? Number(cw.pid) : code.pid;
    if (cw && String(cPid) !== String(code.pid)) {
      log('  VS Code 的窗不在我起的 pid 上：起的是 ' + code.pid + '，窗主是 ' + cPid + '（按窗主记账）');
      cleanup.push(() => { try { cp.spawnSync('taskkill', ['/PID', String(cPid), '/T', '/F'], { stdio: 'ignore', timeout: 60000 }); } catch (e) { /* gone */ } });
    }
    const wGate = cw ? gate('electron', cw, cPid, cw.hwnd, { keep: true }) : { skip: 'E_CODE_WINDOW_NOT_FOUND' };
    families.push(!wGate.skip
      ? { name: 'Electron(VS Code 自起)', handle: cw.hwnd, pid: cPid, winPred: (w) => /code/i.test(String(w.proc || '')) && /Visual Studio Code/i.test(String(w.title || '')), points: H.ownedPoints(cw, PTS, cPid, { hwnd: cw.hwnd, cols: 5, keep: true }), owned: true, own: false, keep: true }
      : { name: 'Electron(VS Code 自起)', handle: cw ? cw.hwnd : null, pid: cPid, points: [], owned: true, own: false, missing: wGate.skip });
  } else if (!capy) {
    families.push({ name: 'Electron', points: [], owned: false, own: false, missing: fs.existsSync(CODE) ? 'E_CODE_ALREADY_RUNNING' : 'E_CAPY_NOT_FOUND+E_CODE_NOT_INSTALLED' });
  }


  log('');
  log('=== 逐点采样 ===');
  const report = [];
  for (const fam of families) {
    const { rows, drops } = sampleFamily(fam);
    const dist = TIERS.map((t) => t + '=' + rows.filter((r) => r.tier === t).length).join(' ');
    const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? Math.round(s[Math.floor((s.length - 1) / 2)] * 10) / 10 : null; };
    report.push({
      family: fam.name, own: !!fam.own, missing: fam.missing || '', sampled: fam.points.length, usable: rows.length,
      // 撒点几何进产物：高度不同＝步距不同＝命中的层不同，没有这行读数，档位分布不可复算（也是"高度够不够"的判据入口）
      geom: (fam.points && fam.points.geom) || null,
      drops, tiers: TIERS.reduce((m, t) => Object.assign(m, { [t]: rows.filter((r) => r.tier === t).length }), {}),
      msMedian: med(rows.map((r) => r.ms)), msMax: rows.length ? Math.max(...rows.map((r) => r.ms)) : null,
      urlHit: rows.filter((r) => r.plate && r.plate.url).length,
      docHit: rows.filter((r) => r.plate && r.plate.docs > 0).length,
      plateMsMedian: med(rows.map((r) => (r.plate || {}).ms || 0)),
      fields: FIELDS.map((f) => ({ field: f, n: rows.filter((r) => r.fields.indexOf(f) >= 0).length, total: rows.length })).filter((x) => x.n > 0),
      fieldsEmpty: FIELDS.filter((f) => !rows.some((r) => r.fields.indexOf(f) >= 0)),
      inv: invChecked(fam),
      rows,
    });
    log('  ' + fam.name.padEnd(14) + '采 ' + fam.points.length + ' 归属丢 ' + drops.notOwner + ' 报错 ' + drops.error +
      ' 可用 ' + rows.length + ' | ' + dist + ' | 中位 ' + report[report.length - 1].msMedian + 'ms | 门牌 url ' +
      report[report.length - 1].urlHit + ' docs ' + report[report.length - 1].docHit +
      (drops.lastForeign ? ' | 丢的现场：' + drops.lastForeign : '') +
      (fam.points.geom ? ' | 几何 ' + fam.points.geom.cols + '×' + fam.points.geom.rows + ' 步距 ' +
        fam.points.geom.stepX + '×' + fam.points.geom.stepY + ' 窗 ' + fam.points.geom.rect.w + '×' + fam.points.geom.rect.h : ''));
  }
  runCleanup();

  log('');
  log('=== 4×4 族×档位矩阵（占比，分母＝该族可用样本）===');
  log('  ' + '族'.padEnd(16) + TIERS.map((t) => t.padStart(12)).join('') + '   样本  url%  docs%');
  report.forEach((r) => {
    // 分母 0 不能折算成 0%：那会把"这条腿根本没跑起来"谎报成"跑通了但一个都没命中"（R2-3 首跑就是靠这个坑骗过我的）。
    const cells = TIERS.map((t) => (r.usable ? (100 * r.tiers[t] / r.usable).toFixed(0) + '%' : '没测到').padStart(12));
    const pc = (n) => (r.usable ? Math.round((100 * n) / r.usable) + '%' : '没测到');
    log('  ' + r.family.padEnd(16) + cells.join('') + String(r.usable).padStart(6) + pc(r.urlHit).padStart(7) + pc(r.docHit).padStart(7));
  });
  const starved = report.filter((r) => !r.usable);
  if (starved.length) log('  ⚠ 这些族一条可用样本都没有（＝量腿坏了或目标起不来，不是命中率为 0）：' + starved.map((r) => r.family).join('，'));
  log('');
  log('=== 每族真实可用字段清单（像素路＝探针 vocabulary）===');
  report.forEach((r) => {
    log('  ' + r.family + '（' + r.usable + '/' + r.sampled + ' 可用' + (r.missing ? '，' + r.missing : '') + '）');
    log('    有值：' + (r.fields.map((f) => f.field + (f.n === r.usable ? '' : '(' + f.n + ')')).join(' ') || '无'));
    log('    恒空：' + (r.fieldsEmpty.join(' ') || '无'));
  });
  log('');
  log('=== 每族 UIA 身份字段普查（句柄路 FindAll 真子孙，不靠像素）===');
  report.forEach((r) => {
    const wrap = r.inv || {};
    const v = wrap.first || {};
    if (v.error || !v.paired) {
      log('  ' + r.family + '：没测到（' + (v.error || '配对 0，元素 UIA3=' + (v.elems3 || 0) + ' UIA2=' + (v.elems2 || 0)) +
        (wrap.second ? '；同参数复扫第二遍 UIA3=' + (wrap.second.elems3 || 0) + ' UIA2=' + (wrap.second.elems2 || 0) + ' 配对 ' + (wrap.second.paired || 0) : '') + '）');
      if (wrap.second) log('    二次复扫元素数' + (wrap.stable ? '一致（＝稳定量，不是树在动）' : '不一致（＝这扇窗的树本来在动，API 层差异读不出来）'));
      return;
    }
    const same = v.fields.filter((f) => f.r3 !== f.r2);
    log('  ' + r.family + ' 元素 UIA3=' + v.elems3 + ' UIA2=' + v.elems2 + ' 配对=' + v.paired +
      ' 仅UIA3=' + (v.only3 || 0) + ' 仅UIA2=' + (v.only2 || 0) + ' 一致率=' + v.agreement);
    log('    有值(率)：' + v.fields.filter((f) => f.r2 > 0).map((f) => f.field + '@' + Math.round(f.r2 * 100) + '%').join(' '));
    log('    恒空：' + (v.fields.filter((f) => f.r2 === 0).map((f) => f.field).join(' ') || '无'));
    log('    UIA3 vs UIA2 不等的字段：' + (same.length ? same.map((f) => f.field + ' ' + f.r2 + '→' + f.r3).join(' ') : '无（逐字段完全相同）'));
  });
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), report }, null, 1) + '\n');
  log('  明细：' + path.join(OUT, 'result.json'));
  log('  边界：探针本身只读 UIA 字段，"可用字段"说的是现役 UIA2 层；UIA3 层的差在 R2-1；' +
    '外来族未记原文（隐私闸），字段有无值仍可比；Capy 那条只借它自然在最顶的像素，抬顶会动用户的程序所以禁掉了。');
}

try { main(); } catch (e) { log('R24: ERROR ' + e.message); process.exitCode = 2; } finally { runCleanup(); }
