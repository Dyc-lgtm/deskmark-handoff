'use strict';
// 匣子落盘契约（v2）：一条批注＝一个目录、原子写、坏件要看得见、回执只记投递不判元素生死。
const fs = require('fs');
const path = require('path');
const { createSuite, tmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { createStore, safeId, assetName, CHANNELS, RESULTS } = require('./store.cjs');

const t = createSuite('core/store');
const root = tmpDir('store');
const store = createStore({ root, now: () => new Date('2026-12-27T08:00:00.000Z') });

const target = {
  kind: 'uia',
  app: { process: 'explorer.exe', pid: 1, framework: 'Win32', elementAccess: true },
  element: { controlType: 'Button', automationId: 'start', name: '开始', className: 'Button' },
};

const ann = store.add({ note: '开始菜单这里少一项', intent: 'fix', source: 'picker', target });
t.ok(/^dm-[0-9]{8}-[0-9a-f]{6}$/.test(ann.id), '落盘 id 合法');
t.eq(fs.existsSync(path.join(root, ann.id, 'annotation.json')), true, '一条批注就是一个目录');
const raw = fs.readFileSync(path.join(root, ann.id, 'annotation.json'), 'utf8');
t.ok(raw.endsWith('\n'), '文件末尾留一个空行');
t.ok(raw.indexOf('\r') < 0, '落盘 LF，不带 CRLF');
t.eq(JSON.parse(raw).schema, 'deskmark.annotation/2', '新记录一律落 v2');

// Windows 上 POSIX mode 恒为 666，权限靠目录 ACL，不是文件位——拿它断言等于断空气。
// 所以这里只读数不判红；真正的权限验收要到分发阶段用 icacls 现扫（记在 picker/README 的活体表里）。
const mode = fs.statSync(path.join(root, ann.id, 'annotation.json')).mode & 0o777;
if (process.platform === 'win32') {
  process.stdout.write('  i Windows 实测 mode=' + mode.toString(8) + '（POSIX 位在此无意义，不作断言；分发前用 icacls 验 ACL）\n');
} else {
  t.eq(mode, 0o600, 'POSIX 上真源文件必须 0600');
}

const back = store.read(ann.id);
t.eq(back.note, '开始菜单这里少一项', '读回来内容一致');
t.eq(back.status, 'draft', '新建默认 draft');

t.throws(() => store.read('dm-20261227-aaaaaa'), 'E_ANNOTATION_NOT_FOUND', '读不存在的要报未找到');
t.throws(() => safeId('../evil'), 'E_BAD_ID', 'id 正则挡住路径穿越');
t.throws(() => assetName('../../x.md'), 'E_ASSET_NAME', '资产名不许穿越');
t.throws(() => store.add({ note: 'x', intent: 'fix', source: 'picker', target: { kind: 'nope' } }), 'E_TARGET_KIND', '非法对象不落盘');

// 坏件不许静默消失
const brokenId = 'dm-20261227-b0b0b0';
fs.mkdirSync(path.join(root, brokenId), { recursive: true });
fs.writeFileSync(path.join(root, brokenId, 'annotation.json'), '{ 这不是 json', 'utf8');
const listed = store.list();
t.eq(listed.items.length, 1, '坏件不进 items');
t.eq(listed.broken.length, 1, '坏件进 broken 并报出来');
t.ok(listed.broken[0].id === brokenId && /E_STORE_CORRUPT/.test(listed.broken[0].error), 'broken 带 id 与错误码');
const c = store.counts();
t.eq(c.broken, 1, 'counts 里坏件有数');
t.eq(c.draft, 1, 'counts 只数好件');

// 读盘先迁移：v1 记录照样能读、能发，但内存里只有一种形状；读本身不回写
const V1 = require('./fixtures/annotation-v1.json');
const v1Id = V1.id;
const v1Dir = path.join(root, v1Id);
fs.mkdirSync(v1Dir, { recursive: true });
fs.writeFileSync(path.join(v1Dir, 'annotation.json'), JSON.stringify(V1, null, 2) + '\n', 'utf8');
const m1 = store.readMigrated(v1Id);
t.eq(m1.ann.schema, 'deskmark.annotation/2', 'v1 读进来就是 v2 形状');
t.eq(m1.ann.anchors.parts.textHint, '状态栏', 'v1 的 parts.name 挪进 textHint，不再参与身份');
t.eq(m1.ann.status, 'archived', 'v1 的 dead 翻成 archived：界面改版不判死档案');
t.eq(m1.ann.delivery.last.result, 'rendered', 'v1 的现场结论改成投递语义');
t.eq(m1.ann.livecheck.state, 'gone', 'v1 的 result:dead 落进 livecheck，事实留着但不背书');
t.eq(m1.ann.livecheck.basis, 'none', 'v1 的命中口径（像素一致）已废除，basis 只能是 none');
t.ok(m1.notes.length >= 1, '迁移要留下来说明');
t.eq(JSON.parse(fs.readFileSync(path.join(v1Dir, 'annotation.json'), 'utf8')).schema, 'deskmark.annotation/1', '读盘不改盘');
const up = store.upgrade(v1Id);
t.eq(up.notes.length >= 1, true, 'upgrade 返回同一批说明');
t.eq(JSON.parse(fs.readFileSync(path.join(v1Dir, 'annotation.json'), 'utf8')).schema, 'deskmark.annotation/2', '显式 upgrade 才回写');
t.eq(store.read(v1Id).anchors.parts.name, undefined, '回写后磁盘上也只剩 textHint');
t.eq(store.read(v1Id).delivery.last.matched, undefined, 'matched 不再留在投递回执里');

// 未知 schema 版本要报，不能当 v2 硬读
const futureId = 'dm-20261227-ffffff';
fs.mkdirSync(path.join(root, futureId), { recursive: true });
fs.writeFileSync(path.join(root, futureId, 'annotation.json'), JSON.stringify({ schema: 'deskmark.annotation/9', id: futureId }), 'utf8');
const listedFuture = store.list();
t.ok(listedFuture.broken.some((b) => b.id === futureId && /E_STORE_VERSION/.test(b.error)), '没见过的契约版本进 broken 并报版本号');

// 投递回执（v2）：delivered/rendered/failed，与元素活没活无关
const sent = store.recordDelivery(ann.id, {
  channel: 'mcp',
  result: 'rendered',
  target: 'session-77',
  note: '通道回执还没接入，本次只落正文',
  body: '# 卷宗\n',
  files: ['target.png'],
  elapsedMs: 42,
});
t.eq(sent.status, 'sent', 'rendered 之后状态转 sent');
t.eq(sent.delivery.last.channel, 'mcp', '记录通道');
t.eq(sent.delivery.last.result, 'rendered', '记录结果');
t.eq(sent.delivery.last.note, '通道回执还没接入，本次只落正文', '没坐实的缘由要写明白');
t.ok(sent.delivery.last.files.indexOf('annotation.md') >= 0, '正文落了盘就记进回执文件表');
t.eq(fs.existsSync(path.join(root, ann.id, 'annotation.md')), true, '附属文件写在同一目录，整体可拖走');
t.eq(sent.delivery.history.length, 1, '历史一条');
t.ok(sent.delivery.history[0].dir, '历史带目录，事后能找到那次的包');
t.throws(() => store.recordDelivery(ann.id, { channel: 'carrier', result: 'rendered' }), 'E_CHANNEL', '未知通道要挡');
t.throws(() => store.recordDelivery(ann.id, { channel: 'mcp', result: 'verified' }), 'E_RESULT', '未知结果要挡（不许自造"已验证"）');
t.throws(() => store.recordDelivery(ann.id, { channel: 'mcp', result: 'hit' }), 'E_RESULT', 'v1 的 hit 已退役，不再接受');
t.throws(() => store.recordDelivery(ann.id, { channel: 'mcp', result: 'rendered', writeAssets: { '../../x.md': 'a' } }), 'E_ASSET_NAME', '资产名不许穿越');

// failed 不把批注推出去：没投出去的东西不该出现在「已发送」里
const fail = store.add({ note: '这条投不出去', intent: 'repro', source: 'picker', target });
const failAfter = store.recordDelivery(fail.id, { channel: 'clipboard', result: 'failed', note: '剪贴板被占用' });
t.eq(failAfter.status, 'draft', 'failed 之后仍是 draft，等人重投');
t.eq(failAfter.delivery.last.result, 'failed', '失败也留痕');
t.ok(failAfter.updatedAt, '状态变更要写 updatedAt');

// 现场核对结论走 patch 落 livecheck，与投递回执互不干涉
const checked = store.patch(fail.id, (cur) => {
  cur.livecheck = { at: '2026-12-27T09:00:00.000Z', state: 'gone', basis: 'identity', detail: '应用还开着，界面里已经找不到' };
  return cur;
});
t.eq(checked.livecheck.state, 'gone', '五态现场核对能落盘');
t.eq(checked.status, 'draft', '核对结论不改投递状态（卷宗不判死）');
t.throws(
  () => store.patch(fail.id, (cur) => { cur.status = 'dead'; return cur; }),
  'E_SCHEMA_FAILED',
  '已退役的 dead 状态写不进去（v2 只剩 draft/sent/archived）'
);

// 多次投递：历史封顶 50
const many = store.add({ note: '压历史', intent: 'reference', source: 'text', target });
for (let i = 0; i < 55; i += 1) store.recordDelivery(many.id, { channel: 'file', result: 'delivered', target: 'x' + i });
t.eq(store.read(many.id).delivery.history.length, 50, '历史上限 50');
t.eq(store.read(many.id).delivery.history[0].target, 'x54', '最新的排前面');

// 资产
t.eq(store.hasAsset(ann.id, 'annotation.md'), true, 'hasAsset 认得已写的件');
t.eq(store.hasAsset(ann.id, 'target.png'), false, '没抓的图就报没抓');
t.eq(path.basename(store.writeAsset(ann.id, 'target.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))), 'target.png', '图片按原名落盘');
t.eq(store.hasAsset(ann.id, 'target.png'), true, '二进制件同样走白名单');
t.throws(() => store.writeAsset(ann.id, 'payload.exe', 'x'), 'E_ASSET_NAME', '只允许白名单扩展名');

// 清单排序＝最近动过的在最前（id 里的十六进制是随机的，按 id 排等于乱序）。
// 单独开一个空匣子测：别的抽屉里已有真 now 的件，混在一起排不出谁该在最上面。
const oroot = tmpDir('order');
const ostore = createStore({ root: oroot });
const oFirst = ostore.add({ note: '先圈的', intent: 'reference', source: 'text', target });
const oSecond = ostore.add({ note: '后圈的', intent: 'reference', source: 'text', target });
function stamp(storeRoot, id, when) {
  fs.utimesSync(path.join(storeRoot, id), when, when);
}
// 故意让「最近动过」和「id 大」相反——老实现按 id 字典序排，这种形状当场露馅
const newer = oFirst.id > oSecond.id ? oSecond : oFirst;
const older = newer === oFirst ? oSecond : oFirst;
stamp(oroot, newer.id, new Date('2026-12-26T09:00:00Z'));
stamp(oroot, older.id, new Date('2026-12-26T08:00:00Z'));
t.eq(ostore.listIds()[0], newer.id, '后动的那条顶到最前，跟 id 大小无关');
t.eq(ostore.listIds().join(','), [newer.id, older.id].join(','), '整张清单就是按目录最后写入排');
ostore.recordDelivery(older.id, { channel: 'file', result: 'rendered', target: 'x' });
t.eq(ostore.listIds()[0], older.id, '重发也算"动过"，刚投出去的应该在最上面');
rmrf(oroot);

// 打包：整条卷宗出一份 ZIP，且不污染匣子清单
const idsBefore = store.listIds().length;
const b1 = store.bundle(ann.id);
t.eq(b1.checked, true, '写完当场读回对拍过');
t.eq(path.basename(b1.path), ann.id + '.zip', '包名带批注号');
t.eq(b1.inner.indexOf(ann.id + '.zip'), -1, '上一轮的包不会被卷进下一轮（不会越打越大）');
t.eq(store.listIds().length, idsBefore, 'ZIP 落在批注目录里面，匣子清单不多一条');
t.eq(fs.readdirSync(path.join(root, ann.id)).filter((n) => n.endsWith('.zip')).length, 1, '同一条只留一份包');
const b2 = store.bundle(ann.id);
t.eq(b2.size, b1.size, '内容没变时重打字节数一致');
t.throws(() => store.bundle('dm-19700101-000000'), 'E_ANNOTATION_NOT_FOUND', '查无此条就说查无此条');

store.remove(brokenId);
t.eq(fs.existsSync(path.join(root, brokenId)), false, 'remove 整目录删掉');
t.eq(CHANNELS.length, 6, '通道档位固定');
t.eq(RESULTS.join('/'), 'delivered/rendered/failed', '回执只有三态，元素生死不在这里');

rmrf(root);
t.eq(fs.existsSync(root), false, '测试跑完自己收拾临时目录');
process.stdout.write('匣子根（默认，未设置环境变量时）：' + path.relative(path.join(__dirname, '..'), require('./store.cjs').defaultRoot()) + '\n');
t.done();
