'use strict';
// 收窗回归腿：证明「宿主进程无论怎么死，靶窗和续顶器都不留在用户屏幕上」。
// 背景（2026-12-28 团长）：靶窗压在屏幕上属打扰，"用完关掉"不能只靠习惯。三层机制在这里被量成硬数字：
//   门闸（不设 DMK_LIVE 不起窗）／自杀上限夹到 180s／父 PID 传给靶窗脚本（宿主被 SIGKILL 时只有这条兜得住）。
// 判据：两条路（宿主正常退出、宿主被 SIGKILL）里靶窗进程与续顶器都必须在 1500ms 内消失，否则本腿红。
// 会真起一扇窗约 1 秒，所以它自己也是活体腿：需要 DMK_LIVE=1。
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'teardown');
const PIDFILE = path.join(OUT, 'pids.txt');
const LIMIT_MS = 1500;
const mode = process.argv.slice(2);

function alive(pid) {
  try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
function waitFile(ms) {
  const t0 = Date.now();
  while (!fs.existsSync(PIDFILE) && Date.now() - t0 < ms) H.wait(100);
  return fs.existsSync(PIDFILE);
}

// ---- 子进程角色：起窗＋起续顶器，报出两个 PS 的 PID，然后按角色死掉 ---------------------------------
function child(kind) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PIDFILE, { force: true });
  const W = H.spawnForm({ outDir: OUT, name: 'td', left: 200, top: 200, width: 520, height: 320, title: 'teardown probe', timeoutMs: 600000 });
  const K = H.keepTop(W.info.handle, 600000);
  fs.writeFileSync(PIDFILE, String(W.rec.child.pid) + ' ' + String(K.pid()) + ' ' + W.rec.life);
  if (kind === 'exit') { K(); H.killForm(W.rec); process.exit(0); }
  setInterval(function () { /* hold until the parent role kills us */ }, 1000);
}

// ---- 父进程角色：分别测两条死法，量"父死 → 那两个 PS 都没了"的毫秒数 --------------------------------
function parent(kind) {
  const label = kind === 'exit' ? '宿主正常退出' : '宿主被 SIGKILL';
  const sub = cp.spawn(process.execPath, [__filename, '--child', kind], {
    env: Object.assign({}, process.env, { DMK_LIVE: '1' }), stdio: ['ignore', 'pipe', 'pipe'],
  });
  let err = '';
  sub.stdout.on('data', (d) => { err += String(d); });
  sub.stderr.on('data', (d) => { err += String(d); });
  if (!waitFile(60000)) { console.log('FAIL ' + label + '：靶窗没起来 子进程输出="' + err.replace(/\r?\n/g, ' | ').slice(0, 220) + '"'); return 1; }
  const bits = fs.readFileSync(PIDFILE, 'utf8').trim().split(/\s+/);
  const psPid = bits[0];
  const keeperPid = bits[1];
  const life = Number(bits[2]);
  fs.rmSync(PIDFILE, { force: true });
  const t0 = Date.now();
  if (kind === 'kill') sub.kill('SIGKILL');
  let psDead = -1;
  let keeperDead = -1;
  while (Date.now() - t0 < 10000) {
    if (psDead < 0 && !alive(psPid)) psDead = Date.now() - t0;
    if (keeperDead < 0 && !alive(keeperPid)) keeperDead = Date.now() - t0;
    if (psDead >= 0 && keeperDead >= 0) break;
    H.wait(100);
  }
  const ok = psDead >= 0 && psDead <= LIMIT_MS && keeperDead >= 0 && keeperDead <= LIMIT_MS;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + ' 靶窗进程 ' + (psDead < 0 ? '还活着' : psDead + 'ms')
    + ' 续顶器 ' + (keeperDead < 0 ? '还活着' : keeperDead + 'ms') + '（上限 ' + LIMIT_MS + 'ms，自杀上限夹到 ' + life + 'ms）');
  return ok ? 0 : 1;
}

if (mode[0] === '--child') { child(mode[1]); }

let bad = 0;
try {
  const probe = function () { H.spawnForm({ outDir: OUT, name: 'gate' }); };
  delete process.env.DMK_LIVE;
  try { probe(); console.log('FAIL 门闸没拦住（窗已经起了）'); bad += 1; }
  catch (e) { console.log('PASS 门闸 ' + String(e.message).split('：')[0]); }
  process.env.DMK_LIVE = '1';
  bad += parent('kill');
  bad += parent('exit');
} catch (e) {
  console.log('ERROR ' + e.message);
  bad += 1;
} finally {
  H.releaseAll();
}
console.log(bad ? 'TEARDOWN 不过（' + bad + ' 条红）' : 'TEARDOWN 过（三条全绿）');
process.exit(bad ? 1 : 0);
