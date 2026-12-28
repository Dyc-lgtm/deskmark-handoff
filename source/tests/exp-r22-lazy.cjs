'use strict';
// R2-2 Chromium/Electron 无障碍树"懒激活"：客户端首次联系（WM_GETOBJECT）之后多久才长出真子树？
// 假设（Gemini 原话口径）：Chromium 的 AXTree 在客户端首次联系之前是空壳；发出后 ≤600ms 内会长出真子树。
//   活 = T0 空壳样本里 ≥30% 在 600ms 内出现真子树；死 = 0–10%。
// 三条反造假设定：
//   1) 一次试验 = 一个全新的目标进程。浏览器激活过一次就终身带缓存，同进程里再测第二次必然"秒出"，那是自证空转。
//   2) 一次试验 = 一个全新的 PowerShell 进程（客户端侧也不带缓存）。
//   3) 对照族用我自己的 WPF 沙箱（原生 UIA provider，没有懒激活这回事）——如果对照组也"空壳"，说明是我的量法坏了。
// 量法关键：冷客户端进程自己以 20ms 步长盯 pid 的首扇可见窗，出现即联系。
//   第一版用 node 侧 findWindow（每轮另起一个 PS ≈700ms + 500ms 轮询），等把句柄递进去时"冷窗"早被浏览器画完了——
//   那测的是热身后的树。对照组 B（同一扇 WPF 走冷盯窗路）用来证明量腿确实抓得到窗口出现那一刻。
// 节点计数含根元素本身：1 = 只有根（空壳），≥3 = 至少两个后代（真子树）。
// 复算：node tests/exp-r22-lazy.cjs   （约 5-8 分钟，会起/关我自己拉的 Edge 与 VS Code 实例）
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');

const PS = H.PS;
const LEG = path.join(H.ROOT, 'tests', 'uia-lazy.ps1');
const FIX_WPF = path.join(H.ROOT, 'tests', 'fixtures', 'wpf-form.ps1');
const EDGE = '<路径> Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CODE = '<路径> VS Code\\Code.exe';
const OUT = path.join(H.ROOT, 'var', 'out', 'r22');
const DEADLINE = 600;
const EDGE_TRIALS = Number(process.env.R22_EDGE_TRIALS || 10);
const CODE_TRIALS = Number(process.env.R22_CODE_TRIALS || 6);
const WPF_TRIALS = Number(process.env.R22_WPF_TRIALS || 4);

function log(...a) { console.log(a.join(' ')); }
function jsonLine(stdout) {
  const s = String(stdout || '').trim();
  if (!s) return null;
  const line = s.split(/\r?\n/).filter(Boolean).pop();
  try { return JSON.parse(line.replace(/^﻿/, '')); } catch (e) { return null; }
}
function killTree(pid) {
  cp.spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 30000 });
  H.wait(900);
}
function measure(hwnd, label) {
  const r = cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LEG,
    '-Hwnd', String(hwnd), '-DeadlineMs', String(DEADLINE), '-Label', label],
  { encoding: 'utf8', timeout: 120000 });
  const j = jsonLine(r.stdout);
  if (!j) return { label, error: 'rc=' + r.status + ' ' + String(r.stderr || '').replace(/\s+/g, ' ').slice(0, 200) };
  return j;
}
// 量法主体：客户端 PS 进程先起来（冷客户端），盯 pid 的首扇可见窗，出现后 20ms 内就做 WM_GETOBJECT。
// 为什么必须这样：node 侧 findWindow 每轮要另起一个 PS（约 700ms），加上 500ms 轮询间隔，
// 等我把句柄递给量腿时"冷窗"早已被浏览器自己画完 —— 那测的是热身后的树，不是激活那一刻。
function measureWait(pid, label, anyWin, childClass) {
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LEG,
    '-WaitPid', String(pid), '-WaitMs', '45000', '-DeadlineMs', String(DEADLINE), '-Label', label];
  if (anyWin) args.push('-AnyWin');
  if (childClass) args.push('-ChildClass', childClass);
  const r = cp.spawnSync(PS, args, { encoding: 'utf8', timeout: 150000 });
  const j = jsonLine(r.stdout);
  if (!j) return { label, error: 'rc=' + r.status + ' ' + String(r.stderr || '').replace(/\s+/g, ' ').slice(0, 200) };
  return j;
}
function spawnRaw(exe, args, logFile) {
  const fd = fs.openSync(logFile, 'w');
  // detached:true 会让 powershell 版式立刻退出（本机实测：detach=true 时 0 字节且进程已不在），所以这里不脱离
  const child = cp.spawn(exe, args, { stdio: ['ignore', fd, fd] });
  child.on('exit', () => { try { fs.closeSync(fd); } catch (e) { /* already closed */ } });
  return child.pid;
}
function pct(n, d) { return d ? Math.round((n / d) * 1000) / 10 : null; }
function median(a) { const s = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; }

// 通用一轮：起一个全新目标进程 → 冷客户端盯窗 → 出现即量 → 杀掉自己起的进程树
function trial(opts) {
  const t0 = Date.now();
  const child = cp.spawn(opts.exe, opts.args, { stdio: 'ignore', detached: true });
  child.unref();
  const m = measureWait(child.pid, opts.label, opts.anyWin, opts.childClass);
  m.pid = child.pid;
  m.to_measure_ms = Date.now() - t0;
  if (opts.after) opts.after();
  killTree(child.pid);
  return m;
}

function summarize(tag, name, rows, expect) {
  const ok = rows.filter((r) => !r.error);
  const shell = ok.filter((r) => Number(r.t0_nodes) < 3);
  const nullFirst = ok.filter((r) => r.first_child_at_call === false);
  // "内容先于页面标题到位"必须拿**帧窗**标题判。子窗那条腿读的是渲染子窗自己的题（"Chrome Legacy Window"），
  // 拿它判会永远为真——那是量错对象，不是发现。
  const frameTitle = (r) => String(r.child_class ? (r.parent_title_at_contact || '') : (r.title_at_contact || ''));
  const preTitle = expect ? ok.filter((r) => Number(r.t0_buttons) >= expect.minButtons &&
    frameTitle(r).indexOf(expect.title) < 0) : [];
  const revived = shell.filter((r) => Number.isFinite(Number(r.first_3_ms)) && Number(r.first_3_ms) <= DEADLINE);
  const lat = shell.map((r) => Number(r.first_3_ms)).filter((x) => Number.isFinite(x));
  log('');
  log('【' + name + '】可用试验 ' + ok.length + '/' + rows.length);
  rows.forEach((r, i) => {
    if (r.error) { log('  #' + (i + 1) + ' 失败：' + r.error); return; }
    log('  #' + (i + 1) + ' getobject=' + (r.getobject ? (r.getobject.answered ? '应答' : '不应答') + '/' + r.getobject.ms + 'ms' : '跳过') +
      ' FromHandle=' + r.root_call_ms + 'ms 首探子=' + r.first_call_ms + 'ms/' + (r.first_child_at_call ? '有' : '空') +
      ' T0节点=' + r.t0_nodes + ' T0@' + r.t0_ms + 'ms' +
      ' 内容(按钮/文档/编辑/深)=' + r.t0_buttons + '/' + r.t0_docs + '/' + r.t0_edit + '/' + r.t0_depth +
      ' 稳定节点=' + r.final_nodes + '（稳定按钮=' + r.final_buttons + '）' +
      ' 联系窗题=' + JSON.stringify(String(r.title_at_contact || '').slice(0, 26)) +
      ' 帧窗题=' + JSON.stringify(frameTitle(r).slice(0, 26)) +
      ' ≥3节点@' + (r.first_3_ms == null ? '已到' : r.first_3_ms + 'ms') +
      ' meta=' + String(r.t0_meta).slice(0, 44));
  });
  const medBtn = median(ok.map((r) => Number(r.t0_buttons)));
  const pr = (v, n, d) => (d ? v + '%（' + n + '/' + d + '）' : '无样本（分母 0）');
  log('  首探即空=' + pr(pct(nullFirst.length, ok.length), nullFirst.length, ok.length) + '；' +
    'T0 空壳率=' + pr(pct(shell.length, ok.length), shell.length, ok.length) + '；' +
    'T0 里就见到页面按钮的中位数=' + (medBtn == null ? 'n/a' : medBtn) + '；' +
    (expect ? '内容先于帧窗标题到位=' + preTitle.length + '/' + ok.length + '；' : '') +
    '空壳里 ≤' + DEADLINE + 'ms 长出真子树=' + pr(pct(revived.length, shell.length), revived.length, shell.length) + '；' +
    '激活耗时中位=' + (median(lat) == null ? 'n/a' : median(lat) + 'ms'));
  return {
    tag, name, trials: rows.length, usable: ok.length, shell: shell.length, nullFirst: nullFirst.length,
    preTitle: expect ? preTitle.length : null,
    revived: revived.length, rate: pct(revived.length, shell.length), lat: median(lat),
    firstCallMed: median(ok.map((r) => Number(r.first_call_ms))), rootCallMed: median(ok.map((r) => Number(r.root_call_ms))),
    t0ButtonMed: medBtn,
    firstError: (rows.filter((r) => r.error)[0] || {}).error || '',
  };
}

function main() {
  // Wipe, always: a reused --user-data-dir would hand Edge a warm profile and silently fake a "fast
  // activation" reading, so single-arm re-measures must still start from empty profile dirs.
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const results = [];

  log('=== 对照组 A：我方 WPF 沙箱（句柄路，原生 provider，理应 T0 就有子树）===');
  const wpfRows = [];
  for (let i = 0; i < WPF_TRIALS; i += 1) {
    const W = H.spawnForm({ outDir: OUT, form: FIX_WPF, name: 'r22wpf' + i, timeoutMs: 120000, title: 'r22 wpf ' + i, left: 880, top: 140, width: 700, height: 500 });
    wpfRows.push(measure(W.info.handle, 'wpf#' + (i + 1)));
    H.killForm(W.rec);
    H.wait(600);
  }
  results.push(summarize('wpf', 'WPF（对照·句柄路）', wpfRows));

  log('');
  log('=== 对照组 B：同一扇 WPF 走"冷客户端盯窗"路（证明量腿抓得到窗口出现那一刻，不是晚到才看到树）===');
  const wpfCold = [];
  for (let i = 0; i < WPF_TRIALS; i += 1) {
    const pid = spawnRaw(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FIX_WPF,
      '-TimeoutMs', '60000', '-Title', 'r22 cold ' + i, '-RaiseMs', '0', '-Left', '880', '-Top', '140'],
    path.join(OUT, 'wpf-cold-' + i + '.log'));
    const m = measureWait(pid, 'wpfcold#' + (i + 1));
    m.pid = pid;
    wpfCold.push(m);
    killTree(pid);
  }
  results.push(summarize('wpfcold', 'WPF（对照·冷盯窗）', wpfCold));

  log('');
  // 两条门一起跑：title 门＝等窗口有标题（Chromium 要到文档 commit 之后才有标题，所以这一路测的是"页面已就位"）；
  // any 门＝窗口一出现就联系（真正的冷窗）。只有两门对比才说明"没观察到空壳"是产品事实还是我的门太晚。
  function browserArm(o) {
    const rows = [];
    for (let i = 0; i < o.trials; i += 1) {
      const dir = path.join(OUT, o.pfx + '-' + o.gate + '-' + i);
      rows.push(trial({
        label: o.short + '#' + (i + 1) + '-' + o.gate, exe: o.exe, args: o.mkArgs(dir, i),
        anyWin: o.gate !== 'title', childClass: o.gate === 'child' ? o.childClass : '',
      }));
      H.wait(500);
    }
    const gateName = o.gate === 'any' ? '门=窗口一出现' : (o.gate === 'child' ? '门=内容区子HWND(' + o.childClass + ')' : '门=等标题');
    return summarize(o.tag + '-' + o.gate, o.name + '（' + gateName + '）', rows, o.expect);
  }

  log('=== Chromium（Edge，独立临时 profile，绝不碰用户窗口）===');
  if (!fs.existsSync(EDGE)) {
    log('  找不到 Edge —— 本族判"没测到"');
    results.push({ tag: 'chromium', name: 'Edge', error: 'E_EDGE_NOT_FOUND' });
  } else {
    const title = 'R22 lazy probe';
    fs.writeFileSync(path.join(OUT, 'page.html'), '<!doctype html><meta charset="utf-8"><title>' + title + '</title>' +
      '<body style="margin:0"><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:24px">' +
      Array.from({ length: 16 }, (_, i) => '<button id="b' + i + '" style="height:64px">cell ' + i + '</button>').join('') + '</div></body>');
    const url = 'file:///' + path.join(OUT, 'page.html').replace(/\\/g, '/');
    const expect = { title, minButtons: 8 };
    // R22_ARMS=title,any,child picks which gates to run, so one arm can be re-measured without
    // re-running (and re-timing) the others.
    const arms = (process.env.R22_ARMS || 'title,any,child').split(',').map((x) => x.trim()).filter(Boolean);
    const mk = (profile) => ['--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-sync',
      '--window-size=1000,700', '--window-position=1180,140', url];
    const pushArm = (o) => { if (arms.indexOf(o.gate) >= 0) results.push(browserArm(o)); else log('  跳过门 ' + o.gate + '（R22_ARMS）'); };
    pushArm({ tag: 'chromium', name: 'Edge/Chromium', short: 'edge', exe: EDGE, pfx: 'edge-profile', trials: EDGE_TRIALS, gate: 'title', mkArgs: mk, expect });
    pushArm({ tag: 'chromium', name: 'Edge/Chromium', short: 'edge', exe: EDGE, pfx: 'edge-any-profile', trials: EDGE_TRIALS, gate: 'any', mkArgs: mk, expect });
    // 第三条门：照对方原文「向内容区 HWND 发 WM_GETOBJECT」。Chromium 的网页可访问性挂在渲染子窗
    // Chrome_RenderWidgetHostHWND 上，不是外壳帧窗 —— 只测帧窗会把对方说的那扇窗漏掉。
    pushArm({ tag: 'chromium', name: 'Edge/Chromium', short: 'edgech', exe: EDGE, pfx: 'edge-ch-profile', trials: EDGE_TRIALS,
      gate: 'child', childClass: 'Chrome_RenderWidgetHostHWND', mkArgs: mk, expect });
  }

  log('');
  log('=== Electron（VS Code，独立 --user-data-dir）===');
  const running = cp.spawnSync(PS, ['-NoProfile', '-Command', "Get-Process Code -ErrorAction SilentlyContinue | Measure-Object | Select-Object -ExpandProperty Count"],
    { encoding: 'utf8', timeout: 60000 });
  const codeBusy = parseInt(String(running.stdout || '').trim(), 10) > 0;
  if (!fs.existsSync(CODE)) {
    log('  没装 VS Code（' + CODE + '）—— 本族判"没测到"');
    results.push({ tag: 'electron', name: 'VS Code(Electron)', error: 'E_CODE_NOT_FOUND' });
  } else if (codeBusy) {
    log('  你本机已有 Code.exe 在跑，再起实例会和你正在用的那条混在一起 —— 本族判"没测到"（不碰你的窗口）');
    results.push({ tag: 'electron', name: 'VS Code(Electron)', error: 'E_CODE_ALREADY_RUNNING' });
  } else {
    const mk = (udd, i) => ['--new-window', '--user-data-dir=' + udd, '--extensions-dir=' + udd + '-ext', '--disable-extensions', path.join(OUT)];
    results.push(browserArm({ tag: 'electron', name: 'VS Code/Electron', short: 'code', exe: CODE, pfx: 'code-profile', trials: CODE_TRIALS, gate: 'title', mkArgs: mk }));
    results.push(browserArm({ tag: 'electron', name: 'VS Code/Electron', short: 'code', exe: CODE, pfx: 'code-any-profile', trials: CODE_TRIALS, gate: 'any', mkArgs: mk }));
  }

  log('');
  log('=== 判据结论 ===');
  results.forEach((r) => {
    if (r.error) { log('  ' + r.name + '：没测到（' + r.error + '）'); return; }
    if (!r.usable) { log('  ' + r.name + '：没测到 —— ' + r.trials + ' 次试验全失败，一条可用读数都没有（首因：' + String(r.firstError).slice(0, 150) + '）'); return; }
    let verdict;
    if (!r.shell && !r.nullFirst) verdict = '前提不成立：' + r.usable + ' 条可用样本里，握手后第一次探子 0 条为空、T0 也 0 条是空壳（首探中位 ' + (r.firstCallMed == null ? 'n/a' : r.firstCallMed + 'ms') + '）——懒激活在这台机器上以"空壳"形态观察不到，不能按"死"计';
    else if (!r.shell) verdict = '前提部分成立：T0 无空壳，但首探为空 ' + r.nullFirst + '/' + r.usable + '（先空后长，只是快过量法窗口）';
    else if (r.rate >= 30) verdict = '活（空壳→真子树 ' + r.rate + '% ≥30%）';
    else if (r.rate <= 10) verdict = '死（' + r.rate + '% ≤10%）';
    else verdict = '中间态（' + r.rate + '%，落在 11–29%）';
    log('  ' + r.name + '：' + verdict + '；激活中位耗时=' + (r.lat == null ? 'n/a' : r.lat + 'ms') +
      '；首探中位=' + (r.firstCallMed == null ? 'n/a' : r.firstCallMed + 'ms') +
      ' 握手→首探总开销中位=' + (r.rootCallMed == null ? 'n/a' : (r.rootCallMed + r.firstCallMed) + 'ms') +
      '；T0 见到页面按钮中位=' + (r.t0ButtonMed == null ? 'n/a' : r.t0ButtonMed) +
      (r.preTitle == null ? '' : '；内容先于页面标题到位=' + r.preTitle + '/' + r.usable));
  });
  log('  边界：节点数含根元素本身（1=空壳，≥3=真子树），上限 400 封顶；本量法走的是现役探针同一套 UIA2 客户端，' +
    '所以读数回答的是"我们的代码看见什么"，不是"浏览器内部有没有建树"。' +
    '冷盯窗腿在窗口出现后 ≤20ms 发起首次联系，若"首探即有子"，两种解释分不开：树本来就建好了，或建树成本发生在 FromHandle/GetFirstChild 这次调用内部（同步按需）——看 root_call_ms/first_call_ms 有没有吃掉几百毫秒来判哪一类。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), deadlineMs: DEADLINE, results }, null, 1) + '\n');
  log('  明细：' + path.join(OUT, 'result.json'));
}

try { main(); } catch (e) { log('R22: ERROR ' + e.message + '\n' + String(e.stack || '').split('\n').slice(0, 4).join('\n')); process.exitCode = 2; }
