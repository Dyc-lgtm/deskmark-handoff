'use strict';
// 定格标注窗的桥：起 freeze.ps1 → 按 schema 校验 → 说清"这一次定格窗到底收成了什么"。
// 只管拿读数和换算；"这条批注怎么落进匣子"归 flow.cjs / core/store.cjs（DM-003 归属）。
// 立场：窗盖住整块桌面，所以到点必须自己退（-MaxMs 默认 5 分钟），退的时候也要把人打过的字带回去。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { clean } = require('../core/norm.cjs');
const { validate } = require('../core/validate.cjs');

const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const FREEZE = path.join(__dirname, 'freeze.ps1');
const SCHEMA_FILE = path.join(__dirname, '..', 'schema', 'freeze.schema.json');
// 窗本身的上限是 300s，这里留足收尾时间：桥超时＝杀进程，比窗自己退出的代价大得多。
const TIMEOUT_MS = 400000;
const DEFAULT_MAX_MS = 300000;
const MIN_SIZE = 8;

// 中文一律从参数进脚本（DM-011），所以字面量只有这一处真源。
const TEXTS = {
  save: '收进匣子',
  resel: '重选',
  cancel: '取消',
  hint: '拖边角改框 · Alt+方向键 1 像素 · Alt+Shift 10 像素 · Ctrl+Enter 收进匣子 · Esc 取消',
  placeholder: '说一句人话：这是什么、要干什么',
  small: '这块太小（不足 8 像素），先拖大一点再收',
};

let schema = null;
function loadFreezeSchema() {
  if (!schema) schema = JSON.parse(fs.readFileSync(SCHEMA_FILE, 'utf8'));
  return schema;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function rectOf(v, allowZero) {
  if (!v) return null;
  const x = Math.round(Number(v.x));
  const y = Math.round(Number(v.y));
  const w = Math.round(Number(v.w));
  const h = Math.round(Number(v.h));
  if (![x, y, w, h].every(Number.isFinite)) return null;
  if (allowZero ? w < 0 || h < 0 : w < 1 || h < 1) return null;
  return { x, y, w, h };
}

// 探针失败/被 Esc/到点都照常回一条结果，由调用方决定是"什么都没发生"还是"报错"——这里不替用户编故事。
function runFreeze(opts) {
  const o = opts || {};
  const r = rectOf(o.rect);
  if (!r) {
    return { ok: false, action: 'error', error: 'E_FREEZE_RECT: 没有完整的屏幕矩形，起不了定格窗', raw: null };
  }
  if (!o.png || !fs.existsSync(o.png)) {
    // 定格图没了这一窗就只是块暗屏：照样让人写字提交，但把"图缺了"如实报出去（不静默）。
    o = Object.assign({}, o, { pngMissing: true });
  }
  const max = num(o.maxMs);
  const budget = max !== null && max > 0 ? Math.round(max) : DEFAULT_MAX_MS;
  const args = [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FREEZE,
    '-X', String(r.x), '-Y', String(r.y), '-W', String(r.w), '-H', String(r.h),
    '-MaxMs', String(budget),
    '-MinSize', String(num(o.minSize) !== null ? Math.round(o.minSize) : MIN_SIZE),
    '-LabelSave', String(o.labelSave || TEXTS.save),
    '-LabelReselect', String(o.labelResel || TEXTS.resel),
    '-LabelCancel', String(o.labelCancel || TEXTS.cancel),
    '-Placeholder', String(o.placeholder || TEXTS.placeholder),
    '-HintLine', String(o.hintLine === '' ? '' : o.hintLine || TEXTS.hint),
    '-WarnSmall', String(o.warnSmall || TEXTS.small),
    '-Summary', clean(o.summary, 300),
  ];
  if (o.png && !o.pngMissing) args.push('-Png', String(o.png));
  if (o.outFile) args.push('-OutFile', String(o.outFile));
  if (o.selfTest) {
    args.push('-SelfTest');
    if (o.selfAction) args.push('-SelfAction', String(o.selfAction));
    if (o.selfNote) args.push('-SelfNote', String(o.selfNote));
  }
  const run = (o.runner || spawnSync)(o.ps || PS, args, { encoding: 'utf8', windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
  if (run.error) return { ok: false, action: 'error', error: 'E_PS_SPAWN: ' + clean(run.error.message, 200), raw: null };
  let line = String(run.stdout || '').split(/\r?\n/).filter(Boolean).pop();
  if (!line && o.outFile && fs.existsSync(o.outFile)) line = fs.readFileSync(o.outFile, 'utf8');
  if (!line) {
    const err = String(run.stderr || '').split(/\r?\n/).find((l) => l.indexOf('E_') >= 0) || '';
    return { ok: false, action: 'error', error: 'E_FREEZE_EMPTY' + (err ? ': ' + clean(err, 200) : ' (exit ' + run.status + ')'), raw: null };
  }
  let raw;
  try {
    raw = JSON.parse(line);
  } catch (_e) {
    return { ok: false, action: 'error', error: 'E_FREEZE_JSON', raw: null };
  }
  const res = validate(loadFreezeSchema(), raw);
  if (!res.ok) return { ok: false, action: 'error', error: 'E_FREEZE_SCHEMA: ' + res.errors.slice(0, 3).join(' | '), raw };
  const rect = rectOf(raw.rect);
  const card = rectOf(raw.card, true);
  if (!rect || !card) return { ok: false, action: 'error', error: 'E_FREEZE_GEOMETRY: 框或标注卡的读数不完整', raw };
  const out = {
    ok: raw.ok === true && raw.action === 'save',
    action: raw.action,
    note: clean(raw.note, 4000),
    rect,
    card,
    startRect: rectOf(raw.startRect),
    adjusted: raw.adjusted === true,
    overlapPx: num(raw.overlapPx) === null ? -1 : Math.round(raw.overlapPx),
    forced: raw.card.forced === true,
    pngOk: raw.pngOk === true,
    focused: raw.focused === true,
    work: rectOf(raw.work, true),
    warn: clean(raw.warn, 200),
    reason: clean(raw.reason, 200),
    tookMs: num(raw.tookMs) || 0,
    scale: num(raw.scale) || 1,
    screen: rectOf(raw.screen, true),
    raw,
  };
  if (!out.ok && out.action === 'save') out.reason = out.reason || 'action 说是保存但框不合法';
  if (!out.ok && !out.reason && out.action !== 'save') out.reason = out.action;
  return out;
}

module.exports = { runFreeze, loadFreezeSchema, TEXTS, DEFAULT_MAX_MS, MIN_SIZE, FREEZE };
