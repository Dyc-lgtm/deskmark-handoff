'use strict';
// 圈选层的活体腿：真起悬浮层、真让它自己收到一组鼠标消息、真用 UIA 探一次中心点。
// 全程只 PostMessage 给自己那个窗口句柄——不注入系统输入，团长的鼠标键盘照常能用。
// 复算：node tests/live-overlay.cjs（要真桌面会话，不进闸门清单）
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { createStore } = require('../core/store.cjs');
const { runOverlay, centerOf, hintText } = require('../picker/overlay.cjs');
const { runCapture } = require('../picker/capture.cjs');
const { main } = require('../picker/pick.cjs');

const ROOT = path.join(__dirname, '..');
const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const OUT = path.join(ROOT, 'var', 'out', 'ovl');
const BOX = path.join(OUT, 'box');
const OVERLAY = path.join(ROOT, 'picker', 'overlay.ps1');
const FORM = path.join(ROOT, 'tests', 'fixtures', 'sandbox-form.ps1');
const FIND = path.join(ROOT, 'tests', 'fixtures', 'find-window.ps1');
const SCAN = path.join(ROOT, 'tests', 'fixtures', 'scan-band.ps1');
const TWOTONE = path.join(ROOT, 'tests', 'fixtures', 'mk-two-tone.ps1');
const PPNG = path.join(ROOT, 'tests', 'fixtures', 'probe-png.ps1');
const LAYER_TITLE = 'DeskMark pick layer';
const CHIP_TITLE = 'DeskMark pick hint';
const failures = [];
const notes = [];

function check(cond, msg) {
  if (cond) notes.push('  ok  ' + msg);
  else failures.push(msg);
  return cond;
}

function wait(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function psJson(file, args) {
  const r = cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file].concat(args), { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const line = String(r.stdout || '').split(/\r?\n/).filter(Boolean).pop();
  if (r.status !== 0 || !line) throw new Error('E_PS: ' + path.basename(file) + ' -> ' + String(r.stderr || '').split(/\r?\n/)[0]);
  return JSON.parse(line);
}

function layerCount() {
  return psJson(FIND, ['-Title', LAYER_TITLE]).count;
}

function spawnForm(tag, left, top) {
  const json = path.join(OUT, tag + '.json');
  const done = path.join(OUT, tag + '.done');
  fs.writeFileSync(json, '');
  fs.rmSync(done, { force: true });
  const log = fs.openSync(json, 'w');
  const child = cp.spawn(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FORM, '-DoneFile', done, '-TimeoutMs', '120000', '-Left', String(left), '-Top', String(top)], { stdio: ['ignore', log, 'ignore'] });
  let info = null;
  const t0 = Date.now();
  while (!info && Date.now() - t0 < 25000) {
    const line = fs.readFileSync(json, 'utf8').split(/\r?\n/).filter(Boolean).pop();
    if (line && line.charAt(0) === '{') info = JSON.parse(line);
    else wait(200);
  }
  if (!info) {
    child.kill();
    throw new Error('E_FORM_TIMEOUT: ' + tag);
  }
  return { child, info, done, log };
}

function killForm(f) {
  fs.writeFileSync(f.done, '1');
  wait(500);
  try { f.child.kill(); } catch (_e) { /* gone */ }
  try { fs.closeSync(f.log); } catch (_e) { /* closed */ }
}

function shot(rect, name) {
  const dir = path.join(OUT, 'shots');
  fs.mkdirSync(dir, { recursive: true });
  const cap = runCapture({ rect, outDir: dir, kinds: 'target' });
  const im = (cap.images || [])[0] || {};
  if (!im.file || im.failed) throw new Error('E_SHOT: ' + JSON.stringify(im));
  const keep = path.join(dir, name + '.png');
  fs.copyFileSync(path.join(dir, im.file), keep);
  return keep;
}

// 自己起一层、等系统真数得到它，然后收工。计时器到点它自己走，杀不掉就补一刀。
function startLayer(tag, hint) {
  const outFile = path.join(OUT, tag + '.layer.json');
  let args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', OVERLAY, '-MaxMs', '15000', '-AutoCancelMs', '9000', '-OutFile', outFile];
  if (hint) args = args.concat(['-Hint', hint]);
  const child = cp.spawn(PS, args, { stdio: 'ignore', windowsHide: true });
  let info = { count: 0, windows: [] };
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    info = layerInfo();
    if (info.count >= 1) break;
    wait(250);
  }
  return { child, info, outFile };
}

function layerInfo(title) {
  return psJson(FIND, ['-Title', title || LAYER_TITLE]);
}

// The window vanishes a few ms before the script finishes writing its reading; killing on the spot
// lost hint.layer.json (live 12-27), so wait for the file with a bounded grace before the fallback kill.
function stopLayer(h, outFile) {
  const t0 = Date.now();
  let n = layerCount();
  while (n > 0 && Date.now() - t0 < 9000) {
    wait(300);
    n = layerCount();
  }
  const t1 = Date.now();
  while (outFile && !fs.existsSync(outFile) && Date.now() - t1 < 3000) wait(150);
  try { h.child.kill(); } catch (_e) { /* gone */ }
  return n;
}

// 起一层 → 在它活着的时候取样 → 等它自己退。
// hint 那一轮还要在层活着的时候把提示条窗口本身量出来（外壳眼里的矩形 + 扩展样式），事后就量不到了。
function sampleRound(tag, panel, band, hint) {
  const l = startLayer(tag, hint);
  const win = (l.info.windows || [])[0] || {};
  const alive = layerCount() >= 1;
  const chip = alive && hint ? ((layerInfo(CHIP_TITLE).windows || [])[0] || {}) : {};
  const px = alive ? psJson(PPNG, ['-File', shot(panel, 'panel-' + tag)]) : null;
  const bandPng = alive ? shot(band, 'band-' + tag) : '';
  const ink = alive ? psJson(SCAN, ['-File', bandPng, '-Dark', '90']) : null;
  let inkChip = null;
  if (chip.hwnd) {
    const box = [String(chip.x - band.x), String(chip.y - band.y), String(chip.w), String(chip.h)];
    inkChip = psJson(SCAN, ['-File', bandPng, '-X', box[0], '-Y', box[1], '-W', box[2], '-H', box[3], '-Dark', '90']);
  }
  const left = stopLayer(l, l.outFile);
  let self = null;
  try {
    self = JSON.parse(fs.readFileSync(l.outFile, 'utf8'));
  } catch (_e) { /* 没落盘就是没落盘 */ }
  return { l, win, alive, chip, px, ink, inkChip, left, self };
}

// 探针自证：先拿一张"一半纯黑一半纯白"的图量一次，量不对就说明后面的像素判据全是空的。
// 12-27 就吃过这口：scan-band 的计数器与阈值参数只差大小写，PowerShell 视作同一个变量，阈值被计数器盖掉。
function probeSelfTest() {
  const png = path.join(OUT, 'two-tone.png');
  const gen = psJson(TWOTONE, ['-File', png, '-W', '200', '-H', '100']);
  const ink = psJson(SCAN, ['-File', png, '-Dark', '90', '-Bright', '170']);
  const ok = Math.abs(ink.total - gen.expectTotal) === 0 && Math.abs(ink.dark - gen.expectDark) <= 20 && Math.abs(ink.bright - gen.expectBright) <= 20;
  check(ok, '像素探针自己看得见（已知图 200x100 半黑半白）：dark ' + ink.dark + '/' + gen.expectDark + '，bright ' + ink.bright + '/' + gen.expectBright + '，阈值 ' + ink.darkAt + '/' + ink.brightAt);
  return ok;
}

// 这条腿管的是「层到底盖住屏幕没有」：前三条腿只看读数，读数本身可以撒谎。
// 判据一律拿别人家的眼睛——GetWindowRect（外壳眼里的窗口矩形）+ 截图像素（压暗/字画没画）。
// 有人在这几秒里真拖了一笔，层就当场收下并自关闭：那不是产品坏了，是这一轮取样作废，重来一次（有界 2 轮）。
function occlusionLeg(vs, probeSees) {
  const f = spawnForm('V', 460, 300);
  const p = f.info.target;
  const band = { x: Math.round(vs.x + vs.w / 2 - 520), y: vs.y + 36, w: 1040, h: 70 };
  const panel = { x: p.x + 20, y: p.y + 20, w: 40, h: 30 };

  // 基线必须在起层之前取：层的存在感就是"这块像素变暗了"，先拍后拍反了就没得比
  const b0 = psJson(PPNG, ['-File', shot(panel, 'panel-base')]);
  const ink0 = psJson(SCAN, ['-File', shot(band, 'band-0')]);

  let r = sampleRound('bare', panel, band, '');
  if (r.self && r.self.ok === true) {
    notes.push('  --  这一轮有人在层上真拖了一笔（层当场收下并退出 ' + JSON.stringify((r.self || {}).rect) + '）——说明它确实在最前面收得到真鼠标，但取样作废，复跑一轮');
    r = sampleRound('bare2', panel, band, '');
  }
  check(r.alive === true, '取样那一刻层还挂在屏幕上（没在取样前就被人点掉）');
  const px = r.px || {};
  const ink = r.ink || {};
  const sum = (v) => (v.avgR || 0) + (v.avgG || 0) + (v.avgB || 0);
  check(r.l.info.count >= 1, '层活着的时候系统真数得到它（' + r.l.info.count + ' 个）——不然上面那些"没留层"是空判据');
  check(r.win.visible === true, '外壳眼里这个窗口是可见的（不是建了个收得到消息的隐形层）');
  check(Math.abs(r.win.w - r.l.info.virtual.w) <= 2 && Math.abs(r.win.h - r.l.info.virtual.h) <= 2 && r.win.x === r.l.info.virtual.x && r.win.y === r.l.info.virtual.y,
    '外壳眼里的层＝整块虚拟屏 ' + r.win.w + 'x' + r.win.h + '@' + r.win.x + ',' + r.win.y + '（系统报的虚拟屏 ' + r.l.info.virtual.w + 'x' + r.l.info.virtual.h + '）');
  const drop = (b0.r - px.r) + (b0.g - px.g) + (b0.b - px.b);
  check(drop >= 40 && px.r <= b0.r && px.g <= b0.g && px.b <= b0.b,
    '层真把底下的蓝压暗了（三通道和降 ' + drop + '，32% 不透明度）：rgb ' + b0.r + ',' + b0.g + ',' + b0.b + ' → ' + px.r + ',' + px.g + ',' + px.b);
  check(sum(ink0) - sum(ink) >= 5, '带子那块也整体变暗（平均和 ' + sum(ink0) + ' → ' + sum(ink) + '）——压暗不止面板那一小圈');
  check(ink0.total === ink.total, '两次取样是同一块地方（' + ((ink.band || {}).w) + 'x' + ((ink.band || {}).h) + '），差值才可比');
  check(r.left === 0, '这一轮跑完层自己退了（还剩 ' + r.left + ' 个）');
  check(r.self && r.self.screen && r.self.screen.w === r.win.w && r.self.screen.h === r.win.h,
    '层自报的矩形与外壳量到的一致（' + JSON.stringify((r.self || {}).screen) + ' vs ' + r.win.w + 'x' + r.win.h + '）——screen 不是它想要的那块');
  check(r.self && r.self.hint === '' && !!r.self.cancelled, '不给提示语时回吐空串，且退因记成取消而不是出错：' + JSON.stringify((r.self || {}).reason));

  const r2 = sampleRound('hint', panel, band, hintText(9000));
  const chip = r2.chip || {};
  const inkChip = r2.inkChip || {};
  const area = Math.max(1, (chip.w || 0) * (chip.h || 0));
  const ex = parseInt(chip.ex || '0', 16);
  check(chip.visible === true && area >= 1000, '提示条在外壳眼里是一条真窗口：' + chip.w + 'x' + chip.h + '@' + chip.x + ',' + chip.y + ' visible=' + chip.visible);
  check(chip.x >= band.x && chip.y >= band.y && chip.x + chip.w <= band.x + band.w && chip.y + chip.h <= band.y + band.h,
    '提示条落在取样带子里（' + band.w + 'x' + band.h + '@' + band.x + ',' + band.y + '），框住它量才有意义');
  check(!!r2.self && r2.self.hintHwnd === chip.hwnd, '层自报的提示条句柄＝外壳数到的那条：' + (r2.self || {}).hintHwnd + ' vs ' + chip.hwnd);
  check(!!r2.self && r2.self.hintShown === true, '层在 Shown 里自己读回提示条可见：' + (r2.self || {}).hintShown);
  check((ex & 0x20) !== 0 && (ex & 0x08000000) !== 0,
    '提示条挂着点击穿透 + 不夺焦（GWL_EXSTYLE=' + chip.ex + '，要 WS_EX_TRANSPARENT|WS_EX_NOACTIVATE）——不然它会把从它上面起手的圈选吃掉');
  // 字要能读＝全对比度：提示条是独立的不透明窗口，白字才留得住 255。画在 32% 层上会被一起压到 ~82（实测压暗系数 x0.68）
  check(probeSees && inkChip.bright >= 300, '提示条里的白字真以全对比度画出来了（亮像素 ' + inkChip.bright + ' 个 ≥170，共 ' + area + ' 像素）');
  check(probeSees && inkChip.dark >= area * 0.5, '提示条的深色底也在（深像素 ' + inkChip.dark + '/' + area + ' ≤90）');
  check(!!r2.self && r2.self.hint === hintText(9000), '带提示语那一轮原样回吐：' + JSON.stringify((r2.self || {}).hint));
  check(layerCount() === 0, '可见性这条腿跑完也没留层');
  check(layerInfo(CHIP_TITLE).count === 0, '跑完也没留提示条窗口');
  killForm(f);
}

function main2() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(BOX, { recursive: true });

  // —— 第一条腿：默认坐标自圈，看它自己收到的框是不是我们发出去的那块
  const t0 = Date.now();
  const auto = runOverlay({ selfTest: true, maxMs: 8000 });
  const wall = Date.now() - t0;
  check(auto.ok === true, '自圈一条矩形成功：' + JSON.stringify(auto.rect) + '（含 powershell 冷起 ' + wall + 'ms）');
  check(auto.mode === 'region', '模式是圈区域');
  check(auto.rect && auto.rect.w === 221 && auto.rect.h === 181, '尺寸＝发出的两点之差加一（红框 inclusive）：' + JSON.stringify(auto.rect));
  check(auto.screen && auto.screen.w >= 800, '整屏尺寸读得到：' + auto.screen.w + 'x' + auto.screen.h);
  const sys = layerInfo();
  check(auto.screen.x === sys.virtual.x && auto.screen.y === sys.virtual.y && auto.screen.w === sys.virtual.w && auto.screen.h === sys.virtual.h,
    '层自己报的覆盖矩形＝系统眼里的虚拟屏（' + sys.virtual.w + 'x' + sys.virtual.h + '@' + sys.virtual.x + ',' + sys.virtual.y + '）');
  check(auto.scale === 1.25 || auto.scale > 0.9, '缩放自报：' + auto.scale + '（来源 ' + auto.scaleVia + '）');
  check(auto.tookMs < 4000, '悬浮层自身耗时 ' + auto.tookMs + 'ms（不含 powershell 冷起）');
  check(auto.hint === hintText(8000), '提示语过完桥原样到手，中文没在半路变形：' + JSON.stringify(auto.hint));
  check(auto.hintShown === true && Number(auto.hintHwnd) > 0, '桥把提示条的句柄与自读可见性也带回来了：hwnd ' + auto.hintHwnd + '，shown ' + auto.hintShown);
  check(layerCount() === 0, '跑完桌面上没有残留的圈选层（还压着一层就是挡住人干活）');

  // —— 第二条腿：没人操作时必须自己退，且退成"没圈"而不是"圈了个空"
  const cancel = runOverlay({ maxMs: 6000, autoCancelMs: 700 });
  check(cancel.ok === false && cancel.cancelled === true, '到点自己退，报"没圈成"：' + cancel.reason);
  check(!cancel.rect && !cancel.point, '取消时不长出矩形，也不长出一个点');
  check(cancel.tookMs >= 400 && cancel.tookMs < 5000, '退出有上界，不会一直盖着屏幕：' + cancel.tookMs + 'ms');
  check(layerCount() === 0, '取消这条腿也没有留层');

  // —— 第三条腿：先让探针自证，再验层真的盖在屏幕上、提示条真的以全对比度画出来
  const probeSees = probeSelfTest();
  occlusionLeg(auto.screen || sys.virtual, probeSees);

  // —— 第四条腿：真悬浮层 + 真 UIA 探针 + 真落盘，靶子是自己起的沙箱窗口
  const jitter = process.pid % 5;
  const f = spawnForm('S', 180 + jitter * 24, 220 + jitter * 20);
  const p = f.info.target;
  const rect = { x1: p.x - 12, y1: p.y - 12, x2: p.x + p.w + 12, y2: p.y + p.h + 12 };
  notes.push('  --  沙箱面板屏幕矩形 ' + p.x + ',' + p.y + ' ' + p.w + 'x' + p.h + ' → 圈 ' + rect.x1 + ',' + rect.y1 + ' 到 ' + rect.x2 + ',' + rect.y2);
  const store = createStore({ root: BOX });
  const ids0 = store.listIds();
  let buf = '';
  const real = process.stdout.write.bind(process.stdout);
  process.stdout.write = (s) => {
    buf += String(s);
    return true;
  };
  let ovRead = null;
  try {
    main({
      argv: ['--live', '--note=这块蓝底不该在这', '--intent=fix', '--save', '--root=' + BOX, '--noprov'],
      runOverlay: () => {
        ovRead = runOverlay({ selfTest: true, maxMs: 8000, selfRect: rect });
        return ovRead;
      },
    });
  } finally {
    process.stdout.write = real;
  }
  killForm(f);

  const added = store.listIds().filter((i) => ids0.indexOf(i) < 0);
  check(added.length === 1, '真圈一次落进匣子一条：' + added.join(','));
  if (!added.length) {
    notes.push('  输出：' + buf.split(/\r?\n/).slice(0, 4).join(' / '));
    return;
  }
  const ann = store.read(added[0]);
  check(ann.target.kind === 'region', '卷宗记的是区域圈选：' + ann.target.kind);
  const want = { x: rect.x1, y: rect.y1, w: rect.x2 - rect.x1 + 1, h: rect.y2 - rect.y1 + 1 };
  check(ann.target.region.rect.x === want.x && ann.target.region.rect.w === want.w, '存下的矩形＝圈的那块：' + JSON.stringify(ann.target.region.rect));
  check(ann.target.region.scale > 0.9, '缩放跟着进卷宗：' + ann.target.region.scale);
  check(!!ann.target.element && ann.target.element.controlType === 'Pane', '整块包住时才认中心控件：' + JSON.stringify((ann.target.element || {}).controlType));
  check(ann.anchors.strength === 'exact' || ann.anchors.strength === 'strong', '锚点强度按控件身份算：' + ann.anchors.strength);
  check(!ann.capture.degraded.some((d) => d.item === 'anchors.identity'), '锁到控件了就不该报"只能靠坐标"');
  const img = (ann.evidence.images || []).filter((i) => i.kind === 'target')[0] || {};
  check(img.w === want.w && img.h === want.h, 'target 截图截的就是圈的那块：' + img.w + 'x' + img.h);
  const c = centerOf(ann.target.region.rect);
  check(Math.abs(c.x - (p.x + Math.floor(p.w / 2))) <= 1 && Math.abs(c.y - (p.y + Math.floor(p.h / 2))) <= 1,
    '矩形中心仍指向那块面板（圈选框含边界，允许 1px 抖动）：' + c.x + ',' + c.y);
  check(layerCount() === 0, '整条链跑完桌面上没有圈选层');
  notes.push('  --  圈选到落盘 capture.tookMs=' + ann.capture.tookMs + 'ms，悬浮层自报 ' + (ovRead && ovRead.tookMs) + 'ms');
}

function report() {
  console.log('node tests/live-overlay.cjs 圈选层活体读数：');
  notes.forEach((n) => console.log(n));
  failures.forEach((f) => console.log('  X ' + f));
  if (failures.length) {
    console.log('LIVE: FAIL ' + failures.length + ' 条不对');
    process.exitCode = 1;
    return;
  }
  console.log('LIVE: PASS 圈选层自己收到的框、真 UIA 找回、落盘三件事在同一次操作里对得上');
}

try {
  main2();
} catch (e) {
  console.log('LIVE: ERROR ' + e.message);
  process.exitCode = 2;
}
report();
