'use strict';
// 截图装袋契约（离线腿）：只喂假读数，不打真屏幕——闸门要能在任何人机器上跑，含没有可抓窗口的机器。
// 真屏幕的活体读数记在 picker/README.md 的验收表里，两回事，别互相冒充。
const fs = require('fs');
const path = require('path');
const { createSuite, tmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { createStore } = require('../core/store.cjs');
const { buildCapture } = require('../core/packet.cjs');
const { runCapture, stampImages, toImages, degradedOf, captureInto, loadCaptureSchema } = require('./capture.cjs');

const t = createSuite('picker/capture');
const root = tmpDir('cap');
fs.mkdirSync(root, { recursive: true });

const rect = { x: 100, y: 120, w: 200, h: 60 };

// 入口把不住就别起进程：缺矩形/缺目录各自炸自己的码
t.throws(() => runCapture({ rect: null, outDir: root }), 'E_CAPTURE_RECT', '没有矩形就不许起截图探针');
t.throws(() => runCapture({ rect: { x: 1, y: 2, w: 3 }, outDir: root }), 'E_CAPTURE_RECT', 'w/h 缺失算没有矩形');
t.throws(() => runCapture({ rect }), 'E_CAPTURE_OUTDIR', '没给卷宗目录，图无处可落');

// 落盘的字节才是证据：自报 bytes 与盘上不一致时以盘上为准，并留下 sha1 让接手的人能复算
fs.writeFileSync(path.join(root, 'target.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), 'utf8');
const claimed = [{ kind: 'target', file: 'target.png', bytes: 999999, marked: false }, { kind: 'window', file: 'window.png', bytes: 12 }];
const stamped = stampImages(claimed, root);
t.eq(stamped[0].bytes, 7, '盘上只有 7 字节就写 7，不信探针自报');
t.ok(/^sha1:[0-9a-f]{40}$/.test(stamped[0].sha1), '抓到图就带 sha1，接收方能验没被换过');
t.eq(stamped[0].failed, undefined, '真落盘的不算失败');
t.eq(stamped[1].failed, true, '报成功但目录里没这个文件＝没拿到');
t.ok(/读不到这个文件/.test(stamped[1].reason), '这种情况要把话说明白，不许留空当"抓到了"');

// 全黑帧＝系统禁止抓取，等同没拿到，且要留住原因
const cap = {
  capture: 'deskmark.capture/1',
  tookMs: 41,
  images: [
    { kind: 'target', file: 'target.png', w: 200, h: 60, marked: false },
    { kind: 'context', file: 'context.png', w: 640, h: 500, marked: true, failed: true, reason: 'region too big for one shot (9000x9000)' },
    { kind: 'window', file: 'window.png', w: 900, h: 600, marked: true, allBlack: true, reason: 'whole frame is black' },
  ],
};
const imgs = toImages(Object.assign({}, cap, { images: [cap.images[0]] }), root);
t.eq(imgs.length, 1, '归一化只留能落盘的');
t.eq(imgs[0].kind, 'target', 'kind 原样带过去，渲染层靠它配人话');
const deg = degradedOf(cap);
t.eq(deg.map((d) => d.item).join(','), 'image.context,image.window', '每张没拿到的图都要变成一条缺失');
t.ok(/too big/.test(deg[0].reason), '探针给的具体原因要留着，别被内核的泛化说法盖掉');

// 整条截图挂了（探针不存在）也必须照样成包——批注丢了才是大事
const store = createStore({ root });
const ann = store.add({
  note: '这个按钮点了没反应',
  intent: 'fix',
  source: 'picker',
  target: { kind: 'uia', app: { process: 'notepad', elementAccess: true }, element: { controlType: 'Button', name: '确定', rect }, region: { rect, scale: 1.25, monitor: '\\\\.\\DISPLAY1' } },
});
const dead = captureInto(store, ann, { rect, ps: path.join(root, 'no-such-powershell.exe') });
t.ok(dead.images.every((i) => i.failed), '探针起不来时图片条目全记失败，不许留空表');
t.eq(dead.ann.capture.complete, false, '没拿到图就不许说这个包齐了');
t.ok(dead.ann.capture.degraded.some((d) => d.item === 'image.target'), '缺失清单要点名 image.target');
t.eq(fs.existsSync(path.join(store.dirOf(ann.id), 'annotation.json')), true, '截图失败也要把卷宗留住');
const onDisk = store.read(ann.id);
t.eq(onDisk.evidence.images.length, dead.images.length, '缺失记录真回写进卷宗，不只是返回值好看');

// 有图有真相时：capture.complete 由缺失推导，不靠调用方自觉
fs.writeFileSync(path.join(store.dirOf(ann.id), 'window.png'), Buffer.from([1, 2, 3, 4]), 'utf8');
const full = buildCapture({ tookMs: 20, degraded: degradedOf(cap) }, {
  target: ann.target,
  evidence: { images: [{ file: 'target.png', kind: 'target' }, { file: 'context.png', kind: 'context', failed: true }, { file: 'window.png', kind: 'window', allBlack: true }] },
});
t.eq(full.complete, false, 'context 失败 + window 全黑，这个包不能算齐');
t.ok(full.degraded.some((d) => d.item === 'image.context'), '缺失项名要和渲染层"缺 image.xxx"的说法对得上');
const only = buildCapture({ tookMs: 9 }, { target: ann.target, evidence: { images: [{ file: 'target.png', kind: 'target' }] } });
t.ok(only.degraded.some((d) => d.item === 'image.window'), '只有目标特写时也要点名缺整窗图');

// tookMs 的口径是「取元素 + 装袋」两段相加，不是只报截图那一腿（只报截图会把 2s 的链路说成 0.3s）
const timed = store.add({
  note: '耗时台账',
  intent: 'reference',
  source: 'picker',
  target: { kind: 'uia', app: { process: 'notepad', elementAccess: true }, element: { controlType: 'Button', name: '确定', rect } },
  capture: { tookMs: 1234 },
});
t.eq(timed.capture.tookMs, 1234, '建档时先记下取元素这段的墙钟');
const tallied = captureInto(store, timed, { rect, ps: path.join(root, 'no-such-powershell.exe') });
t.ok(tallied.ann.capture.tookMs >= 1234, '装袋回写时只准往上加，不许把前面那段抹掉');

// 装袋成功必须把"建档那一刻还没截图"的旧账冲掉——同一个文件里既写着三张图齐、又写着"没有任何截图"，就是骗人
const stale = store.add({
  note: '装袋后台账要跟着变',
  intent: 'reference',
  source: 'picker',
  target: { kind: 'uia', app: { process: 'a.exe', elementAccess: true }, element: { controlType: 'Button', name: '确定', rect }, region: { rect, scale: 1.25, monitor: '\\\\.\\DISPLAY1' } },
  capture: { tookMs: 700, degraded: [{ item: 'provenance.url', reason: '标题里没有链接' }] },
});
t.ok(stale.capture.degraded.some((d) => d.item === 'image.target'), '建档时确实记了"还没截图"');
const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000078000000500802000000', 'hex');
const shot = (exe, args) => {
  const dir = args[args.indexOf('-OutDir') + 1];
  ['target', 'context', 'window'].forEach((k) => fs.writeFileSync(path.join(dir, k + '.png'), png));
  return {
    status: 0,
    stderr: '',
    stdout: JSON.stringify({ capture: 'deskmark.capture/1', tookMs: 330, images: [
      { kind: 'target', file: 'target.png', w: 120, h: 80 },
      { kind: 'context', file: 'context.png', w: 560, h: 520, marked: true },
      { kind: 'window', file: 'window.png', w: 640, h: 420, marked: true },
    ] }) + '\n',
  };
};
const fresh = captureInto(store, stale, { rect, runner: shot });
t.eq(fresh.ann.evidence.images.length, 3, '三张图都进卷宗');
t.ok(!fresh.ann.capture.degraded.some((d) => d.item.indexOf('image.') === 0), '图齐了就不该再留任何 image.* 缺失');
t.ok(fresh.ann.capture.degraded.some((d) => d.item === 'provenance.url'), '非截图那段的缺失原因要原样留着');
t.ok(fresh.ann.capture.tookMs >= 700, '耗时是累加不是覆盖');

// 契约文件真在被消费（DM-004）：schema 读不出来或形状不对，宁可炸也不要装好
const schema = loadCaptureSchema();
t.eq(schema.$id, 'deskmark.capture/1', 'capture 契约有版本，消费方能判版本');
t.eq(schema.properties.images.items.required.join(','), 'kind,file', '每张图最少要有 kind 与 file');

rmrf(root);
t.eq(fs.existsSync(root), false, '临时目录用完清掉');
t.done();
