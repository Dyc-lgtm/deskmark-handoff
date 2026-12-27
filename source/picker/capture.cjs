'use strict';
// 装袋截图：起 capture.ps1 把屏幕像素落成 PNG 进卷宗目录，再归一成 evidence.images。
// 立场（ADR-0004）：只有"按下那一刻"的入口许调它；发送链路一旦引用，卷宗就不再自包含（DM-007 拦）。
// 抓不到不炸流程：截图失败照样落一条 failed 记录，让包里明写缺了哪张、为什么缺。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { clean } = require('../core/norm.cjs');
const { validate } = require('../core/validate.cjs');
const { normalizeEvidence, buildCapture, imageDigest } = require('../core/packet.cjs');

const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const CAP = path.join(__dirname, 'capture.ps1');
const CAP_SCHEMA = path.join(__dirname, '..', 'schema', 'capture.schema.json');
const TIMEOUT_MS = 12000;
const DEFAULT_KINDS = 'target,context,window';

let capSchema = null;
function loadCaptureSchema() {
  if (!capSchema) capSchema = JSON.parse(fs.readFileSync(CAP_SCHEMA, 'utf8'));
  return capSchema;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function runCapture(opts) {
  const o = opts || {};
  const r = o.rect;
  const parts = r ? [num(r.x), num(r.y), num(r.w), num(r.h)] : [null, null, null, null];
  if (parts.some((v) => v === null)) {
    throw Object.assign(new Error('E_CAPTURE_RECT: 没有完整的屏幕矩形，截不了图'), { code: 'E_CAPTURE_RECT' });
  }
  if (!o.outDir) {
    throw Object.assign(new Error('E_CAPTURE_OUTDIR: 没给卷宗目录，图没处落'), { code: 'E_CAPTURE_OUTDIR' });
  }
  const args = [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', CAP,
    '-TargetJson', JSON.stringify({ x: Math.round(parts[0]), y: Math.round(parts[1]), w: Math.round(parts[2]), h: Math.round(parts[3]) }),
    '-OutDir', String(o.outDir),
    '-Kinds', String(o.kinds || DEFAULT_KINDS),
  ];
  const h = num(o.handle);
  if (h !== null && Number.isSafeInteger(h)) args.push('-Handle', String(h));
  // 定格流程：图从 freeze 那张已定格的帧里裁，不再回现场重截（卷宗要和用户点头的那一帧一致）
  if (o.fromPng) args.push('-FromPng', String(o.fromPng));
  const ctx = num(o.context);
  if (ctx !== null && ctx >= 0 && ctx <= 2000) args.push('-Context', String(Math.round(ctx)));
  // 离线的闸门靠这个注入口喂假读数（真截图要桌面会话，不能在没人值守的机器上赌）
  const run = (o.runner || spawnSync)(o.ps || PS, args, { encoding: 'utf8', windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
  if (run.error) throw new Error('E_PS_SPAWN: ' + run.error.message);
  const line = String(run.stdout || '').split(/\r?\n/).filter(Boolean).pop();
  if (run.status !== 0 || !line) {
    const err = (String(run.stderr || '').split(/\r?\n/).find((l) => l.indexOf('E_') >= 0) || '').trim();
    throw new Error('E_CAPTURE_FAILED' + (err ? ': ' + err : ' (exit ' + run.status + ')'));
  }
  let cap;
  try {
    cap = JSON.parse(line);
  } catch (_e) {
    throw new Error('E_CAPTURE_JSON: 截图探针回的不是 JSON');
  }
  const res = validate(loadCaptureSchema(), cap);
  if (!res.ok) {
    const e = new Error('E_CAPTURE_SCHEMA: ' + res.errors.slice(0, 3).join(' | '));
    e.errors = res.errors;
    throw e;
  }
  // 出这道门之前就把字节坐实：报了成功但盘上没有，当场改成 failed，别让下游拿着不存在的图当证据
  cap.images = stampImages(cap.images, o.outDir);
  return cap;
}

// 报了成功但盘上没有＝没拿到。以磁盘字节为准算 sha1，别拿探针自报的数当证据。
function stampImages(images, dir) {
  return (images || []).map((im) => {
    const o = Object.assign({}, im);
    if (o.failed) return o;
    let buf = null;
    try {
      buf = fs.readFileSync(path.join(dir, String(o.file)));
    } catch (_e) {
      buf = null;
    }
    if (!buf) {
      o.failed = true;
      o.marked = false;
      o.allBlack = false;
      o.reason = clean(o.reason, 120) + ' 截图报了成功，但卷宗目录里读不到这个文件';
      return o;
    }
    const d = imageDigest(buf);
    o.sha1 = d.sha1;
    o.bytes = d.bytes;
    return o;
  });
}

function toImages(cap, dir) {
  return normalizeEvidence({ images: stampImages(((cap || {}).images) || [], dir) }).images || [];
}

// 每张没拿到的图都要变成一条"缺什么"，否则包面上看不出少了东西
function degradedOf(cap) {
  const out = [];
  (((cap || {}).images) || []).forEach((im) => {
    const kind = (im || {}).kind;
    if (!kind) return;
    const reason = clean(im.reason, 200);
    if (im.failed) out.push({ item: 'image.' + kind, reason: reason || '截图失败，未说明原因' });
    else if (im.allBlack) out.push({ item: 'image.' + kind, reason: reason || '整帧全黑，系统禁止抓取' });
  });
  return out;
}

// 一步到位：截图 → 落进这条批注的目录 → 回写 evidence.images 与 capture。
// 返回 patched 后的标注；探针整个挂了也不炸，只把失败原因记成缺失。
function captureInto(store, ann, opts) {
  const o = opts || {};
  const dir = store.dirOf(ann.id);
  let cap;
  try {
    cap = runCapture({ rect: o.rect, handle: o.handle, outDir: dir, kinds: o.kinds, context: o.context, ps: o.ps, runner: o.runner, fromPng: o.fromPng });
  } catch (e) {
    cap = { tookMs: 0, images: String(o.kinds || DEFAULT_KINDS).split(',').map((k) => ({ kind: k.trim(), file: k.trim() + '.png', failed: true, reason: clean(e.message, 200) })) };
  }
  const images = toImages(cap, dir);
  // 建档那一刻"还没截图"是事实，装袋之后就变成假话了——image.* 一律由这次重算，别把旧条目带过来
  const prior = (((ann.capture || {}).degraded) || []).filter((d) => d && d.item && d.reason && d.item.indexOf('image.') !== 0);
  const degraded = prior.concat(degradedOf(cap));
  // capture.tookMs 的口径是「从取元素到写盘」，不是只算截图这一腿——只报截图会把 2s 的链路说成 0.3s
  const baseMs = Math.max(0, Number(((ann.capture || {}).tookMs)) || 0);
  const capMs = Math.max(0, Number(cap.tookMs) || 0);
  const saved = store.patch(ann.id, (x) => {
    x.evidence = Object.assign({}, x.evidence, { images });
    x.capture = buildCapture({ tookMs: baseMs + capMs, degraded }, {
      target: x.target,
      evidence: x.evidence,
      provenance: x.provenance,
      code: x.code,
    });
    return x;
  });
  return { dir, images, cap, ann: saved };
}

if (require.main === module) {
  const { parseArgs } = require('../core/args.cjs');
  const a = parseArgs(process.argv.slice(2));
  const pt = String(a.kv.rect || '').split(',').map(Number);
  try {
    const out = runCapture({ rect: { x: pt[0], y: pt[1], w: pt[2], h: pt[3] }, handle: a.kv.handle, outDir: a.kv.out || path.join(__dirname, '..', 'var', 'out', 'shots'), kinds: a.kv.kinds });
    process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  } catch (e) {
    process.stdout.write('截图失败：' + e.message + '\n');
    process.exitCode = 2;
  }
}

module.exports = { runCapture, toImages, stampImages, degradedOf, captureInto, loadCaptureSchema, DEFAULT_KINDS };
