'use strict';
// 投递编排契约（v2）：卷宗自包含是生死线——这条链路必须一次桌面都不碰也能出正文。
// 所以这里不注入假探针，而是把探针入口直接焊死：谁把扫桌面塞回发送链路，本测当场炸。
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { createSuite, tmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { createStore } = require('../core/store.cjs');
const { sendOne, buildBody } = require('../cli/send.cjs');

const t = createSuite('cli/send');
const root = tmpDir('send');
const store = createStore({ root });

const probeTarget = {
  kind: 'uia',
  app: { process: 'explorer', framework: 'DirectUI', elementAccess: true },
  element: { controlType: 'Button', automationId: 'SearchBox', name: '搜索', className: 'SearchBoxEdit', rect: { x: 100, y: 200, w: 60, h: 24 } },
  region: { rect: { x: 100, y: 200, w: 60, h: 24 }, scale: 1.25, monitor: '\\\\.\\DISPLAY1' },
};
const ann = store.add({
  note: '这里加个搜索框',
  intent: 'request',
  source: 'picker',
  target: probeTarget,
  evidence: { images: [{ file: 'target.png', kind: 'target', w: 60, h: 24, bytes: 2048, marked: true }] },
  provenance: { exe: '<windir>\\explorer.exe', docs: [{ path: '<路径>', via: 'title' }] },
});
store.writeAsset(ann.id, 'target.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));

// 把探针与桌面 I/O 焊死：发送链路只要调一次，就抛出来给测试看
const real = { spawnSync: cp.spawnSync, execSync: cp.execSync };
function forbidDesktop() {
  cp.spawnSync = () => {
    throw new Error('DM-007 违规：发送链路扫了桌面');
  };
  cp.execSync = cp.spawnSync;
}
function allowDesktop() {
  cp.spawnSync = real.spawnSync;
  cp.execSync = real.execSync;
}

forbidDesktop();
let out;
try {
  out = sendOne({ id: ann.id, channel: 'file', store });
} finally {
  allowDesktop();
}
t.eq(out.ann.delivery.last.result, 'rendered', '通道动作没真执行就只能记 rendered');
t.eq(out.ann.delivery.last.channel, 'file', '记的是用户选的通道');
t.ok(/未确认对方收到/.test(out.ann.delivery.last.note), '被动通道也要说清"没确认真的收到"');
t.eq(out.ann.status, 'sent', '出过正文就转 sent');
t.ok(out.body.indexOf('这里加个搜索框') >= 0, '正文带用户原话');
t.ok(out.body.indexOf('SearchBox') >= 0, '正文带控件身份，Agent 不用回到现场');
t.ok(out.body.indexOf('target.png') >= 0, '正文带截图路径');
t.ok(out.body.indexOf('<windir>\\explorer.exe') >= 0, '正文带门牌');
t.eq(out.dir, path.join(root, ann.id), '包目录就是这条批注的目录');
t.eq(fs.existsSync(path.join(out.dir, 'annotation.md')), true, '正文落盘，整个文件夹可拖走');
t.ok(out.elapsedMs >= 0, '回执带耗时');
t.eq(out.migrated.length, 0, 'v2 记录没有迁移说明');

// —— 被动通道要留下一个真能拖走的物件（很多 Agent 窗口只吃文件，不吃文件夹）
t.eq(out.bundle && out.bundle.ok, true, 'file 通道必须打成一份 ZIP');
t.eq(path.basename(out.bundle.path), ann.id + '.zip', '包名＝批注号，拖进窗口就知道是哪条');
t.eq(fs.existsSync(out.bundle.path), true, 'ZIP 真落盘');
const { parseZip } = require('../core/zip.cjs');
const zipped = parseZip(fs.readFileSync(out.bundle.path));
t.eq(zipped.map((e) => e.name.replace(ann.id + '/', '')).join(','), 'annotation.json,annotation.md,target.png', '包里就这三样，不掺别的');
t.ok(!zipped.some((e) => /\.zip$/i.test(e.name)), 'ZIP 不能把自己也打进去（自我嵌套，越打越大）');
t.ok(zipped.every((e) => e.name.indexOf(ann.id + '/') === 0), '包内带一层目录名，解压不会散一地');
t.eq(Buffer.from(zipped.filter((e) => e.name === ann.id + '/annotation.md')[0].data).toString('utf8'), out.body, '包里的正文与这次出口逐字节一致');
t.eq(Buffer.compare(Buffer.from(zipped.filter((e) => e.name === ann.id + '/target.png')[0].data), Buffer.from([0x89, 0x50, 0x4e, 0x47])), 0, '截图按原字节进包，没被当文本改');
t.ok(/包（.*\.zip）/.test(out.ann.delivery.last.note), '回执要说得出包名：' + out.ann.delivery.last.note);
t.ok(out.ann.delivery.last.files.indexOf(ann.id + '.zip') >= 0, '包名列进回执清单，Agent 读 json 就知道有这份');

// 未知通道退到 file（默认被动档），不静默丢记录
const odd = sendOne({ id: ann.id, channel: 'carrier-pigeon', store });
t.eq(odd.ann.delivery.last.channel, 'file', '未知通道退到 file，不假装投给了别的通道');

// 老记录（v1）照样能发，且迁移说明随回执带出来
const v1 = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'core', 'fixtures', 'annotation-v1.json'), 'utf8'));
const v1Dir = path.join(root, v1.id);
fs.mkdirSync(v1Dir, { recursive: true });
fs.writeFileSync(path.join(v1Dir, 'annotation.json'), JSON.stringify(v1, null, 2) + '\n', 'utf8');
forbidDesktop();
let old;
try {
  old = sendOne({ id: v1.id, channel: 'clipboard', store });
} finally {
  allowDesktop();
}
t.ok(old.migrated.length >= 1, '旧记录发送时把迁移说明带出来，让人知道动了哪些字段');
t.ok(old.body.indexOf('这里少一个搜索框') >= 0, '旧记录的原话照样发得出去');
t.eq(old.ann.delivery.last.channel, 'clipboard', '旧记录继续用原通道');
t.ok(/还没接入/.test(old.ann.delivery.last.note), 'clipboard 的真投递没接上之前，回执要说破');

// 纯文本出口：粘进任何输入框都不留 Markdown 记号
const plain = sendOne({ id: ann.id, channel: 'drag', store, plain: true });
t.ok(plain.body.indexOf('##') < 0 && plain.body.indexOf('**') < 0, '拖进输入框的那份是纯文本');
t.eq(plain.ann.delivery.last.channel, 'drag', 'drag 属被动通道，回执仍是 rendered');
t.eq(plain.bundle.ok, true, 'drag 通道同样出包');

// 主动通道（剪贴板/MCP…）这次还没接真投递，不出包也不许谎称出了包
const clip = sendOne({ id: ann.id, channel: 'clipboard', store });
t.eq(clip.bundle, null, 'clipboard 通道不产包（还没接真投递）');
t.ok(/还没接入/.test(clip.ann.delivery.last.note), '回执说破"动作没接上"：' + clip.ann.delivery.last.note);
t.ok(/只落正文/.test(clip.ann.delivery.last.note), '措辞里不许再写"包"字骗人');

// 生死线的文件形态：匣子目录整个删掉，那份 ZIP 照样得能还原出完整卷宗
const keep = path.join(root, 'dragged-out.zip');
fs.copyFileSync(plain.bundle.path, keep);
fs.rmSync(path.join(root, ann.id), { recursive: true, force: true });
const carried = parseZip(fs.readFileSync(keep)).reduce((m, e) => {
  m[e.name.replace(ann.id + '/', '')] = e.data;
  return m;
}, {});
t.eq(Object.keys(carried).sort().join(','), 'annotation.json,annotation.md,target.png', '现场删干净后，包里三样还在');
t.ok(Buffer.from(carried['annotation.md']).toString('utf8').indexOf('这里加个搜索框') >= 0, '原话能从包里读回来');
t.ok(JSON.parse(Buffer.from(carried['annotation.json']).toString('utf8')).id === ann.id, '包里的卷宗仍是那条批注');

// buildBody 是各适配器的唯一出口，空批注不许悄悄返回空串冒充成功
t.throws(() => buildBody(null, null, false), 'E_NO_ANNOTATION', '缺标注对象要炸出来，不返回空正文');

rmrf(root);
t.eq(fs.existsSync(root), false, '临时目录用完清掉');
t.done();
