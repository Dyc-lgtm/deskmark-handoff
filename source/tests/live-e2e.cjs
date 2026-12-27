'use strict';
// 生死线活体腿：圈一个真元素 → 装袋 → **把那个窗口关掉** → 只拿卷宗出正文（一次桌面都不碰）。
// 团长原话是"关掉这个窗口之后，拖进 Agent 窗口照样能用"，这条就是照那句话写的。
// 不进闸门清单（要真桌面），复算命令：node tests/live-e2e.cjs
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { createStore } = require('../core/store.cjs');
const { sendOne } = require('../cli/send.cjs');

const ROOT = path.join(__dirname, '..');
const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const OUT = path.join(ROOT, 'var', 'out', 'e2e');
const BOX = path.join(OUT, 'box');
const DONE = path.join(OUT, 'done.flag');
const FORM = path.join(ROOT, 'tests', 'fixtures', 'sandbox-form.ps1');
const NOTE = '这块蓝点下去没反应，应该提交表单';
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

function spawnForm() {
  fs.writeFileSync(path.join(OUT, 'form.json'), '');
  const log = fs.openSync(path.join(OUT, 'form.json'), 'w');
  const child = cp.spawn(PS, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FORM,
    '-DoneFile', DONE, '-TimeoutMs', '90000',
    '-Left', String(260 + (process.pid % 7) * 26), '-Top', String(200 + (process.pid % 5) * 22),
  ], {
    stdio: ['ignore', log, 'ignore'],
  });
  let info = null;
  const t0 = Date.now();
  while (!info && Date.now() - t0 < 25000) {
    const txt = fs.readFileSync(path.join(OUT, 'form.json'), 'utf8').trim();
    const line = txt.split(/\r?\n/).filter(Boolean).pop();
    if (line && line.charAt(0) === '{') info = JSON.parse(line);
    else wait(200);
  }
  if (!info) {
    child.kill();
    throw new Error('E_FORM_TIMEOUT: 沙箱窗口没报出坐标');
  }
  return { child, info, log };
}

function killForm(f) {
  fs.writeFileSync(DONE, '1');
  wait(700);
  try { f.child.kill(); } catch (_e) { /* already out */ }
  try { fs.closeSync(f.log); } catch (_e) { /* closed */ }
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(BOX, { recursive: true });
  const form = spawnForm();
  const cx = form.info.target.x + Math.floor(form.info.target.w / 2);
  const cy = form.info.target.y + Math.floor(form.info.target.h / 2);
  notes.push('  沙箱窗口 target=' + JSON.stringify(form.info.target) + ' 取点=' + cx + ',' + cy);

  const t0 = Date.now();
  const picked = cp.spawnSync(process.execPath, [path.join(ROOT, 'picker', 'pick.cjs'),
    '--point=' + cx + ',' + cy, '--note=' + NOTE, '--intent=fix', '--save', '--root=' + BOX], {
    encoding: 'utf8',
    timeout: 40000,
    cwd: ROOT,
  });
  const pickOut = String(picked.stdout || '');
  notes.push('  pick.cjs 冷起 + 取元素 + 装袋 = ' + (Date.now() - t0) + 'ms（exit ' + picked.status + '）');
  const dirLine = pickOut.split(/\r?\n/).find((l) => l.indexOf('已存进匣子') >= 0);
  const dir = dirLine ? dirLine.replace('已存进匣子：', '').trim() : '';
  if (!check(picked.status === 0 && dir && fs.existsSync(dir), 'pick --save 落了一条卷宗（' + (dir || '没给出目录') + '）')) {
    notes.push('  stdout: ' + pickOut.split(/\r?\n/).slice(0, 6).join(' / '));
    notes.push('  stderr: ' + String(picked.stderr || '').split(/\r?\n/)[0]);
    killForm(form);
    report();
    return;
  }

  const store = createStore({ root: BOX });
  const ids = store.listIds();
  check(ids.length === 1, '匣子里就这一条（实到 ' + ids.length + '）');
  const ann = store.read(ids[0]);
  ['annotation.json', 'annotation.md', 'source.json', 'target.png', 'context.png', 'window.png'].forEach((f) => {
    check(fs.existsSync(path.join(dir, f)), '包里躺着 ' + f);
  });
  const okShots = (ann.evidence.images || []).filter((i) => !i.failed && i.allBlack !== true);
  const byKind = {};
  (ann.evidence.images || []).forEach((i) => { byKind[i.kind] = i; });
  check(okShots.length >= 2, '真抓到了 ' + okShots.length + ' 张能用的图（' + okShots.map((i) => i.kind).join('/') + '）');
  check(okShots.every((i) => /^sha1:/.test(i.sha1 || '')), '每张图都带 sha1，接收方能证明没被换');
  const el = ann.target.element || {};
  check(/^WindowsForms10/i.test(el.className || '') && /WinForm/i.test(ann.target.app.framework || ''), 'UIA 认出了这个原生 WinForms 控件（controlType=' + el.controlType + ' class=' + el.className + '）');
  check(ann.anchors.strength !== 'exact', 'WinForms 把句柄当 AutomationId，这条不许被报成 exact（实报 ' + ann.anchors.strength + '）');
  // 探针 v2 带回来的三样：顶层窗口句柄、同级序号、由此升档的锚点强度
  check(/^\d+$/.test(String(ann.target.app.rootHwnd || '')), '卷宗存了顶层窗口句柄（现场核对据此分清"被压着"和"关了"）：' + ann.target.app.rootHwnd);
  check(Number.isFinite(el.siblingIndex) && el.siblingIndex >= 0, '同级序号进了卷宗：第 ' + el.siblingIndex + ' 个');
  check(el.siblingCount >= 2, '同级总数说明这个窗口里不止一个子控件：' + el.siblingCount);
  check(ann.anchors.strength === 'strong', '有同级序号后锚点该升到 strong（实报 ' + ann.anchors.strength + '：' + ann.anchors.reason + '）');
  check(!(ann.capture.degraded || []).some((d) => d.item === 'capture.occluded'), '自己 TopMost 的窗口在最上面，不该虚报遮挡');
  check(((byKind.window || {}).w || 0) > ((byKind.target || {}).w || 0), '整窗图截的是顶层窗口而非控件那块（' + (byKind.window || {}).w + ' > ' + (byKind.target || {}).w + '）');
  // 台账自相矛盾是 2026-12-27 活体抓到的：evidence 里躺着三张图，capture.degraded 还说"包里没有任何截图"
  check(okShots.length >= 2 && !(ann.capture.degraded || []).some((d) => String(d.item).indexOf('image.') === 0),
    '图齐了台账就不能再报缺图（实读 ' + JSON.stringify((ann.capture.degraded || []).map((d) => d.item)) + '）');
  check(/\.ps1/.test((ann.provenance.docs || [])[0] ? ann.provenance.docs[0].path : ''), '门牌从命令行挖到了来源脚本：' + JSON.stringify((ann.provenance.docs || []).slice(0, 1)));
  check(/powershell/i.test(ann.provenance.exe || ''), '门牌读到了宿主进程：' + ann.provenance.exe);
  check(!!ann.capture && ann.capture.tookMs >= 0, 'capture 段记了耗时（' + ((ann.capture || {}).tookMs) + 'ms）');
  const md = fs.readFileSync(path.join(dir, 'annotation.md'), 'utf8');
  check(md.indexOf(NOTE) >= 0, '正文带用户原话');
  check(md.indexOf(path.join(dir, 'target.png')) >= 0, '正文里的图是绝对路径，Agent 不用猜');

  // 关键一步：把现场关掉，再走发送链路。这一步之后任何"扫桌面"都必然失败。
  killForm(form);
  notes.push('  已关掉沙箱窗口（进程 ' + form.info.handle + ' 没了），接下来只准读卷宗');
  const real = { spawnSync: cp.spawnSync, execSync: cp.execSync };
  cp.spawnSync = () => {
    throw new Error('DM-007 违规：窗口关掉后发送链路又去扫桌面');
  };
  cp.execSync = cp.spawnSync;
  let out;
  try {
    out = sendOne({ id: ids[0], channel: 'file', store });
  } finally {
    cp.spawnSync = real.spawnSync;
    cp.execSync = real.execSync;
  }
  check(out.body.indexOf(NOTE) >= 0, '现场已不在，原话照样出得来');
  check(out.body.indexOf('target.png') >= 0 && out.body.indexOf(dir) >= 0, '正文把图路径带着走');
  check(out.ann.delivery.last.result === 'rendered', '回执只说"已出正文"，不吹"已送达"（实记 ' + out.ann.delivery.last.result + '）');
  check(out.elapsedMs < 1000, '窗口没了也不拖慢投递：' + out.elapsedMs + 'ms');
  report(dir);
}

function report(dir) {
  console.log('node tests/live-e2e.cjs 生死线活体读数：');
  notes.forEach((n) => console.log(n));
  failures.forEach((f) => console.log('  X ' + f));
  if (failures.length) {
    console.log('LIVE: FAIL ' + failures.length + ' 条不对' + (dir ? '，卷宗留在 ' + dir : ''));
    process.exitCode = 1;
    return;
  }
  console.log('LIVE: PASS 关掉原窗口后，这条卷宗仍能被任何 Agent 直接用（' + dir + '）');
}

try {
  main();
} catch (e) {
  console.log('LIVE: ERROR ' + e.message);
  process.exitCode = 2;
}
