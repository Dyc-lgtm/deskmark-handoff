'use strict';
// v1 → v2 读迁移：抽屉里的旧批注要能在新契约下继续用，但不留两套写入格式并存（ADR-0004 代价 3）。
// 迁移只做「把旧事实翻译成新技术字段」，不编造旧版本没抓到的证据——缺的就写进 capture.degraded 明说。
const { clean, oneOf, safeFileName, normName, sha1Hex, STATUSES } = require('./norm.cjs');
const { LIVE_STATES } = require('./packet.cjs');

const V1_ID = 'deskmark.annotation/1';
const DELIVERY_RESULTS = ['delivered', 'rendered', 'failed'];
// v1 的 result 讲的是"元素还活不活"，v2 讲的是"投递成没成"，两套语义不能平移
const V1_RESULT_NOTE = {
  hit: 'v1 回执「现场命中」',
  moved: 'v1 回执「现场位置已变」',
  dead: 'v1 回执「现场判死」',
  unknown: 'v1 回执「未确认」',
};
// v1 的 delivery.result 其实是现场状态，逐字翻译成 v2 的五态，不做美化
const V1_LIVE_STATE = { hit: 'present', moved: 'moved', dead: 'gone', unknown: 'unknown' };

function isV1(obj) {
  return !!(obj && obj.schema === V1_ID);
}

function needsMigration(obj) {
  return !!(obj && obj.schema !== 'deskmark.annotation/2');
}

function migrateDeliveryV1(d) {
  if (!d || typeof d !== 'object') return null;
  const last = d.last && typeof d.last === 'object' ? d.last : null;
  const out = {};
  if (last) {
    const old = clean(last.result, 20);
    const mapped = {
      at: clean(last.at, 40) || '1970-01-01T00:00:00.000Z',
      channel: oneOf(['clipboard', 'file', 'drag', 'mcp', 'harness', 'http'], last.channel),
      result: 'rendered',
      target: clean(last.target, 200),
      note: (V1_RESULT_NOTE[old] || 'v1 回执「' + (old || '未知') + '」') + '；v1 的通道动作并未真正执行，只出了正文',
      elapsedMs: Number.isFinite(Number(last.elapsedMs)) ? Math.max(0, Math.round(Number(last.elapsedMs))) : undefined,
    };
    Object.keys(mapped).forEach((k) => {
      if (mapped[k] !== undefined && mapped[k] !== '') out[k] = mapped[k];
    });
    if (!out.channel) out.channel = 'file';
  }
  const history = Array.isArray(d.history) ? d.history.slice(0, 50).filter((x) => x && typeof x === 'object') : [];
  if (!Object.keys(out).length && !history.length) return null;
  const res = { history };
  if (Object.keys(out).length) res.last = out;
  return res;
}

// v1 把「现场核对结论」塞在 delivery.last.result/matched 里，v2 拆成独立的 livecheck。
// 翻译而不是丢弃：那条 matched 原文是当时命中了什么控件的唯一痕迹（F-003 就是靠它暴露的）。
// basis 一律记 none：v1 的判定口径（像素位置一致即算命中）已经废除，事实保留但不背书。
function livecheckFromV1(d) {
  const last = d && d.last && typeof d.last === 'object' ? d.last : null;
  if (!last) return null;
  const old = clean(last.result, 20).toLowerCase();
  const state = V1_LIVE_STATE[old];
  const detail = clean(last.matched, 300);
  if (!state && !detail) return null;
  const out = {
    at: clean(last.at, 40) || '1970-01-01T00:00:00.000Z',
    state: state || 'unknown',
    basis: 'none',
    detail: 'v1 现场判定（口径已废除，不作命中依据）：' + (detail || old || '未记录'),
  };
  if (Number.isFinite(Number(last.elapsedMs))) out.tookMs = Math.max(0, Math.round(Number(last.elapsedMs)));
  return out;
}

// v1 的强度档位比 v2 多一个自造的 identity（控件身份相同），且老数据里什么脏值都可能出现
const V1_STRENGTH = { identity: 'strong' };
const STRENGTHS = ['exact', 'strong', 'weak', 'pixel-only'];

function migrateAnchorsV1(a, notes) {
  const anchors = a && typeof a === 'object' ? Object.assign({}, a) : {};
  anchors.fingerprintVersion = 1;
  const rawStrength = clean(anchors.strength, 40).toLowerCase();
  if (!rawStrength) {
    anchors.strength = 'pixel-only';
    notes.push('强度缺失 → pixel-only');
  } else if (V1_STRENGTH[rawStrength]) {
    anchors.strength = V1_STRENGTH[rawStrength];
    notes.push('v1 强度「' + rawStrength + '」→ ' + anchors.strength + '：v2 档位里没有「身份相同」这一档');
  } else if (STRENGTHS.indexOf(rawStrength) < 0) {
    anchors.strength = 'weak';
    notes.push('v1 强度「' + rawStrength + '」不认识 → weak（宁可不背书）');
  }
  anchors.reason = clean(anchors.reason, 200) || 'v1 记录，强度口径未复查';
  const parts = anchors.parts && typeof anchors.parts === 'object' ? Object.assign({}, anchors.parts) : {};
  // v1 把可见文字算进了指纹：改一个字就漂移，这类指纹在 v2 里不再单独作为命中依据
  const name = clean(parts.name, 120);
  delete parts.name;
  if (name && !parts.textHint) parts.textHint = normName(name);
  ['className', 'automationId', 'controlType', 'framework', 'ancestorPath', 'structurePath'].forEach((k) => {
    if (parts[k] === undefined || parts[k] === '') delete parts[k];
    else parts[k] = clean(parts[k], k === 'ancestorPath' || k === 'structurePath' ? 400 : 200);
  });
  if (Object.keys(parts).length) anchors.parts = parts;
  else delete anchors.parts;
  const legacy = clean(anchors.fingerprint, 120);
  // 契约要求 anchors.fingerprint 必填且是 sha1 摘要：旧记录没算过或算得不成形的，拿 v1 已存的字段补一个留档值。
  // 它不是新证据（内容全是旧字段），且 fingerprintVersion=1 让它进不了 v2 的命中判定腿。
  if (!/^sha1:[0-9a-f]{40}$/.test(legacy)) {
    anchors.fingerprint = sha1Hex('v1:' + JSON.stringify(parts) + ':' + (parts.ancestorPath || ''));
    notes.push(legacy ? '旧指纹「' + legacy.slice(0, 24) + '」不是摘要格式，按 v1 字段补算留档' : '旧记录无指纹：按 v1 字段补算摘要仅作留档，不参与命中判定');
  }
  return anchors;
}

function migrateV1(obj) {
  const notes = [];
  const src = obj || {};
  const rawStatus = clean(src.status, 20).toLowerCase();
  const out = {
    schema: 'deskmark.annotation/2',
    id: clean(src.id, 40),
    createdAt: clean(src.createdAt, 40),
    note: clean(src.note, 4000),
    intent: clean(src.intent, 40),
    source: clean(src.source, 20),
    status: oneOf(STATUSES, src.status, 20),
    target: src.target && typeof src.target === 'object' ? src.target : { kind: 'region' },
    anchors: migrateAnchorsV1(src.anchors, notes),
  };
  if (clean(src.updatedAt, 40)) out.updatedAt = clean(src.updatedAt, 40);
  if (!out.status) {
    // v1 的 dead 是「现场判死」，v2 里这个概念已经废除：档案只会被归档，不会被界面变化标死
    out.status = rawStatus === 'dead' ? 'archived' : 'draft';
    notes.push(rawStatus === 'dead' ? '状态 dead → archived：桌面变化不再把档案标死（ADR-0004）' : '状态缺失或非法 → draft');
  }
  out.capture = {
    at: out.createdAt || new Date().toISOString(),
    degraded: [{ item: 'evidence', reason: 'v1 记录：当时只存了探针快照，没有截图、门牌与源码取证' }],
    complete: false,
  };
  const assets = {};
  if (src.assets && typeof src.assets === 'object') {
    Object.keys(src.assets).slice(0, 12).forEach((k) => {
      const name = safeFileName(src.assets[k]);
      if (name) assets[k] = name;
    });
  }
  if (Object.keys(assets).length) out.assets = assets;
  const delivery = migrateDeliveryV1(src.delivery);
  if (delivery) out.delivery = delivery;
  if (src.caps && typeof src.caps === 'object') out.caps = src.caps;
  if (src.livecheck && oneOf(LIVE_STATES, src.livecheck.state, 20)) {
    out.livecheck = src.livecheck;
  } else {
    const derived = livecheckFromV1(src.delivery);
    if (derived) {
      out.livecheck = derived;
      notes.push('v1 的现场结论挪进 livecheck（basis=none）：档案不再被桌面变化判死');
    }
  }
  notes.push('补 capture 台账（v1 无取证记录）');
  return { obj: out, notes };
}

// 入口：任何从磁盘读出来的东西先过这里；已是 v2 就原样返回，坏数据报出来而不是静默改
function migrate(obj) {
  if (!obj || typeof obj !== 'object') return { obj: obj, notes: [], error: 'E_NOT_AN_OBJECT' };
  if (obj.schema === 'deskmark.annotation/2') return { obj, notes: [] };
  if (isV1(obj)) return migrateV1(obj);
  return { obj, notes: [], error: 'E_UNKNOWN_SCHEMA_VERSION:' + clean(obj.schema, 60) };
}

module.exports = { migrate, migrateV1, needsMigration, isV1, V1_ID };
