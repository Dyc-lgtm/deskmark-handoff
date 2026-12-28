'use strict';
// 清洗原语：构造、取证归一化、迁移、渲染四处共用的消毒函数。
// 单列一档的理由（DM-013）：core/annotation.cjs 与 core/packet.cjs 都要用，谁也不该反过来依赖谁。
const crypto = require('crypto');

const MAX_NOTE = 4000;
const INTENTS = ['fix', 'explain', 'repro', 'reference', 'request'];
const SOURCES = ['text', 'voice', 'picker', 'drag', 'import'];
const KINDS = ['uia', 'region', 'window', 'page', 'file'];
const STATUSES = ['draft', 'sent', 'archived'];

// 用字符串拼正则，源码里就不必出现真正的控制字符（写死在字面量里容易被编辑器吞掉一个）。
// 剥掉的理由：\u202e（方向覆盖）能把日志读成另一句话，\r 能把一行台账劈成两行，NUL 会让 Node 的字符串比较变脏。
const CONTROL_CHARS = new RegExp('[\\u0000-\\u0008\\u000b-\\u001f\\u007f\\u202a-\\u202e\\u2066-\\u2069]', 'g');

function clean(v, max) {
  if (v === null || v === undefined || (typeof v !== 'string' && typeof v !== 'number')) return '';
  return String(v).replace(CONTROL_CHARS, '').trim().slice(0, max || 400);
}

function intV(v, max) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0) return null;
  return max ? Math.min(n, max) : n;
}

function boolish(v) {
  return typeof v === 'boolean' ? v : null;
}

// 枚举归一化：大小写宽容，落库一律小写；不在表里给空串，由调用方决定是报错还是丢弃
function oneOf(list, v, maxLen) {
  const s = clean(v, maxLen || 40).toLowerCase();
  return list.indexOf(s) >= 0 ? s : '';
}

function pickRect(r) {
  if (!r || typeof r !== 'object') return null;
  const x = intV(r.x, 100000);
  const y = intV(r.y, 100000);
  const w = intV(r.w, 100000);
  const h = intV(r.h, 100000);
  if (x === null || y === null || w === null || h === null) return null;
  return { x, y, w, h };
}

function isoOrEmpty(v) {
  const s = clean(v, 40);
  if (!s) return '';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

function newId(now) {
  const d = new Date(now);
  if (Number.isNaN(d.getTime())) throw new Error('E_BAD_CLOCK');
  const stamp = d.toISOString().slice(0, 10).replace(/-/g, '');
  return 'dm-' + stamp + '-' + crypto.randomBytes(3).toString('hex');
}

function sha1Hex(text) {
  return 'sha1:' + crypto.createHash('sha1').update(String(text)).digest('hex');
}

// 可见文字归一化：进 textHint 给人和 Agent 认脸，绝不进指纹（文案改一个字就漂移）
function normName(v) {
  return clean(v, 400).replace(/\s+/g, '').toLowerCase().slice(0, 120);
}

// 裸文件名才允许进包：带斜杠或 .. 的资产名能把数据写到匣子外面
function safeFileName(v) {
  const s = clean(v, 120);
  if (!s || /[\\/]/.test(s) || s.indexOf('..') >= 0) return '';
  return s;
}

// 应用自己命名的 AutomationId 才算身份。WinForms 这类提供方直接把窗口句柄的十进制数当 AutomationId 吐回来
// （2026-12-27 活体实测：automationId === nativeWindowHandle === "3344492"），重启就换数，
// 当成身份等于给每条批注发一个"这次开机专用"的假精确。
function realAid(v, handle) {
  const s = clean(v, 200);
  if (!s) return '';
  if (/^\d{4,}$/.test(s)) return '';
  const h = clean(handle, 40);
  if (h && s === h) return '';
  return s;
}

module.exports = {
  MAX_NOTE,
  INTENTS,
  SOURCES,
  KINDS,
  STATUSES,
  clean,
  intV,
  boolish,
  oneOf,
  pickRect,
  isoOrEmpty,
  newId,
  sha1Hex,
  normName,
  safeFileName,
  realAid,
};
