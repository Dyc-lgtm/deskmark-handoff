'use strict';
// 标注对象构造与校验：一条批注从"探针给的事实"变成"契约对象"的唯一入口。
// 口径真源是 schema/annotation.schema.json；本文件只做归一化与指纹，不另立字段（DM-004）。
// v2 的立场变更见 ADR-0004：批注是装袋封存的卷宗，不是指向桌面的实时指针。
const fs = require('fs');
const path = require('path');
const { validate } = require('./validate.cjs');
const {
  MAX_NOTE, INTENTS, SOURCES, KINDS, STATUSES,
  clean, intV, boolish, oneOf, pickRect, newId, sha1Hex, normName, safeFileName, realAid,
} = require('./norm.cjs');
const { normalizeEvidence, normalizeProvenance, normalizeCode, normalizeLivecheck, buildCapture } = require('./packet.cjs');

const SCHEMA_ID = 'deskmark.annotation/2';
const FINGERPRINT_VERSION = 2;
const SCHEMA_FILE = path.join(__dirname, '..', 'schema', 'annotation.schema.json');
const ASSET_KEYS = ['readme', 'markdown', 'probe', 'source', 'bundle', 'image'];

let schemaCache = null;
function loadSchema() {
  if (!schemaCache) {
    schemaCache = JSON.parse(fs.readFileSync(SCHEMA_FILE, 'utf8'));
    if (!schemaCache || schemaCache.$id !== SCHEMA_ID) throw new Error('E_SCHEMA_ID_MISMATCH');
  }
  return schemaCache;
}

// 构建期生成的类名（Tailwind/emotion/css-modules 的哈希尾巴）每次编译都不一样，
// 进锚点＝把批注绑在某一次构建上；实测见过 Electron 应用一个 className 塞 600 字工具类。
// 点分尾巴也一起拦：WinForms 的 WindowsForms10.Window.8.app.0.<hex>_rN_adN 每次运行都换（2026-12-27 活体）。
const GENERATED_TOKEN = new RegExp(
  '^(?:css|sc|emotion|tw)-|[_-][a-f0-9]{5,}$|\\[[^\\]]*\\]|[%#]|\\d{4,}|(?:^|[._-])[0-9a-f]{6,}(?:$|[._-])',
  'i'
);

function anchorClass(cn) {
  const s = clean(cn, 120);
  if (!s) return '';
  const tokens = s.split(/\s+/).filter(Boolean);
  if (tokens.length > 4) return '';
  if (tokens.some((tk) => GENERATED_TOKEN.test(tk))) return '';
  return tokens.join(' ');
}

// 祖先链：优先用应用自己命名的 AutomationId，其次人写的类名，都没有就留 '?'（占位符本身也是信息）
function ancestorPath(list) {
  if (!Array.isArray(list)) return '';
  return list
    .map((a) => {
      const x = a || {};
      const ct = clean(x.controlType, 40).replace(/^ControlType\./, '');
      const key = realAid(x.automationId) || anchorClass(x.className) || '?';
      const idx = intV(x.siblingIndex, 100000);
      return (ct || '?') + '/' + key + (idx === null ? '' : '#' + idx);
    })
    .join('>')
    .slice(0, 400);
}

function hasRealAncestor(list) {
  if (!Array.isArray(list) || !list.length) return false;
  return list.some((a) => realAid((a || {}).automationId) !== '');
}

function deriveStrength(target) {
  const el = target.element || {};
  if (target.app && target.app.elementAccess === false) {
    return { strength: 'pixel-only', reason: '该应用不向外暴露元素（自绘/远程桌面/受保护窗口），只有像素' };
  }
  if (target.kind === 'page') {
    const p = target.page || {};
    if (clean(p.selector, 300)) return { strength: 'exact', reason: '有 DOM 选择器' };
    if (clean(p.label, 120)) return { strength: 'strong', reason: '只有可见文案，改文案即失效' };
    return { strength: 'weak', reason: '页面内也没抓到稳定标识' };
  }
  if (target.kind === 'file') return { strength: 'exact', reason: '文件路径即身份' };
  const aid = realAid(el.automationId, el.nativeWindowHandle);
  const fw = clean(target.app && target.app.framework, 40);
  const ct = clean(el.controlType, 40);
  const idx = intV(el.siblingIndex, 100000);
  // 判据是「手里有没有控件身份」，不是 target.kind：圈选整块包住控件时探针照样读得到身份，
  // 按 kind 压成 pixel-only 会让这条卷宗在指纹和正文里都退化成"只有坐标"（12-27 活体腿抓到）。
  const hasIdentity = !!(aid || ct || el.name || anchorClass(el.className) || hasRealAncestor(el.ancestors));
  if (hasIdentity) {
    if (aid && fw) return { strength: 'exact', reason: '应用自己命名的控件（AutomationId+Framework）' };
    if (aid) return { strength: 'strong', reason: '有 AutomationId 但没有框架标识' };
    if (hasRealAncestor(el.ancestors) && (ct || idx !== null)) {
      return { strength: 'strong', reason: '祖先里有应用自己命名的控件，靠结构路径找回' };
    }
    if (ct || anchorClass(el.className)) {
      return { strength: idx === null ? 'weak' : 'strong', reason: idx === null ? '只有类名/类型，一排同样子元素会混' : '靠结构位置+同级序号，布局大改会失效' };
    }
    if (el.name) return { strength: 'weak', reason: '只有可见文字，改一个字就不是它了' };
  }
  if (target.kind === 'window') {
    return clean(target.app && target.app.process, 120)
      ? { strength: 'weak', reason: '只锁定到窗口级' }
      : { strength: 'pixel-only', reason: '窗口都没锁定' };
  }
  return { strength: 'pixel-only', reason: '只有圈选区域坐标' };
}

// 指纹：只吃稳定身份，绝不吃坐标/runtimeId/pid/窗口标题/可见文字（ADR-0004 代价 2）。
// 易变项进指纹＝把批注绑在一次启动上。
function buildAnchors(target) {
  const el = target.element || {};
  const { strength, reason } = deriveStrength(target);
  const parts = {};
  const fw = clean(target.app && target.app.framework, 40);
  if (fw) parts.framework = fw;
  if (strength !== 'pixel-only') {
    const ct = clean(el.controlType, 40);
    const aid = realAid(el.automationId, el.nativeWindowHandle);
    const cn = anchorClass(el.className);
    const ap = ancestorPath(el.ancestors);
    const idx = intV(el.siblingIndex, 100000);
    if (ct) parts.controlType = ct;
    if (aid) parts.automationId = aid;
    if (cn) parts.className = cn;
    if (ap) parts.ancestorPath = ap;
    if (idx !== null) parts.siblingIndex = idx;
    const hint = normName(el.name);
    if (hint) parts.textHint = hint;
    if (target.kind === 'page') {
      const p = target.page || {};
      parts.controlType = clean(p.tag, 40) || 'page';
      parts.automationId = clean(p.selector, 200);
      parts.className = clean(p.route, 120);
      parts.textHint = normName(p.label);
    }
    if (target.kind === 'file') {
      parts.automationId = clean(target.file && target.file.path, 200);
      parts.controlType = 'file';
    }
    const sp = [parts.ancestorPath || '', (parts.controlType || '?') + (parts.siblingIndex == null ? '' : '#' + parts.siblingIndex)].join('>');
    if (sp.length > (parts.controlType || '').length + 1) parts.structurePath = sp.slice(0, 400);
  }
  const basis = strength === 'pixel-only'
    ? [
      'pixel',
      (target.region && target.region.rect && target.region.rect.x) == null ? -1 : target.region.rect.x,
      (target.region && target.region.rect && target.region.rect.y) == null ? -1 : target.region.rect.y,
      (target.region && target.region.rect && target.region.rect.w) == null ? -1 : target.region.rect.w,
      (target.region && target.region.rect && target.region.rect.h) == null ? -1 : target.region.rect.h,
      clean(target.region && target.region.monitor, 60),
    ]
    : [parts.framework || '', parts.controlType || '', parts.automationId || '', parts.className || '', parts.structurePath || '', parts.siblingIndex == null ? '' : parts.siblingIndex];
  return {
    fingerprint: sha1Hex(JSON.stringify(basis)),
    fingerprintVersion: FINGERPRINT_VERSION,
    strength,
    reason: clean(reason, 200),
    parts,
  };
}

function buildTarget(input) {
  const t = input.target || {};
  const kind = oneOf(KINDS, t.kind, 20);
  if (!kind) throw new Error('E_TARGET_KIND');
  const out = { kind };
  const appIn = t.app || {};
  const app = {};
  const process = clean(appIn.process, 120);
  const title = clean(appIn.windowTitle, 300);
  const framework = clean(appIn.framework, 40);
  if (process) app.process = process;
  if (title) app.windowTitle = title;
  if (framework) app.framework = framework;
  const pid = intV(appIn.pid, 2147483647);
  if (pid !== null) app.pid = pid;
  // 顶层窗口句柄：进程号会复用、标题会被改，只有这个把手能把「被压着」和「关了」分开（F-003）
  const rootHwnd = clean(appIn.rootHwnd, 40);
  if (rootHwnd) app.rootHwnd = rootHwnd;
  ['elevated', 'elementAccess'].forEach((k) => {
    const b = boolish(appIn[k]);
    if (b !== null) app[k] = b;
  });
  if (Object.keys(app).length) out.app = app;

  const elIn = t.element || {};
  const el = {};
  [
    ['controlType', 40], ['automationId', 200], ['name', 300], ['className', 120],
    ['value', 2000], ['runtimeId', 120], ['nativeWindowHandle', 40],
  ].forEach((pair) => {
    const v = clean(elIn[pair[0]], pair[1]);
    if (v) el[pair[0]] = v;
  });
  const clickable = boolish(elIn.clickable);
  if (clickable !== null) el.clickable = clickable;
  const sib = intV(elIn.siblingIndex, 100000);
  if (sib !== null) el.siblingIndex = sib;
  const sibN = intV(elIn.siblingCount, 100000);
  if (sibN !== null) el.siblingCount = sibN;
  const rect = pickRect(elIn.rect);
  if (rect) el.rect = rect;
  if (Array.isArray(elIn.ancestors)) {
    el.ancestors = elIn.ancestors.slice(0, 6).map((a) => {
      const o = {};
      ['controlType', 'automationId', 'name', 'className'].forEach((k) => {
        const v = clean((a || {})[k], k === 'name' ? 300 : 200);
        if (v) o[k] = v;
      });
      const ai = intV((a || {}).siblingIndex, 100000);
      if (ai !== null) o.siblingIndex = ai;
      return o;
    });
    if (!el.ancestors.length) delete el.ancestors;
  }
  if (Object.keys(el).length > 1 || el.controlType) out.element = el;

  const rgIn = t.region || {};
  const rg = {};
  const rrect = pickRect(rgIn.rect);
  if (rrect) rg.rect = rrect;
  const scale = Number(rgIn.scale);
  if (Number.isFinite(scale) && scale >= 0.25 && scale <= 8) rg.scale = scale;
  const monitor = clean(rgIn.monitor, 60);
  if (monitor) rg.monitor = monitor;
  const hits = intV(rgIn.hitElements, 100000);
  if (hits !== null) rg.hitElements = hits;
  if (Object.keys(rg).length) out.region = rg;

  const txIn = t.text || {};
  const tx = {};
  const tv = clean(txIn.value, 4000);
  const ti = clean(txIn.inner, 4000);
  if (tv) tx.value = tv;
  if (ti) tx.inner = ti;
  if (Object.keys(tx).length) out.text = tx;

  const pgIn = t.page || {};
  const pg = {};
  ['route', 'label', 'selector', 'tag'].forEach((k) => {
    const v = clean(pgIn[k], k === 'label' ? 120 : k === 'tag' ? 40 : 300);
    if (v) pg[k] = v;
  });
  if (Object.keys(pg).length) out.page = pg;

  const flIn = t.file || {};
  const fl = {};
  const fp = clean(flIn.path, 500);
  if (fp) fl.path = fp;
  fl.kind = oneOf(['file', 'dir', 'unknown'], flIn.kind) || 'unknown';
  const line = intV(flIn.line, 10000000);
  if (line !== null) fl.line = line;
  if (fp) out.file = fl;

  return out;
}

// 文件类批注顺手补门牌：路径是现成的，别等 Agent 自己去猜它存不存在
function enrichProvenance(pv, target) {
  if (target.kind !== 'file' || !target.file || !target.file.path) return pv;
  if (pv.docs && pv.docs.length) return pv;
  const exists = fs.existsSync(target.file.path);
  const doc = { path: target.file.path, via: 'file-target', exists };
  if (target.file.line) doc.line = target.file.line;
  return Object.assign({}, pv, { docs: [doc] });
}

function buildAnnotation(input, opts) {
  const o = opts || {};
  const now = typeof o.now === 'function' ? o.now : () => new Date(o.now || Date.now());
  const i = input || {};
  const note = clean(i.note, MAX_NOTE + 1);
  if (!note) throw new Error('E_NOTE_REQUIRED');
  if (note.length > MAX_NOTE) throw new Error('E_NOTE_TOO_LONG');
  const intent = oneOf(INTENTS, i.intent, 40);
  if (!intent) throw new Error('E_INTENT');
  const source = oneOf(SOURCES, i.source, 20);
  if (!source) throw new Error('E_SOURCE');
  const target = buildTarget(i);
  const anchors = buildAnchors(target);
  const ts = new Date(now()).toISOString();
  const evidence = normalizeEvidence(i.evidence);
  const provenance = enrichProvenance(normalizeProvenance(i.provenance), target);
  const code = normalizeCode(i.code);
  const capture = buildCapture(i.capture, { target, evidence, provenance, code });
  const ann = {
    schema: SCHEMA_ID,
    id: clean(i.id, 40) || newId(ts),
    createdAt: ts,
    note,
    intent,
    source,
    status: oneOf(STATUSES, i.status, 20) || 'draft',
    target,
    anchors,
    capture,
  };
  if (Object.keys(evidence).length) ann.evidence = evidence;
  if (Object.keys(provenance).length) ann.provenance = provenance;
  if (Object.keys(code).length) ann.code = code;
  const live = normalizeLivecheck(i.livecheck);
  if (live) ann.livecheck = live;
  if (i.assets && typeof i.assets === 'object') {
    const a = {};
    Object.keys(i.assets).slice(0, 12).forEach((k) => {
      const name = safeFileName(i.assets[k]);
      if (name && ASSET_KEYS.indexOf(k) >= 0) a[k] = name;
    });
    if (Object.keys(a).length) ann.assets = a;
  }
  if (i.delivery && typeof i.delivery === 'object') ann.delivery = i.delivery;
  if (i.caps && typeof i.caps === 'object') {
    const c = {};
    Object.keys(i.caps).slice(0, 20).forEach((k) => {
      if (typeof i.caps[k] === 'boolean') c[clean(k, 40) || 'x'] = i.caps[k];
    });
    if (Object.keys(c).length) ann.caps = c;
  }
  const res = validate(loadSchema(), ann);
  if (!res.ok) {
    const err = new Error('E_SCHEMA_FAILED: ' + res.errors.slice(0, 5).join(' | '));
    err.errors = res.errors;
    throw err;
  }
  return ann;
}

function validateAnnotation(obj) {
  return validate(loadSchema(), obj);
}

module.exports = {
  SCHEMA_ID,
  FINGERPRINT_VERSION,
  MAX_NOTE,
  INTENTS,
  SOURCES,
  KINDS,
  STATUSES,
  ASSET_KEYS,
  loadSchema,
  anchorClass,
  ancestorPath,
  buildAnchors,
  buildTarget,
  buildAnnotation,
  validateAnnotation,
};
