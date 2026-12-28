'use strict';
// 活体实验共用的起手式：起一个我自己拥有的沙箱窗、把 Win32 位置/尺寸/标题改掉（模拟用户拖窗），
// 以及"按部位取样本 + 归属校验"。归属校验是硬要求：本机桌面有常驻置顶窗（实测 Capy、我自己的会话窗会反复抢顶），
// 点空一次就会把别人的元素当成靶子，整批统计作废。
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { runProbe, toTarget, normalizeProbe, loadProbeSchema } = require('../picker/pick.cjs');
const { validate } = require('../core/validate.cjs');
const { buildAnchors } = require('../core/annotation.cjs');

const ROOT = path.join(__dirname, '..');
const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const FORM = path.join(ROOT, 'tests', 'fixtures', 'sandbox-form.ps1');

function wait(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

// 靶窗压在用户屏幕上就是打扰（团长 2026-12-28：「用好了之后把它关掉，要不然它一直影响我」）。
// 所以收窗不靠习惯：起窗要显式 DMK_LIVE=1、每个活体子进程登记在册、退出或收到信号统一收，
// 并把父 PID 传给靶窗——node 被 SIGKILL 时 exit 钩子根本不跑，只有靶窗自己盯着父进程才关得掉。
const LIVE = new Map();
function releaseAll() {
  for (const close of Array.from(LIVE.values())) { try { close(); } catch (e) { /* already gone */ } }
  LIVE.clear();
}
process.on('exit', releaseAll);
['SIGINT', 'SIGTERM', 'SIGHUP'].forEach(function (sig) {
  process.on(sig, function () { releaseAll(); process.exit(130); });
});

// 内联 Add-Type 一旦编译失败，PS 只打错误、退出码照样 0（本轮实测：MemberDefinition 里用 \" 转义
// 直接截断字符串，raise/moveTo/resizeTo/setTitle 全成了空转）。所以每条内联腿末尾钉一个哨兵串，
// 缺了就抛——把「守卫没干活」变成响的，而不是让日志把矛头指向邻居抢顶。
const SWEEP_PS = path.join(ROOT, 'tests', 'fixtures', 'sweep-stale-fixtures.ps1');

// 开跑前收掉"上一轮崩了没清"的我方靶窗。不这样做，下一轮会把那只窗读成「邻居抢顶」——run13 泄漏给
// run14、run17 的 Chromium/VS Code 丢点现场又出现同一个 powershell 窗，都是这一类假环境归因。
// 只按命令行匹配 DeskMark\tests\fixtures\ 且默认 15 分钟以上（正在跑的轮次到不了这个数），
// 脚本自己也排除自己。CIM 偶发返回空，那时报 ok:false，不报"没有残留"。
function sweepStale(opts) {
  const o = opts || {};
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SWEEP_PS,
    '-OlderThanMin', String(o.olderThanMin == null ? 15 : o.olderThanMin)];
  if (o.report) args.push('-Report');
  const r = cp.spawnSync(PS, args, { encoding: 'utf8', timeout: 90000 });
  let j = null;
  try { j = JSON.parse(String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop()); } catch (e) { /* below */ }
  if (!j) return { ok: false, error: 'E_SWEEP_UNPARSEABLE rc=' + String(r.status) + ' ' + String(r.stderr || '').slice(0, 90), rows: [] };
  return j;
}

const WIN32_OK = 'DMK_WIN32_OK';
function win32(code, ms) {
  const full = 'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);[DllImport("user32.dll")] public static extern bool SetWindowText(IntPtr h, string t);[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);\' -Name U32 -Namespace Dmk | Out-Null; ' + code;
  const r = cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    full + '; Write-Output ' + WIN32_OK], { encoding: 'utf8', timeout: ms || 45000 });
  if (String(r.stdout || '').indexOf(WIN32_OK) < 0) {
    const err = String(r.stderr || '').split(/\r?\n/).filter(Boolean)[0] || 'no-stderr';
    throw new Error('E_WIN32_DEAD_LEG rc=' + String(r.status) + ' ' + err.slice(0, 160));
  }
  return r;
}

// 扰动到底有没有生效，必须现读窗口矩形自证。上一版"放大 15% 指纹没变"其实是标志位写错、窗根本没变大。
// 判据代码放独立 .ps1（内联 -Command 里 C# 的引号转义在 JS 字符串里必翻车，实测报 SyntaxError）
const RECT_PS = path.join(ROOT, 'tests', 'fixtures', 'win-rect.ps1');
function winRect(handle) {
  const r = cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RECT_PS, '-Handle', String(handle)],
    { encoding: 'utf8', timeout: 60000 });
  return String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
}

// HWND_TOPMOST = -1；SWP_NOSIZE|SWP_SHOWWINDOW = 0x1|0x40；带上 0x2 才允许改位置
// 第二次 HWND_TOP(0) 不是冗余：窗已在顶带时第一次调用不会把它挪到带首（见 keepTop 同处说明）。
function raise(handle) {
  win32('[void][Dmk.U32]::SetWindowPos([IntPtr]' + handle + ', [IntPtr]-1, 0,0,0,0, 0x0043)'
    + '; [void][Dmk.U32]::SetWindowPos([IntPtr]' + handle + ', [IntPtr]0, 0,0,0,0, 0x0043)');
}
// SW_RESTORE=9。浏览器族的窗从后台进程拉起来常常直接就是最小化的（实测 Edge 起窗后 1–2s 自最小化，
// GetWindowRect 读 −32000,−32000 199x34 哨兵）。任何"按尺寸筛窗"的挑法都会把这种真窗当成"没有窗"，
// 于是整族被判取不到——那是量法坏了。只用于我自己 spawn 的进程，不碰用户的程序。
function restore(handle) { win32('[void][Dmk.U32]::ShowWindow([IntPtr]' + handle + ', 9)'); }
function moveTo(handle, x, y) { win32('[void][Dmk.U32]::SetWindowPos([IntPtr]' + handle + ', [IntPtr]-1, ' + x + ',' + y + ',0,0, 0x0041)'); }
// 上一版这里误用 0x0043（带 SWP_NOSIZE），放大那条其实什么都没改，"指纹没变"是自证空转。
// 只改尺寸＝SWP_NOMOVE(0x2)|SWP_SHOWWINDOW(0x40)
function resizeTo(handle, w, h) { win32('[void][Dmk.U32]::SetWindowPos([IntPtr]' + handle + ', [IntPtr]-1, 0,0,' + w + ',' + h + ', 0x0042)'); }
function setTitle(handle, title) { win32('[Dmk.U32]::SetWindowText([IntPtr]' + handle + ', "' + String(title).replace(/["`$\\]/g, '') + '")'); }

// 续顶器：一个 PowerShell 进程每 250ms 把靶窗抬一次，跑满 ms 自己退，node 侧 stop() 可提前收。
// 每轮往 var/out/keep-<hwnd>.beat 写一次心跳，用于丢读数时把"邻居抢顶"和"我的守卫死了"分开记账。
// 为什么需要它——本机有常驻应用（实测 Capy）会反复抢回最顶，而一次探针要 ~4s（PowerShell 冷起＋内联 C# 编译）。
// 抬一次撑不过这个空档，整批像素点就被判"不归属"（r26 run1 就是这样 15/15 全丢）。
// 只作用于我自己 spawn 的靶窗，不碰团长正在用的程序；读数因此回答的是「靶窗真在最顶时这一族能到哪个档」。
function beatFile(handle) { return path.join(ROOT, 'var', 'out', 'keep-' + String(handle).replace(/[^0-9]/g, '') + '.beat'); }

// 心跳年龄（ms）：丢读数时用它分账——心跳新鲜＝邻居真把顶抢走了（多半是团长那阵在用屏幕），
// 心跳发 stale/没文件＝我自己的续顶器死了，那这批丢点算在我头上，不许写成"环境未净"。
function keeperAge(handle) {
  try { return Date.now() - fs.statSync(beatFile(handle)).mtimeMs; } catch (e) { return -1; }
}

function keepTop(handle, ms) {
  const span = Math.max(2000, Math.min(Number(ms) || 30000, 600000));
  const bf = beatFile(handle);
  // 两次调用，不是一次。对"已经在顶带里"的窗再发 HWND_TOPMOST 不会把它挪到带首，
  // 于是同样钉顶的邻居什么都不用做就一直赢（r26 run8：15 点丢 13，每行仍读 WS_EX_TOPMOST=8）。
  // HWND_TOP(0) 才是在当前带内重排到最前。这条与 tests/probe-batch.ps1 的抬顶保持一致。
  const code = '$h=[IntPtr]' + String(handle).replace(/[^0-9]/g, '') + '; $end=(Get-Date).AddMilliseconds(' + span + '); $pp=' + process.pid + ';'
    + 'while ((Get-Date) -lt $end) { if (-not (Get-Process -Id $pp -ErrorAction SilentlyContinue)) { break }; [void][Dmk.U32]::ShowWindow($h, 9); [void][Dmk.U32]::SetWindowPos($h, [IntPtr]-1, 0,0,0,0, 0x0043);'
    + '[void][Dmk.U32]::SetWindowPos($h, [IntPtr]0, 0,0,0,0, 0x0043);'
    + 'Set-Content -LiteralPath \'' + bf + '\' -Value (Get-Date).Ticks -Encoding ascii; Start-Sleep -Milliseconds 250 }';
  const child = cp.spawn(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);\' -Name U32 -Namespace Dmk | Out-Null; ' + code],
    { stdio: 'ignore', windowsHide: true });
  let stopped = false;
  const stop = function () {
    if (stopped) return;
    stopped = true;
    try { child.kill(); } catch (e) { /* gone */ }
    try { fs.rmSync(bf, { force: true }); } catch (e) { /* gone */ }
  };
  // 续顶器比靶窗更扰民（它会反复把窗抢到最顶），所以同样登记在册：父进程一退出就停。
  const lkey = { keeper: String(handle) };
  LIVE.set(lkey, stop);
  child.on('exit', function () { LIVE.delete(lkey); });
  // PS 端 Add-Type 一旦失败，整个 while 会当场终止＝续顶器其实没在抬。留个探针给调用方自证，
  // 免得"环境未净"的读数被误归因到别人抢顶（这是我上一轮把量法错算成环境错的同款坑）。
  stop.alive = () => !stopped && child.exitCode === null;
  stop.code = () => child.exitCode;
  stop.pid = () => child.pid;
  return stop;
}

// 活体腿的窗一律有上限：自杀时间夹到 3 分钟，跑完/卡住/被杀都收得掉，不会挂在用户屏幕上等下一轮。
const MAX_LIFE_MS = 180000;

function spawnForm(opts) {
  const o = opts || {};
  if (process.env.DMK_LIVE !== '1') {
    throw new Error('E_LIVE_GATE 起靶窗会压在用户屏幕上，需显式设 DMK_LIVE=1 才允许（跑完自动收）');
  }
  const life = Math.min(Number(o.timeoutMs) || 120000, MAX_LIFE_MS);
  const outDir = o.outDir || path.join(ROOT, 'var', 'out', 'anchor');
  fs.mkdirSync(outDir, { recursive: true });
  const done = path.join(outDir, (o.name || 'w') + '.done.flag');
  fs.rmSync(done, { force: true });
  const cmd = path.join(outDir, (o.name || 'w') + '.cmd');
  fs.rmSync(cmd, { force: true });
  const infoFile = path.join(outDir, (o.name || 'w') + '.form.json');
  fs.writeFileSync(infoFile, '');
  const log = fs.openSync(infoFile, 'w');
  const extra = [].concat(o.deep ? ['-Deep'] : []).concat(o.anchor ? ['-Anchor'] : []);
  // o.form 让同一套起手式能跑别的族（wpf-form.ps1 给 R2 的真 AutomationId 阵营，sandbox-form.ps1 是 WinForms）
  const formScript = o.form || FORM;
  const child = cp.spawn(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', formScript,
    '-DoneFile', done, '-CmdFile', cmd, '-TimeoutMs', String(life), '-ParentPid', String(process.pid),
    '-Left', String(o.left == null ? 420 : o.left), '-Top', String(o.top == null ? 340 : o.top),
    '-Width', String(o.width || 600), '-Height', String(o.height || 300),
    '-Title', String(o.title || 'DeskMark sandbox'), '-RaiseMs', String(o.raiseMs || 150)].concat(extra),
  { stdio: ['ignore', log, 'ignore'] });
  const rec = { child, log, done, cmd, infoFile, name: o.name || 'w', life };
  LIVE.set(rec, function () { killForm(rec); });
  let info = null;
  const t0 = Date.now();
  while (!info && Date.now() - t0 < 30000) {
    const line = fs.readFileSync(infoFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).pop();
    if (line && line.charAt(0) === '{') info = JSON.parse(line);
    else wait(200);
  }
  if (!info) {
    killForm(rec);
    throw new Error('E_FORM_TIMEOUT ' + rec.name);
  }
  return { info, rec };
}

// 扰动必须真发生才算数：写命令文件 → 等 fixture 应用后重报一份 rects（seq 变大）。
// 起因：上一版用外部 SetWindowPos 挪窗，实测窗口矩形纹丝不动，"挪窗后身份仍稳/已变"全是空转读数。
function command(W, text, ms) {
  const prev = Number(W.info.seq || 0);
  fs.writeFileSync(W.rec.cmd, text + '\n', 'utf8');
  const t0 = Date.now();
  const limit = ms || 15000;
  while (Date.now() - t0 < limit) {
    const line = fs.readFileSync(W.rec.infoFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).pop();
    if (line && line.charAt(0) === '{') {
      const next = JSON.parse(line);
      if (Number(next.seq || 0) > prev) {
        if (next.error) throw new Error('E_FORM_CMD ' + next.error);
        W.info = next;
        return next;
      }
    }
    wait(150);
  }
  throw new Error('E_FORM_CMD_SILENT ' + W.rec.name + ' 「' + text + '」没等到新 rects');
}

function killForm(rec) {
  LIVE.delete(rec);
  try { fs.writeFileSync(rec.done, '1'); } catch (_e) { /* dir gone */ }
  wait(350);
  try { rec.child.kill(); } catch (_e) { /* already out */ }
  try { fs.closeSync(rec.log); } catch (_e) { /* closed */ }
}

// ---- 外来窗（我自己 spawn 的进程）的找窗与采样 ----------------------------------------------------
// 三条实测教训，都是这一轮付的代价：
//  * 别按标题找窗。记事本在 Win11 是单实例，`notepad.exe <file>` 会把标签塞进用户已经开着的进程；
//    Chromium 一族同一标题常有双帧窗。按 PID 枚举才认得准"这是我起的那个"。
//  * 拿矩形必须来自 DPI-aware 进程。非 aware 进程返回的是虚拟像素（÷1.25），和探针的物理像素混用，
//    会把一个正确置顶的窗读成"抢不到归属"。top-zorder.ps1 现在自己调 SetProcessDPIAware。
//  * 抬一次不算抬。本机 Capy（Electron）近全屏且会自己抢顶，抬完要连抬即测。
const ZORDER_PS = path.join(ROOT, 'tests', 'fixtures', 'top-zorder.ps1');

function winsByPid(pid, outDir) {
  const dir = outDir || path.join(ROOT, 'var', 'out');
  fs.mkdirSync(dir, { recursive: true });
  const of = path.join(dir, 'z-' + pid + '.json');
  fs.rmSync(of, { force: true });
  cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ZORDER_PS,
    '-PidFilter', String(pid), '-OutFile', of], { encoding: 'utf8', timeout: 90000 });
  if (!fs.existsSync(of)) return [];
  try { return JSON.parse(fs.readFileSync(of, 'utf8').replace(/^\uFEFF/, '')).windows || []; } catch (_e) { return []; }
}

// 等到我自己的进程真有一扇可见窗（含 rect），最多 ms；返回最像主窗的那扇（面积最大的可见顶层窗）。
function waitMyWindow(pid, ms, outDir) {
  const t0 = Date.now();
  let best = null;
  while (Date.now() - t0 < (ms || 20000)) {
    const all = winsByPid(pid, outDir);
    const ws = all.filter((w) => !w.cloaked && w.w > 60 && w.h > 60);
    if (ws.length) {
      ws.sort((a, b) => (b.w * b.h) - (a.w * a.h));
      best = ws[0];
      break;
    }
    // 尺寸筛掉不等于"没窗"：最小化的窗读 −32000 哨兵。还原它，再进下一轮扫描。
    const mini = all.filter((w) => Number(w.x) <= -32000)[0];
    if (mini) { console.log('  pid ' + pid + ' 的窗起在最小化态（hwnd=' + mini.hwnd + '）→ SW_RESTORE 后重扫'); restore(mini.hwnd); }
    wait(700);
  }
  return best;
}


// 这个像素现在归谁：探针是唯一能说清 z 序结果的人，别的推断都只是猜测。
function ownerAt(x, y) {
  try {
    const t = toTarget(runProbe({ x, y }));
    const a = t.app || {};
    return { pid: a.pid, proc: a.process, framework: a.framework, rootHwnd: a.rootHwnd, target: t };
  } catch (e) { return { error: String(e.message).slice(0, 120) }; }
}

// 在 rect 上撒 cols×rows 个格点，只保留"归属＝我要的那个 pid"的点；其余如实计入 dropped/foreign。
// 形状换成"一次 PS 会话批量热读"（同 probeBatch）：一次冷探针 4.1s，本机邻居应用（实测 Capy/Qoder）
// 在这个空档里足够把顶带抢回去——run15 的 Electron 族「采 10 归属丢 20」大半是这条腿自己慢出来的。
// o.raise === false 保留原语义：别人的常驻程序一次都不抬，只借它此刻自然在最顶的像素。
function ownedPoints(rect, count, pid, opts) {
  const o = opts || {};
  const cols = o.cols || 4;
  const rows = Math.ceil(count / cols);
  const all = [];
  for (let i = 0; i < count; i += 1) {
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    all.push({
      label: 'g' + cx + cy,
      x: rect.x + Math.round(((cx + 0.5) / cols) * rect.w),
      y: rect.y + Math.round(((cy + 0.5) / rows) * rect.h),
    });
  }
  const raisable = o.raise !== false;
  const hot = [];
  // 每点最终状态只有一个：ok（归属＝我要的 pid）／foreign（归属＝别人）／err（探针没回话）。
  // 补采轮覆盖上一轮的状态，不重复计数——否则"丢了 30 点"里有一半是同一格的两次尝试。
  const sweep = (list, round) => {
    const b = probeBatch(list, {
      hwnd: raisable ? (o.hwnd || 0) : 0, aware: true, restore: raisable, dir: o.dir,
      tag: (o.tag || 'grid') + '-' + String(pid) + '-r' + round, timeout: o.timeout || 300000,
    });
    if (b.error) {
      list.forEach((p) => { p.st = 'err'; });
      console.log('  批量腿报错（整批记 err，不当作"这一族取不到"）：' + b.error);
      return 0;
    }
    let sum = 0;
    list.forEach((p, i) => {
      const row = b.rows[i] || {};
      sum += Number(row.ms) || 0;
      const a = (row.target && row.target.app) || {};
      p.owner = a.process || '';
      if (row.error || a.pid === undefined || a.pid === null) p.st = 'err';
      else if (String(a.pid) !== String(pid)) p.st = 'foreign';
      else p.st = 'ok';
    });
    return Math.round(sum / Math.max(1, list.length));
  };
  hot.push(sweep(all, 1));
  const again = all.filter((p) => p.st !== 'ok');
  if (again.length) hot.push(sweep(again, 2));
  const dropped = {
    notOwner: all.filter((p) => p.st === 'foreign').length,
    error: all.filter((p) => p.st === 'err').length,
  };
  const pts = all.filter((p) => p.st === 'ok').map((p) => ({ label: p.label, x: p.x, y: p.y, owner: p.owner }));
  // 几何必须随点一起进账：步距＝rect.h/rows，而 rect 含非客户区。同一族两次跑高度不同，
  // 步距就不同、命中的层也不同——没有这份读数，档位分布是不可复算的。
  pts.geom = { cols, rows, stepX: Math.round(rect.w / cols), stepY: Math.round(rect.h / rows), rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h } };
  const med = hot.filter((x) => x).sort((a, b) => a - b)[Math.floor(hot.filter((x) => x).length / 2)] || 0;
  if (dropped.notOwner || dropped.error) {
    console.log('  格点丢弃：不归属 ' + dropped.notOwner + '，探针报错 ' + dropped.error + '（含补采一轮后仍剩）'
      + (med ? '，热读中位 ' + med + 'ms' : ''));
  }
  return pts;
}


// 撒点之前的 3 格预检。本机常驻应用会反复抢顶，而一次取点要 ~4s（PowerShell 冷起＋内联 C# 编译），
// 撞车时整批像素读数会全丢。与其烧几分钟换一堆空转，不如早退，并把"现在是谁占着"如实报出来——
// 这是环境问题，绝不能被汇总成"这一族命中 0%"。
function preflight(rect, pid, hwnd, opts) {
  const o = opts || {};
  const k = o.n || 3;
  const pts = [];
  for (let i = 0; i < k; i += 1) {
    pts.push({ label: 'g' + i, x: rect.x + Math.round(((i + 0.5) / k) * rect.w), y: rect.y + Math.round(rect.h / 2) });
  }
  let owned = 0;
  let foreign = null;
  let errored = 0;
  const mine = (g) => (pid !== undefined && pid !== null && String(g.pid) === String(pid)) || String(g.rootHwnd) === String(hwnd);
  const ownerOf = (row) => {
    const a = (row.target && row.target.app) || {};
    return { pid: a.pid, proc: a.process, rootHwnd: a.rootHwnd };
  };
  // 能抬的窗（＝我自己起的靶窗）一律走批量热读腿。上一版这里每点做一次冷探针（4.1s），抬顶与读数
  // 之间空 4 秒，本机邻居应用在这 4 秒里足够抢回顶带——run15 的 wpf/chromium「0/3 格归我（占着的
  // 是 Capy）」一半是这条量腿自己慢出来的。判据没变：仍按探针回传的 pid/rootHwnd 逐点验归属。
  if (o.raise !== false) {
    pts.forEach((p) => { p.expectRoot = hwnd || 0; });
    const b = probeBatch(pts, {
      hwnd: hwnd || 0, aware: true, restore: true, dir: o.dir,
      timeout: o.timeout || 180000, tag: o.tag || ('pre-' + String(hwnd || pid || 'x')),
    });
    if (b.error) return { owned: 0, checked: k, foreign: null, error: b.error };
    let sum = 0;
    b.rows.forEach((row) => {
      sum += Number(row.ms) || 0;
      if (row.error) { errored += 1; return; }
      const got = ownerOf(row);
      if (mine(got)) owned += 1;
      else if (!foreign) foreign = got;
    });
    return { owned, checked: b.rows.length, foreign, errored, hotMs: Math.round(sum / Math.max(1, b.rows.length)) };
  }
  // 不许抬的族（用户正在用的程序）：一次都不动它的窗口，逐点冷探针，慢就慢在自证上。
  for (const p of pts) {
    const got = ownerAt(p.x, p.y);
    if (mine(got)) owned += 1;
    else if (!foreign && !got.error) foreign = { pid: got.pid, proc: got.proc, rootHwnd: got.rootHwnd };
  }
  return { owned, checked: k, foreign };
}


// 整批采样期间占住最顶：外面套一次，里面每次取样就不用再各起一个 PowerShell 只为抬一次窗。
// fn 抛错也必须收掉续顶进程，否则留下一个每 250ms 抢顶的孤儿＝用户桌面上凭空多一只粘人的窗。
// 续顶器若中途退出（PS 侧报错），整批"归属验不过"就该记在我头上，不是记在邻居抢顶。
function withTop(handle, ms, fn) {
  const stop = keepTop(handle, ms);
  try {
    return fn();
  } finally {
    const alive = stop.alive();
    stop();
    if (!alive) console.log('  ⚠ 续顶器已退出（code=' + stop.code() + '）——本批丢读数归因＝量腿坏了，不是邻居抢顶');
  }
}

const BATCH_PS = path.join(ROOT, 'tests', 'probe-batch.ps1');

// 一批点在同一个 PowerShell 会话里连采（tests/probe-batch.ps1 逐点调现役 picker/uia-probe.ps1）。
// 为什么必须换成这条腿：单点 4.1s 里 4.0s 是"起进程＋现编 C#"，本机邻居应用每隔一会儿就把最顶抢回去，
// 4s 空档必输（r26 run4/run5：续顶心跳 182–228ms 新鲜，照判"不归我"）。热读一降，竞态自己消失。
// 判据不变：拿到的仍是同一份 deskmark.probe/2，照走 normalizeProbe → validate → toTarget → buildAnchors。
function probeBatch(points, opts) {
  const o = opts || {};
  const dir = o.dir || path.join(ROOT, 'var', 'out');
  fs.mkdirSync(dir, { recursive: true });
  const tag = o.tag || String(Date.now().toString(36)) + Math.random().toString(36).slice(2, 6);
  const pf = path.join(dir, 'pb-' + tag + '.in.json');
  const of = path.join(dir, 'pb-' + tag + '.out.json');
  fs.writeFileSync(pf, JSON.stringify((points || []).map((p) => ({
    label: p.label || '', x: Math.round(p.x), y: Math.round(p.y), expectRoot: p.expectRoot ? Math.round(p.expectRoot) : 0,
  }))), 'utf8');
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', BATCH_PS, '-PointsFile', pf, '-OutFile', of];
  if (o.hwnd) args.push('-RaiseHwnd', String(o.hwnd));
  if (o.gapMs != null) args.push('-RaiseGapMs', String(o.gapMs));
  if (o.aware) args.push('-Aware');
  if (o.restore) args.push('-Restore');
  const r = cp.spawnSync(PS, args, { encoding: 'utf8', windowsHide: true, timeout: o.timeout || 180000, maxBuffer: 16 * 1024 * 1024 });
  let rows;
  try {
    rows = JSON.parse(fs.readFileSync(of, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    rows = null;
  }
  if (!Array.isArray(rows)) rows = rows ? [rows] : [];
  if (!rows.length) {
    const errLine = String(r.stderr || '').split(/\r?\n/).filter((l) => l.indexOf('E_') >= 0)[0] || '';
    return { error: 'E_BATCH_NO_ROWS rc=' + String(r.status) + (errLine ? ' ' + errLine.trim().slice(0, 140) : '') };
  }
  const schema = loadProbeSchema();
  return {
    rows: rows.map((row) => {
      if (row.error || !row.json) return { label: row.label, ms: Number(row.ms) || 0, error: String(row.error || 'E_EMPTY').slice(0, 120) };
      let raw;
      try { raw = normalizeProbe(JSON.parse(row.json)); } catch (e) { return { label: row.label, ms: Number(row.ms) || 0, error: 'E_JSON ' + String(e.message).slice(0, 90) }; }
      const v = validate(schema, raw);
      if (!v.ok) return { label: row.label, ms: Number(row.ms) || 0, error: 'E_SCHEMA ' + v.errors.slice(0, 2).join(' | ').slice(0, 120) };
      const target = toTarget(raw);
      return {
        label: row.label, ms: Number(row.ms) || 0, raw, target, anchors: buildAnchors(target),
        raiseOk: row.raiseOk === undefined ? null : !!row.raiseOk, topBit: Number(row.topBit || 0),
        winState: row.winState === undefined ? '' : String(row.winState),
        wasMin: row.wasMin === undefined ? null : !!row.wasMin,
      };
    }),
  };
}

function rectOfPart(info, id) {
  const p = (info.parts || []).filter((x) => x.id === id)[0];
  return p && p.rect ? p.rect : (info.window || info.target);
}

// 采一个部位：归属对不上就重升顶重试，最多 tries 次；全失败返回 null（宁可少一条读数，不要一条假读数）。
// 丢读数时必须说清是"探针报错"还是"这一点此刻归别人"——前者是量腿坏了，后者是环境没净，
// 两种都不能被汇总成"这一族可达率为 0"。现场记在 miss（单线程，采样之间覆盖即可当）。
const miss = { foreign: null, error: '' };
function sample(info, id, opts) {
  const o = opts || {};
  const base = rectOfPart(info, id || 'panel');
  const off = o.offset || { dx: 0, dy: 0 };
  const r = { x: base.x + off.dx, y: base.y + off.dy, w: base.w, h: base.h };
  const stop = o.keep ? keepTop(info.handle, (o.keepMs || 20000) + (o.tries || 5) * 12000) : null;
  miss.foreign = null; miss.error = '';
  try {
    for (let i = 0; i < (o.tries || 5); i += 1) {
      if (!stop && o.raise !== false) raise(info.handle);
      wait(320);
      let target = null;
      try {
        target = toTarget(runProbe({ x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) }));
      } catch (e) {
        miss.error = String(e.message).slice(0, 90);
        wait(600);
        continue;
      }
      const a = target.app || {};
      if (String(a.rootHwnd || '') === String(info.handle)) {
        return { owned: true, target, anchors: buildAnchors(target), at: r, partId: id || 'panel', probeTries: i + 1 };
      }
      miss.foreign = { pid: a.pid, proc: a.process, rootHwnd: a.rootHwnd };
      wait(500);
    }
  } finally { if (stop) stop(); }
  return null;
}

function fp(s) { return String((s.anchors || {}).fingerprint || '').replace('sha1:', '').slice(0, 12); }
function pathOf(s) { return ((s.anchors.parts || {}).structurePath || ''); }
function nameOf(s) { return String(((s.target.element || {}).name || '')).slice(0, 20); }
function ctOf(s) { return String((s.target.element || {}).controlType || ''); }

module.exports = { wait, spawnForm, sweepStale, killForm, releaseAll, command, sample, fp, pathOf, nameOf, ctOf, raise, moveTo, resizeTo, setTitle, winRect, winsByPid, waitMyWindow, restore, ownerAt, ownedPoints, preflight, keepTop, withTop, keeperAge, probeBatch, miss, ROOT, PS, FORM };
