'use strict';
// 圈选层的桥：起 overlay.ps1 → 按 schema 校验 → 说清"这次到底圈了什么"。
// 只管拿读数与换算中心点；"圈到的区域算不算锁定控件"归 pick.cjs 的 regionTarget（DM-003 归属）。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { clean } = require('../core/norm.cjs');
const { validate } = require('../core/validate.cjs');

const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const OVERLAY = path.join(__dirname, 'overlay.ps1');
const SCHEMA_FILE = path.join(__dirname, '..', 'schema', 'overlay.schema.json');
const TIMEOUT_MS = 120000;

let schema = null;
function loadOverlaySchema() {
  if (!schema) schema = JSON.parse(fs.readFileSync(SCHEMA_FILE, 'utf8'));
  return schema;
}

function rectOf(v) {
  if (!v) return null;
  const x = Math.round(Number(v.x));
  const y = Math.round(Number(v.y));
  const w = Math.round(Number(v.w));
  const h = Math.round(Number(v.h));
  if (![x, y, w, h].every(Number.isFinite) || w < 1 || h < 1) return null;
  return { x, y, w, h };
}

// 提示语必须由层自己画：盖黑屏不写清"要干什么、多久退"，在人眼里就是卡死（团长对中间态的老要求）。
// 中文走参数进来，overlay.ps1 保持纯 ASCII（DM-011）。
const DEFAULT_MAX_MS = 20000;
function hintText(maxMs) {
  const s = Math.max(1, Math.round(Number(maxMs) / 1000) || Math.round(DEFAULT_MAX_MS / 1000));
  return '拖一块框住要说的地方 · 单击取这一点 · Esc 取消 · ' + s + ' 秒后自动退出';
}

// 探针失败/被 Esc/超时都返回 ok=false，让调用方决定"什么都没发生"还是"报错"——这里不替用户编故事
function runOverlay(opts) {
  const o = opts || {};
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', OVERLAY];
  const max = Number(o.maxMs);
  const budget = Number.isFinite(max) && max > 0 ? Math.round(max) : DEFAULT_MAX_MS;
  args.push('-MaxMs', String(budget));
  const auto = Number(o.autoCancelMs);
  if (Number.isFinite(auto) && auto > 0) args.push('-AutoCancelMs', String(Math.round(auto)));
  if (o.hint !== '') args.push('-Hint', String(o.hint || hintText(budget)));
  if (o.outFile) args.push('-OutFile', String(o.outFile));
  if (o.frozenPng) args.push('-FrozenPng', String(o.frozenPng));
  if (o.selfTest) {
    args.push('-SelfTest');
    const r = o.selfRect || {};
    const map = { X1: r.x1, Y1: r.y1, X2: r.x2, Y2: r.y2 };
    Object.keys(map).forEach((k) => {
      if (Number.isFinite(Number(map[k]))) args.push('-Self' + k, String(Math.round(Number(map[k]))));
    });
  }
  const r = (o.runner || spawnSync)(PS, args, { encoding: 'utf8', windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
  if (r && r.error) return { ok: false, cancelled: false, error: 'E_PS_SPAWN: ' + clean(r.error.message, 200), raw: null };
  let line = String((r && r.stdout) || '').split(/\r?\n/).filter(Boolean).pop();
  if (!line && o.outFile && fs.existsSync(o.outFile)) line = fs.readFileSync(o.outFile, 'utf8');
  if (!line) {
    const err = String((r && r.stderr) || '').split(/\r?\n/).find((l) => l.indexOf('E_') >= 0) || '';
    return { ok: false, cancelled: false, error: 'E_OVERLAY_EMPTY' + (err ? ': ' + clean(err, 200) : ' (exit ' + (r && r.status) + ')'), raw: null };
  }
  let raw;
  try {
    raw = JSON.parse(line);
  } catch (_e) {
    return { ok: false, cancelled: false, error: 'E_OVERLAY_JSON', raw: null };
  }
  const res = validate(loadOverlaySchema(), raw);
  if (!res.ok) return { ok: false, cancelled: false, error: 'E_OVERLAY_SCHEMA: ' + res.errors.slice(0, 3).join(' | '), raw };
  const out = {
    ok: raw.ok === true,
    cancelled: raw.cancelled === true,
    mode: raw.mode || '',
    scale: Number(raw.scale) || 1,
    scaleVia: raw.scaleVia || '',
    screen: rectOf(raw.screen),
    tookMs: Number(raw.tookMs) || 0,
    hwnd: clean(raw.hwnd, 20),
    hint: clean(raw.hint, 200),
    hintHwnd: clean(raw.hintHwnd, 20),
    hintShown: raw.hintShown === true,
    phase: clean(raw.phase, 20),
    frozenPng: clean(raw.frozenPng, 260),
    frozenOk: raw.frozenOk === true,
    frozenW: Number(raw.frozenW) || 0,
    frozenH: Number(raw.frozenH) || 0,
    frozenVia: clean(raw.frozenVia, 20),
    frozenReason: clean(raw.frozenReason, 200),
    reason: clean(raw.reason, 200),
    raw,
  };
  if (out.ok && raw.mode === 'point') {
    const p = raw.point || {};
    const x = Math.round(Number(p.x));
    const y = Math.round(Number(p.y));
    if (Number.isFinite(x) && Number.isFinite(y)) out.point = { x, y };
    else out.ok = false;
  }
  if (out.ok && raw.mode === 'region') {
    const rect = rectOf(raw.rect);
    if (rect) out.rect = rect;
    else out.ok = false;
  }
  if (!out.ok && !out.reason) out.reason = out.cancelled ? '没圈（按 Esc 或到点自己退）' : '圈选层读数不完整，按没圈处理';
  return out;
}

function centerOf(rect) {
  const r = rect || {};
  return { x: Math.round(Number(r.x) + Number(r.w) / 2), y: Math.round(Number(r.y) + Number(r.h) / 2) };
}

module.exports = { runOverlay, centerOf, hintText, loadOverlaySchema, OVERLAY, DEFAULT_MAX_MS };
