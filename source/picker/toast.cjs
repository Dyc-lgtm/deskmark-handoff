'use strict';
// 回执气泡的桥。两条用法：runToast 同步跑完拿读数（闸门与活体腿用它自证），
// showToast 后台放飞不挡命令行（真实提交路径用它——人不该为了一个气泡等 2 秒）。
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { clean } = require('../core/norm.cjs');
const { validate } = require('../core/validate.cjs');

const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const TOAST = path.join(__dirname, 'toast.ps1');
const SCHEMA_FILE = path.join(__dirname, '..', 'schema', 'toast.schema.json');
const DEFAULT_MS = 2000;

let schema = null;
function loadToastSchema() {
  if (!schema) schema = JSON.parse(fs.readFileSync(SCHEMA_FILE, 'utf8'));
  return schema;
}

function argsOf(o) {
  const a = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', TOAST,
    '-Text', clean(o.text, 200) || 'done',
    '-Ms', String(Math.min(15000, Math.max(300, Number(o.ms) || DEFAULT_MS)))];
  if (o.outFile) a.push('-OutFile', String(o.outFile));
  return a;
}

// 同步腿：跑完再回，读数按 schema 校。气泡没弹成不炸调用方——回执丢了是体验问题，不是数据问题。
function runToast(o) {
  const opts = o || {};
  const run = (opts.runner || spawnSync)(opts.ps || PS, argsOf(opts), { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
  if (run && run.error) return { ok: false, error: 'E_PS_SPAWN: ' + clean(run.error.message, 200), raw: null };
  let line = String((run && run.stdout) || '').split(/\r?\n/).filter(Boolean).pop();
  if (!line && opts.outFile && fs.existsSync(opts.outFile)) line = fs.readFileSync(opts.outFile, 'utf8');
  if (!line) return { ok: false, error: 'E_TOAST_EMPTY (exit ' + (run && run.status) + ')', raw: null };
  let raw;
  try {
    raw = JSON.parse(line);
  } catch (_e) {
    return { ok: false, error: 'E_TOAST_JSON', raw: null };
  }
  const res = validate(loadToastSchema(), raw);
  if (!res.ok) return { ok: false, error: 'E_TOAST_SCHEMA: ' + res.errors.slice(0, 3).join(' | '), raw };
  return {
    ok: raw.ok === true && raw.shown === true,
    shown: raw.shown === true,
    quiet: raw.quiet === true,
    text: clean(raw.text, 200),
    ms: Number(raw.ms) || 0,
    tookMs: Number(raw.tookMs) || 0,
    rect: (raw.rect && { x: raw.rect.x, y: raw.rect.y, w: raw.rect.w, h: raw.rect.h }) || null,
    raw,
  };
}

// 后台腿：不等它。返回是否成功起进程；真弹没弹由同步腿负责取证。
function showToast(o) {
  const opts = o || {};
  try {
    const child = (opts.spawner || spawn)(opts.ps || PS, argsOf(opts), { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return { started: true, pid: child.pid };
  } catch (e) {
    return { started: false, error: clean(e.message, 200) };
  }
}

module.exports = { runToast, showToast, loadToastSchema, TOAST, DEFAULT_MS };
