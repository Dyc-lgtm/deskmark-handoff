'use strict';
// F-003 的活体反例：同一个程序再开一个窗口压住目标，核对必须报「被压着」而不是「没了」；
// 挪开后要能报「还在」；原窗口真关了要报「确认不了/没了」并且说清依据是窗口句柄那一层。
// 这条要真桌面，不进闸门清单。复算：node tests/live-occlusion.cjs
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { createStore } = require('../core/store.cjs');
const { checkById } = require('../cli/locate.cjs');

const ROOT = path.join(__dirname, '..');
const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const OUT = path.join(ROOT, 'var', 'out', 'occl');
const BOX = path.join(OUT, 'box');
const FORM = path.join(ROOT, 'tests', 'fixtures', 'sandbox-form.ps1');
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

function spawnForm(tag, left, top) {
  const json = path.join(OUT, tag + '.json');
  const done = path.join(OUT, tag + '.done');
  fs.writeFileSync(json, '');
  fs.rmSync(done, { force: true });
  const log = fs.openSync(json, 'w');
  const child = cp.spawn(PS, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FORM,
    '-DoneFile', done, '-TimeoutMs', '120000', '-Left', String(left), '-Top', String(top),
  ], { stdio: ['ignore', log, 'ignore'] });
  let info = null;
  const t0 = Date.now();
  while (!info && Date.now() - t0 < 25000) {
    const line = fs.readFileSync(json, 'utf8').split(/\r?\n/).filter(Boolean).pop();
    if (line && line.charAt(0) === '{') info = JSON.parse(line);
    else wait(200);
  }
  if (!info) {
    child.kill();
    throw new Error('E_FORM_TIMEOUT: ' + tag + ' 窗口没报出坐标');
  }
  return { child, info, done, log, tag };
}

function killForm(f) {
  fs.writeFileSync(f.done, '1');
  wait(600);
  try { f.child.kill(); } catch (_e) { /* already out */ }
  try { fs.closeSync(f.log); } catch (_e) { /* closed */ }
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(BOX, { recursive: true });
  const base = 240 + (process.pid % 6) * 30;
  const a = spawnForm('A', base, 200 + (process.pid % 4) * 26);
  const cx = a.info.target.x + Math.floor(a.info.target.w / 2);
  const cy = a.info.target.y + Math.floor(a.info.target.h / 2);
  notes.push('  A 窗口 handle=' + a.info.handle + ' 面板中心=' + cx + ',' + cy);

  const picked = cp.spawnSync(process.execPath, [path.join(ROOT, 'picker', 'pick.cjs'),
    '--point=' + cx + ',' + cy, '--note=这块蓝点下去没反应', '--intent=fix', '--save', '--noprov', '--root=' + BOX], {
    encoding: 'utf8', timeout: 40000, cwd: ROOT,
  });
  const dirLine = String(picked.stdout || '').split(/\r?\n/).find((l) => l.indexOf('已存进匣子') >= 0);
  if (!check(picked.status === 0 && !!dirLine, '取点装袋成一条卷宗（exit ' + picked.status + '）')) {
    notes.push('  stdout: ' + String(picked.stdout || '').split(/\r?\n/).slice(0, 4).join(' / '));
    notes.push('  stderr: ' + String(picked.stderr || '').split(/\r?\n/)[0]);
    killForm(a);
    report();
    return;
  }
  const store = createStore({ root: BOX });
  const id = store.listIds()[0];
  const ann = store.read(id);
  const app = ann.target.app || {};
  check(String(app.rootHwnd) === String(a.info.handle), '卷宗存的顶层窗口就是 A 的窗口句柄（实读 ' + app.rootHwnd + '，应为 ' + a.info.handle + '）');
  const el = ann.target.element || {};
  check(Number.isFinite(el.siblingIndex) && el.siblingIndex >= 0, '同级序号真落进卷宗：第 ' + el.siblingIndex + ' 个 / 共 ' + el.siblingCount + ' 个');
  check(Number.isFinite(el.siblingCount) && el.siblingCount >= 2, '同级总数不是一（面板 + 标签）：' + el.siblingCount);
  check(ann.anchors.strength === 'strong', '有同级序号后锚点从 weak 升到 strong（实报 ' + ann.anchors.strength + '：' + ann.anchors.reason + '）');
  check(!(ann.capture.degraded || []).some((d) => d.item === 'capture.occluded'), 'A 在最上面时不许虚报遮挡');

  // 关键一步：让同程序的另一个窗口压住那个点
  const b = spawnForm('B', cx - 180, cy - 40);
  wait(700);
  notes.push('  B 窗口 handle=' + b.info.handle + ' 落在 ' + (cx - 180) + ',' + (cy - 40) + '，盖住 A 的面板');
  const covered = checkById({ id, store, appRunning: true });
  notes.push('  遮挡核对耗时 ' + covered.res.tookMs + 'ms');
  check(covered.res.state === 'occluded', '被同程序另一个窗口压住 → occluded（实报 ' + covered.res.state + '：' + covered.res.detail + '）');
  check(/powershell/i.test(covered.res.occludedBy || ''), '要说清压着的是谁：' + covered.res.occludedBy);
  check(/同一程序的另一个窗口/.test(covered.res.occludedBy || ''), '压着的和目标是同一进程时要点明白，别让人以为是自己挡自己');
  const onDisk = JSON.parse(fs.readFileSync(path.join(BOX, id, 'annotation.json'), 'utf8'));
  check(onDisk.livecheck.state === 'occluded' && !!onDisk.livecheck.occludedBy, '遮挡结论连同对象落进 livecheck 段');
  check(onDisk.status === ann.status, '核对不改投递状态');

  // 挪开之后要能找回——这条正是 2026-12-27 我误报 M4 时缺的那次取证
  killForm(b);
  wait(500);
  const back = checkById({ id, store, appRunning: true });
  check(back.res.state === 'present', 'B 关掉之后同一元素回到 present（实报 ' + back.res.state + '：' + back.res.detail + '）');
  check(back.res.basis === 'fingerprint', '找回的依据是 v2 指纹，不是"像素没变"');

  // 原窗口真关了：句柄失效那一档必须和遮挡分开
  killForm(a);
  wait(600);
  const gone = checkById({ id, store, appRunning: true });
  notes.push('  A 关掉后：state=' + gone.res.state + ' basis=' + gone.res.basis + ' · ' + gone.res.detail);
  check(gone.res.state === 'unknown' || gone.res.state === 'gone', '原窗口关了不许报 present（实报 ' + gone.res.state + '）');
  check(gone.res.state !== 'occluded', '窗口没了不能被说成"被压着"，那会指挥人去挪一个不存在的东西');
  if (gone.res.basis === 'window') notes.push('  ok  句柄失效那一档确实走到了（basis=window）');
  else notes.push('  ·  这一轮没走到句柄判据（basis=' + gone.res.basis + '，探针可能整轮失败），只算旁证');
  check(gone.res.basis === 'window' || gone.res.basis === 'none', '依据档位不许凭空冒出新名（实报 ' + gone.res.basis + '）');
  report();
}

function report() {
  console.log('node tests/live-occlusion.cjs 遮挡活体读数：');
  notes.forEach((n) => console.log(n));
  failures.forEach((f) => console.log('  X ' + f));
  if (failures.length) {
    console.log('LIVE: FAIL ' + failures.length + ' 条不对');
    process.exitCode = 1;
    return;
  }
  console.log('LIVE: PASS 被压着 / 挪开找回 / 窗口真关，三档在真桌面上分得开');
}

try {
  main();
} catch (e) {
  console.log('LIVE: ERROR ' + e.message);
  process.exitCode = 2;
}
