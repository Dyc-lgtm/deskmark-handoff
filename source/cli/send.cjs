'use strict';
// 本机投递编排：读匣子里的那条卷宗 → 出正文 → 落包 → 记投递回执。
// v2 铁律（ADR-0004）：这条链路上**绝不出现现场探针**。批注进了匣子就与桌面无关，
// 窗口关了、页面跳走了都要照样能发——现场核对请走 cli/locate.cjs（显式调用）。
const path = require('path');
const { parseArgs } = require('../core/args.cjs');
const { toMarkdown, toPlainText, RESULT_CN } = require('../core/render.cjs');
const { createStore, defaultRoot, CHANNELS } = require('../core/store.cjs');
const { clean } = require('../core/norm.cjs');

// 通道动作没真执行前，回执只能说 rendered，不能说 delivered（不造假）
const PASSIVE_CHANNELS = ['file', 'drag'];

function buildBody(ann, dir, plain) {
  if (!ann || !ann.id) throw new Error('E_NO_ANNOTATION：没有批注对象，出不了正文（不许用空串冒充"发送成功"）');
  return plain ? toPlainText(ann, { dir }) : toMarkdown(ann, { dir });
}

// 被动通道＝"东西放在那儿等人拿"，所以必须留下一个真能拿的物件：一份 ZIP。
// 顺序讲清楚：先把正文写成 annotation.md，再打包，最后记回执——包里那份 md 与磁盘上那份字节一致。
function maybeBundle(store, id, channel, body) {
  if (PASSIVE_CHANNELS.indexOf(channel) < 0) return null;
  try {
    if (body) store.writeAsset(id, 'annotation.md', body);
    return Object.assign({ ok: true }, store.bundle(id));
  } catch (e) {
    return { ok: false, error: clean(e.message, 200) || '未知原因' };
  }
}

function sendOne(opts) {
  const o = opts || {};
  const store = o.store || createStore({ root: o.root || defaultRoot() });
  const c = clean(o.channel, 20).toLowerCase();
  const channel = CHANNELS.indexOf(c) >= 0 ? c : 'file';
  const started = Date.now();
  const { ann, notes } = store.readMigrated(o.id);
  const dir = store.dirOf(ann.id);
  const body = buildBody(ann, dir, o.plain);
  const bundle = maybeBundle(store, ann.id, channel, body);
  const packed = !!bundle && bundle.ok;
  let note;
  if (!body) {
    note = '正文没出来';
  } else if (PASSIVE_CHANNELS.indexOf(channel) >= 0) {
    note = packed
      ? '已出正文与包（' + bundle.asset + '），等人或 Agent 取用（未确认对方收到）'
      : '已出正文，包没打成：' + ((bundle && bundle.error) || '未知原因') + '（未确认对方收到，可整份拖目录）';
  } else {
    note = channel + ' 通道的真投递动作还没接入，本次只落正文与卷宗';
  }
  const files = ['annotation.json', 'annotation.md'];
  if (packed) files.push(bundle.asset);
  const next = store.recordDelivery(ann.id, {
    channel,
    result: body ? 'rendered' : 'failed',
    target: clean(o.target, 200) || 'local-cli',
    note,
    body,
    elapsedMs: Date.now() - started,
    files,
  });
  return {
    ann: next,
    body,
    dir,
    bundle,
    root: store.root,
    migrated: notes,
    elapsedMs: Date.now() - started,
  };
}

function main() {
  const { parseArgs } = require('../core/args.cjs');
  const a = parseArgs(process.argv.slice(2));
  if (!a.kv.id) {
    const { items, broken } = createStore({}).list();
    process.stdout.write('用法：node cli/send.cjs --id=<批注号> [--channel=file|drag|clipboard|mcp|harness|http] [--plain]\n');
    process.stdout.write('匣子现有 ' + items.length + ' 条' + (broken.length ? '（' + broken.length + ' 条读坏了）' : '') + '：'
      + items.slice(0, 8).map((x) => x.id + '(' + x.status + ')').join(', ') + '\n');
    process.exitCode = items.length ? 0 : 1;
    return;
  }
  let r;
  try {
    r = sendOne({ id: a.kv.id, channel: a.kv.channel, target: a.kv.to, plain: !!a.flags.plain });
  } catch (e) {
    process.stdout.write('发送失败：' + e.message + '\n');
    process.exitCode = 1;
    return;
  }
  const last = r.ann.delivery.last;
  process.stdout.write('回执：' + (RESULT_CN[last.result] || last.result) + '（' + last.note + '，' + r.elapsedMs + 'ms，不扫桌面）\n');
  process.stdout.write('状态：' + r.ann.status + ' → 包目录 ' + r.dir + '\n');
  if (r.migrated.length) process.stdout.write('旧记录已迁移：' + r.migrated.join('；') + '\n');
  if (r.bundle && r.bundle.ok) {
    process.stdout.write('整份包：' + r.bundle.path + '（' + Math.max(1, Math.round(r.bundle.size / 1024)) + ' KB，' + r.bundle.entries.length + ' 个文件）\n');
    process.stdout.write('把这条丢给 Agent：拖上面那个 .zip（或 ' + r.dir + ' 整个文件夹）\n\n');
  } else {
    if (r.bundle) process.stdout.write('包没打成：' + r.bundle.error + '（正文与图仍在目录里，拖文件夹照样能用）\n');
    process.stdout.write('把这条丢给 Agent：拖 ' + r.dir + ' 整个文件夹（或里面的 annotation.md）\n\n');
  }
  process.stdout.write(r.body);
}

if (require.main === module) main();

module.exports = { sendOne, buildBody };
