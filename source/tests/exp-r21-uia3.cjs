'use strict';
// R2-1 UIA3 COM vs UIA2 managed: same process, same target, four app families.
// 判据（Gemini 原话）：有效属性多 ≥20pp 或 响应快 ≥40% = 活；四族全都 <5pp = 死。
// "有效属性"在字段层量化：每族统计 15 个身份字段的"填上真值"比率（非空、非 0/False、非调用报错），
// 再取族内均值。这个换算是我替他原话补的操作化定义，读数里写明白。
// 反造假闸门：同一字段两个 API 必须对得上。族内一致率 <50% 说明我的 IUIAutomation 槽位映射写错了
//（槽位不是抄来的，是 tests/uia-tlb.ps1 从本机 typelib 现读的），该族判"不可测"，不许拿它当 UIA3 的证据。
// 两条取数路各自跑：point＝屏幕像素（现役 picker 的真实入口），handle＝ElementFromHandle（与 z 序无关）。
// 本机 Capy 近全屏会抢像素，外来窗只有 point 路抬得动才算测到；抬不动时 handle 路仍给覆盖率与耗时对比。
// 复算：node tests/exp-r21-uia3.cjs   （约 4-6 分钟，起我自己的 WPF/WinForms 窗、一台独立临时 profile 的 Edge、
// 一个我自己起的 charmap；不碰用户已经开着的任何窗口）
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');
const { runProbe, toTarget } = require('../picker/pick.cjs');

const PS = H.PS;
const LEG = path.join(H.ROOT, 'tests', 'uia3-com.ps1');
const FIX_WPF = path.join(H.ROOT, 'tests', 'fixtures', 'wpf-form.ps1');
const FIX_WS = path.join(H.ROOT, 'tests', 'fixtures', 'sandbox-form.ps1');
const EDGE = '<路径> Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CHARMAP = '<windir>\\System32\\charmap.exe';
const OUT = path.join(H.ROOT, 'var', 'out', 'r21');
const ROUNDS = Number(process.env.R21_ROUNDS || 5);
const PTS_PER_FAMILY = Number(process.env.R21_POINTS || 12);
const WALK_CAP = Number(process.env.R21_WALK || 40);
const FIELDS = ['name', 'automationId', 'className', 'frameworkId', 'controlType', 'helpText', 'itemStatus',
  'itemType', 'localizedControlType', 'acceleratorKey', 'isEnabled', 'isOffscreen', 'nativeWindowHandle', 'processId', 'runtimeId'];

function log(...a) { console.log(a.join(' ')); }
function readJson(f) {
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return { parseError: e.message }; }
}
function ownPoints(info, handle, ids, family) {
  const pts = [];
  const fb = [];
  let blocked = 0;
  for (const id of ids) {
    const p = (info.parts || []).filter((x) => x.id === id)[0];
    if (!p || !p.rect) continue;
    // 连续 3 个部位六次都抬不动，就是环境在抢像素而不是我在挑点——后面的别再白等，直接记句柄路。
    if (blocked >= 3) { fb.push({ label: id, family, hwnd: String(handle) }); continue; }
    let ok = false;
    // Capy（常驻 Electron，近全屏）会间歇性抢走整片像素：抢到的那段时间里 6 次抬顶全失败，
    // 过一会儿又全对。所以这里给到 6 次；仍失败就退化成句柄行——"这块像素今天测不到"要如实记，
    // 不能把别人的窗口当成我的靶子。
    for (let t = 0; t < 6 && !ok; t += 1) {
      H.raise(handle);
      H.wait(180);
      try {
        const tt = toTarget(runProbe({ x: p.rect.x + Math.round(p.rect.w / 2), y: p.rect.y + Math.round(p.rect.h / 2), expectRoot: handle }));
        ok = String(((tt.app || {}).rootHwnd) || '') === String(handle);
      } catch (e) { ok = false; }
    }
    const x = p.rect.x + Math.round(p.rect.w / 2);
    const y = p.rect.y + Math.round(p.rect.h / 2);
    if (!ok) { blocked += 1; fb.push({ label: id, family, hwnd: String(handle) }); continue; }
    blocked = 0;
    pts.push({ label: id, family, x, y });
  }
  return { pts, fb };
}
function runLeg(points, tag, sub, walk) {
  const pf = path.join(OUT, 'points-' + tag + '.json');
  const of = path.join(OUT, 'out-' + tag + '.json');
  fs.writeFileSync(pf, JSON.stringify(points, null, 1));
  const cmd = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LEG,
    '-InFile', pf, '-OutFile', of, '-Rounds', String(ROUNDS)];
  if (walk) cmd.push('-Walk', String(walk), '-WalkScope', '4');
  else cmd.push('-Subtree', String(sub == null ? 2 : sub));
  const r = cp.spawnSync(PS, cmd, { encoding: 'utf8', timeout: 240000 });
  const j = readJson(of);
  if (!j) {
    return { tag, error: 'rc=' + r.status + ' ' + String(r.stderr || '').replace(/\s+/g, ' ').slice(0, 300) };
  }
  j.tag = tag;
  return j;
}
function walkFieldPp(rows) {
  // 逐字段填充率（分母＝配对成功的元素数），只用 walk 腿：一条窗柄就能摊出几十条真元素，
  // 样本量够 Gemini 要的"~40 个真实元素"，而且不靠谁压着谁的像素。
  const per = {};
  rows.forEach((r) => {
    const w = (r.walk || {}).fill;
    if (!w) return;
    Object.keys(w).forEach((k) => {
      per[k] = per[k] || { uia3: 0, uia2: 0, n: 0 };
      per[k].uia3 += Number(w[k].uia3) || 0;
      per[k].uia2 += Number(w[k].uia2) || 0;
      per[k].n += 1;
    });
  });
  return per;
}
function walkVerdict(j) {
  const s = (j.summary || {}).walk || {};
  const rows = (j.rows || []).filter((r) => r.walk);
  const e3 = rows.reduce((a, r) => a + (Number(r.walk.uia3) || 0), 0);
  const e2 = rows.reduce((a, r) => a + (Number(r.walk.uia2) || 0), 0);
  const keys = Object.keys(s.fill || {});
  const pp = keys.map((k) => (s.fill[k].r3 - s.fill[k].r2) * 100);
  return {
    legs: rows.length, elems3: e3, elems2: e2, paired: s.paired, pairFail: s.pairFail,
    perElem3: s.perElem3, perElem2: s.perElem2,
    meanFieldPp: keys.length ? Math.round((pp.reduce((a, b) => a + b, 0) / keys.length) * 1000) / 10 : null,
    nodeDiffRows: rows.filter((r) => String(r.walk.uia3) !== String(r.walk.uia2)).length,
  };
}
function fillRate(rows, api, field) {
  const used = api === 3 ? 'uia3' : 'uia2';
  const rs = rows.filter((r) => r[used]);
  if (!rs.length) return null;
  const good = rs.filter((r) => {
    const v = String((r[used] || {})[field] == null ? '' : (r[used] || {})[field]);
    return v !== '' && v !== '0' && v !== 'False' && v.charAt(0) !== '!';
  }).length;
  return { n: rs.length, rate: good / rs.length };
}
function legVerdict(j) {
  const s = j.summary;
  // walk 腿用"每条真元素"的口径（分母＝配对成功的子孙元素），point/handle 腿用"每个采样点"的口径。
  // 把两种口径混在一格里报，就是拿 28 个元素的覆盖率去冒充 1 个帧元素的覆盖率。
  const w = (s.walk && s.walk.paired) ? s.walk : null;
  const f3 = w ? w.perElem3 : s.validAttrs.uia3_per_point;
  const f2 = w ? w.perElem2 : s.validAttrs.uia2_per_point;
  const m3 = s.entryMs.uia3_first_median;
  const m2 = s.entryMs.uia2_first_median;
  const perField = w
    ? Object.keys(w.fill || {}).map((k) => w.fill[k].r3 - w.fill[k].r2)
    : FIELDS.map((f) => {
        const x = fillRate(j.rows, 3, f);
        const y = fillRate(j.rows, 2, f);
        return x && y ? x.rate - y.rate : 0;
      });
  return {
    tag: j.tag, name: j.name, mode: w ? 'walk' : ((j.rows.filter((r) => r.mode)[0] || {}).mode || ''),
    measured: w ? w.paired : s.measured, agreement: s.agreement.rate, unusable: s.unusable,
    nodes: w ? w.elems3 + '/' + w.elems2 : null, pairFail: w ? w.pairFail : null,
    sub: s.subtree || null,
    meanFieldPp: Math.round((perField.reduce((a, b) => a + b, 0) / perField.length) * 1000) / 10,
    perPointDelta: Math.round((f3 - f2) * 100) / 100, f3, f2, m3, m2,
    speedUpPct: m2 > 0 ? Math.round(((m2 - m3) / m2) * 1000) / 10 : null,
  };
}

function runFamily(f, results) {
  f.handlePts = (f.fb || []).concat(f.handle ? [{ label: 'frame', family: f.name, hwnd: String(f.handle) }] : []);
  if (f.fb && f.fb.length) log('  ' + f.name + '：' + f.fb.length + ' 个部位像素被抢，退到句柄路');
  if (f.points && f.points.length) {
    const j = runLeg(f.points, f.tag + '-pt');
    j.name = f.name + ' ·point';
    results.push(j);
    log('  ' + j.name + ' n=' + (j.summary || {}).measured + ' 一致率=' + ((j.summary || {}).agreement || {}).rate +
      ' 有效字段/点 3=' + ((j.summary || {}).validAttrs || {}).uia3_per_point + ' 2=' + ((j.summary || {}).validAttrs || {}).uia2_per_point +
      ' 入口中位 3=' + ((j.summary || {}).entryMs || {}).uia3_first_median + 'ms 2=' + ((j.summary || {}).entryMs || {}).uia2_first_median + 'ms' +
      ' 子树 3更多=' + (((j.summary || {}).subtree || {}).uia3_more || 0) + ' 2更多=' + (((j.summary || {}).subtree || {}).uia2_more || 0) +
      ' UIA2遍历报错=' + (((j.summary || {}).subtree || {}).uia2_err == null ? '-' : (j.summary || {}).subtree.uia2_err) +
      (j.error ? ' 腿失败 ' + j.error : ''));
  } else {
    log('  ' + f.name + ' 没有可归属的像素点（' + (f.missing || 'E_NO_OWNED_PIXEL') + '）—— point 路判"没测到"');
  }
  if (f.handlePts.length) {
    const j = runLeg(f.handlePts, f.tag + '-hd');
    j.name = f.name + ' ·handle';
    results.push(j);
    log('  ' + j.name + ' n=' + (j.summary || {}).measured + ' 一致率=' + ((j.summary || {}).agreement || {}).rate +
      ' 有效字段 3=' + ((j.summary || {}).validAttrs || {}).uia3_per_point + ' 2=' + ((j.summary || {}).validAttrs || {}).uia2_per_point +
      ' 入口中位 3=' + ((j.summary || {}).entryMs || {}).uia3_first_median + 'ms 2=' + ((j.summary || {}).entryMs || {}).uia2_first_median + 'ms' +
      ' 子树(第一行) 3=' + (((j.rows || [])[0] || {}).sub || {}).uia3 + ' 2=' + (((j.rows || [])[0] || {}).sub || {}).uia2 + (j.error ? ' 腿失败 ' + j.error : ''));
  }
  if (f.handle) {
    const j = runLeg([{ label: 'walk', family: f.name, hwnd: String(f.handle) }], f.tag + '-wk', null, WALK_CAP);
    j.name = f.name + ' ·walk';
    results.push(j);
    const w = (j.summary || {}).walk || {};
    log('  ' + j.name + ' 子孙元素 UIA3=' + w.elems3 + ' UIA2=' + w.elems2 + ' 配对=' + w.paired + ' 配不上=' + w.pairFail +
      ' 每元素有效字段 3=' + w.perElem3 + ' 2=' + w.perElem2 + (j.error ? ' 腿失败 ' + j.error : ''));
  }
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  // tlb.json 是"槽位不是抄的"的那份证据，留在同目录里，所以清只清本腿的产物。
  fs.readdirSync(OUT).forEach((f) => { if (/^(points-|out-|wf\.|wp\.|z-|edge-profile-|page-|result\.)/.test(f)) fs.rmSync(path.join(OUT, f), { recursive: true, force: true }); });
  const results = [];

  // 分两段跑，不是偷懒：我自己的靶窗是"每 150ms 重assert 置顶"的 topmost 窗，
  // 上一版先把 charmap 的像素点排到后面采，结果我那两扇窗把 charmap 整片盖住，10 个点全判"不归属"。
  // 自建段跑完立刻收窗，外来段才拿得到干净的像素。
  log('=== 第一段：自建靶窗（WinForms + WPF）===');
  const wf = H.spawnForm({ outDir: OUT, form: FIX_WS, name: 'wf', left: 120, top: 120, width: 600, height: 360, title: 'r21 winforms', timeoutMs: 600000 });
  const wp = H.spawnForm({ outDir: OUT, form: FIX_WPF, name: 'wp', left: 880, top: 120, width: 780, height: 700, title: 'r21 wpf', timeoutMs: 600000 });
  log('  WinForms handle=' + wf.info.handle + '  WPF handle=' + wp.info.handle + ' parts=' + (wp.info.parts || []).length + ' skipped="' + wp.info.skipped + '"');
  const ownWf = ownPoints(wf.info, wf.info.handle, ['panel', 'btn', 'edit', 'row', 'dup0', 'dup1', 'dup2', 'dup3', 'dup4', 'label'], 'WinForms');
  const ownWp = ownPoints(wp.info, wp.info.handle, ['btn', 'edit', 'label', 'panel', 'row', 'check', 'combo', 'list', 'fileA', 'fileB', 'dup0', 'dup1', 'dup2', 'dup3', 'dup4'], 'WPF');
  runFamily({ tag: 'winforms', name: 'WinForms（自绘 fixture）', handle: wf.info.handle, points: ownWf.pts, fb: ownWf.fb }, results);
  runFamily({ tag: 'wpf', name: 'WPF（真 AutomationId）', handle: wp.info.handle, points: ownWp.pts, fb: ownWp.fb }, results);
  H.killForm(wf.rec);
  H.killForm(wp.rec);

  log('=== 第二段：外来窗（charmap Win32 + 独立临时 profile 的 Edge）===');
  // Win11 记事本是单实例：spawn 会把标签塞进用户已经开着的 notepad 进程，既脏又动他的窗口，所以换 charmap。
  const cm = cp.spawn(CHARMAP, [], { stdio: 'ignore', detached: true });
  cm.unref();
  const cmWin = H.waitMyWindow(cm.pid, 25000, OUT);
  const cmFamily = cmWin
    ? { tag: 'win32', name: 'Win32 原生（charmap）', handle: cmWin.hwnd, points: H.ownedPoints(cmWin, PTS_PER_FAMILY, cm.pid, { hwnd: cmWin.hwnd, cols: 3 }).map((p) => Object.assign(p, { family: 'Win32' })) }
    : { tag: 'win32', name: 'Win32 原生（charmap）', missing: 'E_CHARMAP_WINDOW_NOT_FOUND', points: [] };
  runFamily(cmFamily, results);
  try { cp.spawnSync('taskkill', ['/PID', String(cm.pid), '/T', '/F'], { stdio: 'ignore', timeout: 60000 }); } catch (e) { /* gone */ }

  if (!fs.existsSync(EDGE)) {
    log('  找不到 ' + EDGE);
    runFamily({ tag: 'chromium', name: 'Chromium（Edge）', missing: 'E_EDGE_NOT_FOUND', points: [] }, results);
  } else {
    const n = Date.now().toString(36);
    const profile = path.join(OUT, 'edge-profile-' + n);
    const page = path.join(OUT, 'page-' + n + '.html');
    fs.writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>DeskMarkR21-' + n + '</title>' +
      '<body style="margin:0"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:24px">' +
      Array.from({ length: 16 }, (_, i) => '<button id="b' + i + '" style="height:64px">cell ' + i + '</button>').join('') +
      '</div></body>');
    const child = cp.spawn(EDGE, ['--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
      '--disable-sync', '--window-size=900,600', '--window-position=600,100', 'file:///' + page.replace(/\\/g, '/')], { stdio: 'ignore', detached: true });
    child.unref();
    const win = H.waitMyWindow(child.pid, 30000, OUT);
    log('  edge pid=' + child.pid + (win ? ' hwnd=' + win.hwnd + ' rect=' + win.x + ',' + win.y + ' ' + win.w + 'x' + win.h : ' 起窗失败'));
    runFamily(win
      ? { tag: 'chromium', name: 'Chromium（Edge）', handle: win.hwnd, points: H.ownedPoints(win, PTS_PER_FAMILY, child.pid, { hwnd: win.hwnd, cols: 4 }).map((p) => Object.assign(p, { family: 'Chromium' })) }
      : { tag: 'chromium', name: 'Chromium（Edge）', missing: 'E_EDGE_WINDOW_NOT_FOUND', points: [] }, results);
    try { cp.spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 60000 }); } catch (e) { /* gone */ }
  }

  log('');
  const usable = results.filter((r) => r.summary && !r.error && !r.summary.unusable && r.summary.measured > 0);
  log('=== 逐字段填充率对照（只取一致率合格的腿）===');
  log('  （每格＝UIA3/UIA2 填充率，pp 差写在括号里）');
  log('  ' + 'field'.padEnd(21) + usable.map((r) => String(r.tag).padStart(16)).join(''));
  FIELDS.forEach((field) => {
    const cells = usable.map((r) => {
      // walk 腿的格读它自己的逐字段累计（分母＝配对元素数），不许拿"帧元素那一条"冒充整族
      const wf = (((r.summary || {}).walk || {}).fill || {})[field];
      if (wf) {
        const d = Math.round((wf.r3 - wf.r2) * 1000) / 10;
        return (wf.r3.toFixed(2) + '/' + wf.r2.toFixed(2) + '(' + (d >= 0 ? '+' : '') + d + ')').padStart(16);
      }
      const a = fillRate(r.rows, 3, field);
      const b = fillRate(r.rows, 2, field);
      if (!a || !b) return ''.padStart(16);
      const d = Math.round((a.rate - b.rate) * 1000) / 10;
      return (a.rate.toFixed(2) + '/' + b.rate.toFixed(2) + '(' + (d >= 0 ? '+' : '') + d + ')').padStart(16);
    });
    log('  ' + field.padEnd(21) + cells.join(''));
  });

  log('');
  log('=== 判据结论 ===');
  const deltas = usable.map(legVerdict);
  deltas.forEach((d) => log('  ' + String(d.name).padEnd(30) + d.mode.padEnd(7) + 'n=' + String(d.measured).padStart(2) +
    (d.nodes ? ' 元素 ' + d.nodes + '（配不上 ' + d.pairFail + '）' : '') +
    ' 字段填充率差=' + (d.meanFieldPp >= 0 ? '+' : '') + d.meanFieldPp + 'pp' +
    ' 每' + (d.nodes ? '元素' : '点') + '有效字段 ' + d.f3 + '/' + d.f2 +
    ' 入口耗时 UIA3=' + d.m3 + 'ms vs UIA2=' + d.m2 + 'ms → ' + (d.speedUpPct === null ? 'n/a' : (d.speedUpPct >= 0 ? '快 ' : '慢 ') + Math.abs(d.speedUpPct) + '%') +
    (d.sub ? ' 子树行数=' + ((d.sub || {}).rows || 0) + ' 3更多=' + ((d.sub || {}).uia3_more || 0) + ' 2更多=' + ((d.sub || {}).uia2_more || 0) : '')));
  // 一族三条路（point / handle / walk）各答各的问题：属性覆盖率看 walk（样本最大且不吃像素），
  // 节点粒度看 walk 的元素数与 point/handle 的子树行数，入口耗时看同进程内的交替测量。
  // 判据取"该族最有利的那条腿"，这是给假说的最优待遇，不是我替它挑数据。
  const byTag = {};
  deltas.forEach((d) => { const k = d.tag.replace(/-(pt|hd|wk)$/, ''); (byTag[k] = byTag[k] || []).push(d); });
  const famBest = [];
  Object.keys(byTag).forEach((k) => {
    const g = byTag[k];
    const byAttr = g.slice().sort((a, b) => b.meanFieldPp - a.meanFieldPp)[0];
    const byFast = g.slice().sort((a, b) => (b.speedUpPct == null ? -999 : b.speedUpPct) - (a.speedUpPct == null ? -999 : a.speedUpPct))[0];
    byAttr.attrWinner = true;
    byFast.fastWinner = true;
    famBest.push(byAttr);
    if (byFast !== byAttr) famBest.push(byFast);
  });
  const attrWin = famBest.filter((d) => d.attrWinner && d.meanFieldPp >= 20);
  const fastWin = famBest.filter((d) => d.fastWinner && d.speedUpPct !== null && d.speedUpPct >= 40);
  const famTags = Object.keys(byTag);
  const allSmall = famTags.length >= 3 && famTags.every((t) => {
    const g = byTag[t];
    const maxPp = Math.max.apply(null, g.map((d) => Math.abs(d.meanFieldPp)));
    const maxSp = Math.max.apply(null, g.map((d) => Math.abs(d.speedUpPct == null ? 0 : d.speedUpPct)));
    return maxPp < 5 && maxSp < 5;
  });
  const walkLegs = deltas.filter((d) => d.mode === 'walk');
  const nodeSame = walkLegs.filter((d) => String(d.nodes).split('/')[0] === String(d.nodes).split('/')[1]).length;
  log('  节点粒度（walk 腿，同 scope 同 cap）：' + walkLegs.length + ' 条里 ' + nodeSame + ' 条两边元素数完全相等；' +
    walkLegs.map((d) => d.tag.replace('-wk', '') + ' ' + d.nodes).join(' | '));
  log('  活（≥1 族字段填充率高 ≥20pp，或快 ≥40%）：' + (attrWin.length || fastWin.length ? '是 —— ' +
    (attrWin.length ? '属性 ' + attrWin.map((d) => d.tag + '(+' + d.meanFieldPp + 'pp)').join(',') : '属性无') +
    (fastWin.length ? ' ／ 速度 ' + fastWin.map((d) => d.tag + '(快 ' + d.speedUpPct + '%)').join(',') : ' ／ 速度无') : '否'));
  log('  死（可测族全部 <5pp 且速度持平）：' + (allSmall ? '是' : '否') + '（pp 阈值看 walk 覆盖率，速度阈值看入口耗时）');
  log('  可测族数=' + famTags.length + '/4；没测到：' + (['winforms', 'wpf', 'chromium', 'win32'].filter((t) => !famTags.some((k) => k.indexOf(t) === 0)).join(',') || '无') +
    '；一致率不合格被剔：' + (results.filter((r) => r.summary && r.summary.unusable).map((r) => r.tag).join(',') || '无'));
  log('  边界：两 API 拿到元素后共用同一份 UIA 核心缓存，入口耗时差只反映托管封送开销，不等于整条取数链的差' +
    '（同进程内"整进程冷启动"另测：tests/exp-r21b-process.cjs）；' +
    '·point 只在像素归属验得过时才存在，·handle 与 z 序无关但取的是帧元素，·walk 只吃句柄、样本是窗内真子孙。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), rounds: ROUNDS, fields: FIELDS, families: results.map((r) => ({ tag: r.tag, name: r.name, error: r.error, summary: r.summary })), deltas, raw: results }, null, 1) + '\n');
  log('  明细：' + path.join(OUT, 'result.json'));
}

try { main(); } catch (e) { log('R21: ERROR ' + e.message); process.exitCode = 2; }
