'use strict';
// 门牌取证：把"这个元素属于哪个进程、进程怎么起的、屏幕上的字里能挖出哪些文件/URL"装进卷宗。
// 立场（ADR-0004）：只有取元素那一刻许调它。窗口一关，命令行与标题就再也问不回来了。
// 挖不到不炸流程：每条 reason 变成 capture.degraded 里的一条，包里看得见缺什么。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { clean } = require('../core/norm.cjs');
const { validate } = require('../core/validate.cjs');

const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const SCRIPT = path.join(__dirname, 'provenance.ps1');
const PROV_SCHEMA = path.join(__dirname, '..', 'schema', 'provenance.schema.json');
const TIMEOUT_MS = 12000;
const MIN_BUDGET_MS = 120;

let provSchema = null;
function loadProvenanceSchema() {
  if (!provSchema) provSchema = JSON.parse(fs.readFileSync(PROV_SCHEMA, 'utf8'));
  return provSchema;
}

function runProvenance(opts) {
  const o = opts || {};
  const pid = Number(o.pid);
  const title = clean(o.title, 300);
  const value = clean(o.value, 2000);
  if ((!Number.isFinite(pid) || pid <= 0) && !title && !value) {
    return { provenance: 'deskmark.provenance/1', tookMs: 0, reasons: ['没有进程号也没有任何文字，门牌这腿直接跳过'] };
  }
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT];
  if (Number.isFinite(pid) && pid > 0) args.push('-TargetPid', String(Math.trunc(pid)));
  if (title) args.push('-Title', title);
  if (value) args.push('-Value', value);
  const wc = clean(o.windowClass, 120);
  if (wc) args.push('-WindowClass', wc);
  // 离线的闸门靠这个注入口喂假读数；默认走真 spawnSync（Windows 下 .cmd 直起会被 EINVAL 挡，别拿它当假探针）
  const run = (o.runner || spawnSync)(o.ps || PS, args, { encoding: 'utf8', windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
  if (run.error) throw new Error('E_PS_SPAWN: ' + run.error.message);
  const line = String(run.stdout || '').split(/\r?\n/).filter(Boolean).pop();
  if (run.status !== 0 || !line) {
    const err = (String(run.stderr || '').split(/\r?\n/).find((l) => l.indexOf('E_') >= 0) || '').trim();
    throw new Error('E_PROV_FAILED' + (err ? ': ' + err : ' (exit ' + run.status + ')'));
  }
  let prov;
  try {
    prov = JSON.parse(line);
  } catch (_e) {
    throw new Error('E_PROV_JSON: 门牌探针回的不是 JSON');
  }
  const res = validate(loadProvenanceSchema(), prov);
  if (!res.ok) {
    const e = new Error('E_PROV_SCHEMA: ' + res.errors.slice(0, 3).join(' | '));
    e.errors = res.errors;
    throw e;
  }
  return prov;
}

// 探针说得出人话的 reason 直接进缺失台账；缺哪一类由关键字定，别让"没挖到"混成"没截图"
function degradedOf(prov) {
  const out = [];
  (((prov || {}).reasons) || []).forEach((r) => {
    const s = String(r || '');
    const reason = clean(s, 200);
    if (!reason) return;
    let item = 'provenance.exe';
    if (s.indexOf('file path') >= 0) item = 'provenance.docs';
    else if (s.indexOf('URL') >= 0) item = 'provenance.url';
    else if (s.indexOf('pid') >= 0 || s.indexOf('process') >= 0) item = 'provenance.exe';
    out.push({ item, reason });
  });
  return out;
}

// 归一成 annotation.provenance：只留契约里有的键，父进程折进 note（契约没给它单独的门面）
function toProvenance(prov) {
  const p = prov || {};
  const out = {};
  ['exe', 'cmdline', 'url', 'pageTitle', 'windowClass'].forEach((k) => {
    const v = clean(p[k], k === 'cmdline' ? 2000 : k === 'url' ? 600 : k === 'windowClass' ? 120 : 300);
    if (v) out[k] = v;
  });
  const docs = [];
  const seen = {};
  (Array.isArray(p.docs) ? p.docs : []).slice(0, 12).forEach((d) => {
    const o = d || {};
    const np = clean(o.path, 500);
    if (!np) return;
    const key = np.toLowerCase();
    if (seen[key]) return;
    seen[key] = 1;
    const item = { path: np, via: String(o.via || 'manual') };
    if (typeof o.exists === 'boolean') item.exists = o.exists;
    const ln = Number(o.line);
    if (Number.isFinite(ln) && ln >= 0) item.line = Math.trunc(ln);
    docs.push(item);
  });
  if (docs.length) out.docs = docs;
  const parent = (p.parent || {}).name;
  const note = clean(p.note, 120);
  const bits = [];
  if (parent) bits.push('父进程 ' + clean(parent, 60));
  if (note) bits.push(note);
  if (bits.length) out.note = clean(bits.join('；'), 200);
  return out;
}

// 一步取门牌：起进程、算耗时、给出可直接并入 store.add 输入的片段。炸了就报缺、不拦装袋。
function fetchProvenance(opts) {
  const o = opts || {};
  const budget = Number(o.budgetMs);
  if (Number.isFinite(budget) && budget < MIN_BUDGET_MS) {
    return { provenance: {}, degraded: [{ item: 'provenance.docs', reason: '门牌要冷起一次 PowerShell（实测 ≥' + MIN_BUDGET_MS + 'ms），这轮为控耗时跳过了' }], tookMs: 0 };
  }
  if (!(Number(o.pid) > 0) && !clean(o.title, 300) && !clean(o.value, 2000)) {
    // 没原料就别花那 0.7s，跳过要在包里说得出是哪一类缺了
    return { provenance: {}, degraded: [{ item: 'provenance.docs', reason: '没有进程号、窗口标题与元素文字，门牌无处可挖' }], tookMs: 0 };
  }
  let prov;
  try {
    prov = runProvenance(o);
  } catch (e) {
    return { provenance: {}, degraded: [{ item: 'provenance.exe', reason: clean(e.message, 200) }], tookMs: 0, error: e.message };
  }
  return { provenance: toProvenance(prov), degraded: degradedOf(prov), tookMs: Number(prov.tookMs) || 0 };
}

module.exports = { runProvenance, toProvenance, degradedOf, fetchProvenance, loadProvenanceSchema, MIN_BUDGET_MS };
