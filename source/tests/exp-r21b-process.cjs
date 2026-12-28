'use strict';
// R2-1 补充腿：把"UIA3 入口快 68–76%"换算成产品口径。
// 现役取数是"每次挑选新起一个 PowerShell 进程"（picker/pick.cjs → uia-probe.ps1），所以真正要付的是
// 整进程耗时：PS 启动 + Add-Type 编译 + 首次 UIA 调用。同进程里交替测到的 first_median 只说明封送层，
// 说明不了这条链。这条腿把两条 API 各自关进独立进程跑同一批靶点，再减掉空进程基线。
// 判据不是 Gemini 原话里的（他那条只说耗时下降 ≥40%），这里做的是"把 ≥40% 落到端到端"的必要复核。
// 复算：node tests/exp-r21b-process.cjs   （约 3-4 分钟）
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');

const LEG = path.join(H.ROOT, 'tests', 'uia3-com.ps1');
const PROBE = path.join(H.ROOT, 'picker', 'uia-probe.ps1');
const FIX_WPF = path.join(H.ROOT, 'tests', 'fixtures', 'wpf-form.ps1');
const FIX_WS = path.join(H.ROOT, 'tests', 'fixtures', 'sandbox-form.ps1');
const OUT = path.join(H.ROOT, 'var', 'out', 'r21b');
const REPS = Number(process.env.R21B_REPS || 7);
const ROWS = Number(process.env.R21B_ROWS || 6);

function log(...a) { console.log(a.join(' ')); }
function med(a) { const s = a.slice().sort((x, y) => x - y); return s.length ? Math.round(s[Math.floor((s.length - 1) / 2)] * 10) / 10 : null; }
function wall(cmd, args) {
  const t0 = process.hrtime.bigint();
  const r = cp.spawnSync(cmd, args, { encoding: 'utf8', timeout: 120000 });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ms: Math.round(ms), status: r.status, stderr: String(r.stderr || '').replace(/\s+/g, ' ').slice(0, 120) };
}
function runArm(arm, pf) {
  const out = [];
  let bad = 0;
  for (let i = 0; i < REPS; i += 1) {
    const of = path.join(OUT, 'out-' + arm + '-' + i + '.json');
    const r = wall(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LEG, '-InFile', pf, '-OutFile', of, '-Rounds', '1', '-Apis', arm]);
    if (r.status !== 0 || !fs.existsSync(of)) { bad += 1; log('  臂 ' + arm + ' 第 ' + i + ' 次 rc=' + r.status + ' ' + r.stderr); continue; }
    out.push(r.ms);
  }
  return { arm, n: out.length, fail: bad, medianMs: med(out), all: out };
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.readdirSync(OUT).forEach((f) => fs.rmSync(path.join(OUT, f), { force: true }));
  const base = [];
  for (let i = 0; i < REPS; i += 1) base.push(wall(H.PS, ['-NoProfile', '-Command', 'exit 0']).ms);
  const baseMed = med(base);
  log('空进程基线（powershell -NoProfile -Command exit 0）：中位 ' + baseMed + 'ms 样本 ' + base.join(','));

  const wf = H.spawnForm({ outDir: OUT, form: FIX_WS, name: 'wf', left: 120, top: 120, width: 600, height: 360, title: 'r21b winforms', timeoutMs: 600000 });
  const wp = H.spawnForm({ outDir: OUT, form: FIX_WPF, name: 'wp', left: 880, top: 120, width: 780, height: 700, title: 'r21b wpf', timeoutMs: 600000 });
  const rows = [];
  [['wf', wf], ['wp', wp]].forEach(([tag, W]) => {
    rows.push({ label: tag + '-frame', family: tag, hwnd: String(W.info.handle) });
    const parts = (W.info.parts || []).filter((p) => p.rect).slice(0, Math.max(1, Math.floor((ROWS - 2) / 2)));
    parts.forEach((p, i) => rows.push({
      label: tag + '-p' + i, family: tag,
      x: p.rect.x + Math.round(p.rect.w / 2), y: p.rect.y + Math.round(p.rect.h / 2),
    }));
  });
  const pf = path.join(OUT, 'points.json');
  fs.writeFileSync(pf, JSON.stringify(rows, null, 1));
  log('靶点 ' + rows.length + ' 条（2 句柄 + ' + (rows.length - 2) + ' 像素），每条腿都在这两扇自建窗上跑');

  const a3 = runArm('3', pf);
  const a2 = runArm('2', pf);
  const probe = [];
  for (let i = 0; i < REPS; i += 1) {
    const r0 = rows.filter((r) => r.x)[0];
    const w = wall(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PROBE, '-X', String(r0.x), '-Y', String(r0.y)]);
    if (w.status === 0) probe.push(w.ms); else log('  现役探针 rc=' + w.status + ' ' + w.stderr);
  }
  H.killForm(wf.rec);
  H.killForm(wp.rec);

  const net = (a) => a.medianMs == null ? null : Math.round((a.medianMs - baseMed) * 10) / 10;
  const netProbe = probe.length ? Math.round((med(probe) - baseMed) * 10) / 10 : null;
  log('');
  log('=== 整进程耗时（中位，含 PS 启动）／扣掉基线后的净工作量 ===');
  log('  UIA3 独立进程：' + a3.medianMs + 'ms（净 ' + net(a3) + 'ms，' + a3.n + '/' + REPS + ' 次成功）');
  log('  UIA2 独立进程：' + a2.medianMs + 'ms（净 ' + net(a2) + 'ms，' + a2.n + '/' + REPS + ' 次成功）');
  log('  现役 uia-probe.ps1（单点，含祖先/兄弟遍历）：' + (netProbe === null ? '没测到' : med(probe) + 'ms（净 ' + netProbe + 'ms）'));
  const d = net(a2) && net(a3) ? Math.round(((net(a2) - net(a3)) / net(a2)) * 1000) / 10 : null;
  log('  同批靶点、同脚本文活，只换 API：进程净耗时 UIA3 相对 UIA2 ' + (d === null ? 'n/a' : (d >= 0 ? '省 ' + d + '%' : '多花 ' + Math.abs(d) + '%')) +
    '（占整进程 ' + (net(a3) && a3.medianMs ? Math.round((Math.abs(net(a2) - net(a3)) / a3.medianMs) * 1000) / 10 : '-') + '%）');
  log('  边界：两臂跑的是同一个脚本（Add-Type 编译、字段表、FindAll 完全一致），差的只有取元素与读属性那层；' +
    '现役探针那条不是对照，只是给"产品今天真实付多少"一个数，它的活更多。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), reps: REPS, rows: rows.length, baseMed, uia3: a3, uia2: a2, probe: { n: probe.length, medianMs: med(probe) }, netDeltaPct: d }, null, 1) + '\n');
  log('  明细：' + path.join(OUT, 'result.json'));
}

try { main(); } catch (e) { log('R21B: ERROR ' + e.message); process.exitCode = 2; }
