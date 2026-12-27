'use strict';
// 现场核对入口契约（显式加餐）：注入假探针，钉住"坐标从哪来、结论往哪写、写坏时怎么办"。
// 真探针腿（起 PowerShell 戳桌面）在 picker/README 的活体表里手工跑，不进本测——CI 与闸门都不该碰桌面。
const fs = require('fs');
const path = require('path');
const { createSuite, tmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { createStore } = require('../core/store.cjs');
const { checkOne, checkById, rectOf, STATE_CN } = require('./locate.cjs');

const t = createSuite('cli/locate');
const root = tmpDir('locate');
const store = createStore({ root, now: () => new Date('2026-12-27T08:00:00.000Z') });

const target = {
  kind: 'uia',
  app: { process: 'notepad.exe', framework: 'Win32', elementAccess: true },
  element: { controlType: 'Edit', automationId: 'TextArea', name: '正文', className: 'Edit', rect: { x: 40, y: 60, w: 300, h: 200 } },
  region: { rect: { x: 40, y: 60, w: 300, h: 200 }, scale: 1, monitor: '\\\\.\\DISPLAY1' },
};
const ann = store.add({ note: '这段字太小', intent: 'fix', source: 'picker', target });

function probeAt(over) {
  return () =>
    Object.assign(
      {
        probe: 'deskmark.probe/2',
        controlType: 'ControlType.Edit',
        automationId: 'TextArea',
        name: '正文',
        className: 'Edit',
        framework: 'Win32',
        processName: 'notepad.exe',
        processId: 900,
        rect: { x: 40, y: 60, w: 300, h: 200 },
        ancestors: [],
      },
      over || {}
    );
}

t.eq(rectOf(ann).w, 300, '核对坐标取自批注自己存的矩形，不重新扫');

const same = checkOne(ann, { probeFn: probeAt(), appRunning: true });
t.eq(same.state, 'present', '同一个控件还在原位 → present');
t.eq(same.basis, 'fingerprint', '新记录的 v2 指纹能算命中依据');
t.ok(same.tookMs >= 0, '核对耗时留档，好判断探针快不快');

// 探针被戳的位置必须是矩形中心，戳边上就测不到真目标了
let hitPoint = null;
checkOne(ann, { probeFn: (p) => { hitPoint = p; return probeAt()(); }, appRunning: true });
t.eq(hitPoint.x, 190, '戳矩形中心 x（40+300/2）');
t.eq(hitPoint.y, 160, '戳矩形中心 y（60+200/2）');

const moved = checkOne(ann, { probeFn: probeAt({ rect: { x: 40, y: 500, w: 300, h: 200 } }), appRunning: true });
t.eq(moved.state, 'moved', '窗口挪了要报 moved，不是 gone');

const boom = checkOne(ann, {
  probeFn: () => {
    throw new Error('E_PROBE_FAILED: 拒绝访问');
  },
});
t.eq(boom.state, 'unknown', '探针炸了报 unknown，不假装"东西没了"');
t.ok(/拒绝访问/.test(boom.detail), '探针的错误原文要带出来，人才知道下一步做什么');

const blind = checkOne({ target: { kind: 'window', app: { process: 'a.exe' } }, anchors: { strength: 'pixel-only' } }, { probeFn: probeAt() });
t.eq(blind.state, 'unknown', '没有坐标就没法核对，也不能顺手起一个全屏扫描');
t.eq(blind.tookMs, 0, '没核对就不记耗时');

// 结论落盘：livecheck 段写进这条批注，投递状态不受影响
const saved = checkById({ id: ann.id, store, probeFn: probeAt({ rect: { x: 40, y: 500, w: 300, h: 200 } }), appRunning: true });
t.eq(saved.saved, true, '默认写盘');
const onDisk = JSON.parse(fs.readFileSync(path.join(root, ann.id, 'annotation.json'), 'utf8'));
t.eq(onDisk.livecheck.state, 'moved', '盘上能读到核对结论');
t.eq(onDisk.livecheck.basis, 'fingerprint', '依据档位一起落盘，读的人知道这话有多硬');
t.ok(onDisk.livecheck.at, '核对时刻必须带上，隔一周再看就知道新不新鲜');
t.eq(onDisk.status, 'draft', '核对过 ≠ 投递过，发送状态不被现场结论改动');
t.ok(!onDisk.delivery || !onDisk.delivery.last, '没投过就不该有投递回执：现场核对不等于投递');
const dry = checkById({ id: ann.id, store, nosave: true, probeFn: () => null, appRunning: false });
t.eq(dry.saved, false, '--nosave 只看不写');
t.eq(JSON.parse(fs.readFileSync(path.join(root, ann.id, 'annotation.json'), 'utf8')).livecheck.state, 'moved', '不写盘时盘上还是上次结论');

// 遮挡：探针拿到的是压在上面的那个窗口，不能报 present
const occ = checkOne(ann, { probeFn: probeAt(), appRunning: true, occludedBy: '腾讯会议' });
t.eq(occ.state, 'occluded', '被别的窗口压着要单独报出来');
t.ok(STATE_CN[occ.state], '每种状态都有人话，界面不至于印英文枚举');

// 不必等人告知：探针 v2 自己带回 covered，这里要能自动分诊（F-003 案发现场就是这个）
const autoOcc = checkOne(ann, {
  probeFn: probeAt({ covered: true, topProcessId: 8121, topProcessName: 'wemeet', topWindowClass: 'TXCompatWnd' }),
  appRunning: true,
});
t.eq(autoOcc.state, 'occluded', '身份明明对得上，被压着时也不许报"还在原位"');
t.ok(/wemeet/.test(autoOcc.occludedBy) && /TXCompatWnd/.test(autoOcc.occludedBy), '要说清被谁压着：' + autoOcc.occludedBy);
const selfOcc = checkOne(ann, {
  probeFn: probeAt({ covered: true, topProcessId: 900, topProcessName: 'notepad', topWindowClass: 'Notepad' }),
  appRunning: true,
});
t.ok(/同一程序的另一个窗口/.test(selfOcc.occludedBy), '同程序压上来也要点明白，否则人以为是自己挡自己：' + selfOcc.occludedBy);
t.eq(checkOne(ann, { probeFn: probeAt({ covered: false }), appRunning: true }).state, 'present', '探针明确说没被压着才回到 present');
const occSaved = checkById({ id: ann.id, store, probeFn: probeAt({ covered: true, topProcessName: 'wemeet' }), appRunning: true });
t.eq(JSON.parse(fs.readFileSync(path.join(root, ann.id, 'annotation.json'), 'utf8')).livecheck.occludedBy.indexOf('wemeet') >= 0,
  true, '遮挡对象落盘，Agent 拿到卷宗知道下一步是让人挪窗口');
t.eq(occSaved.res.state, 'occluded', '写盘与返回同一个结论');

// 卷宗存了顶层窗口句柄 → 核对时必须交给探针，否则「被压着」和「窗口关了」永远分不开（F-003）
const winTarget = Object.assign({}, target, { app: Object.assign({}, target.app, { rootHwnd: '555' }) });
const winAnn = store.add({ note: '这个按钮点不动', intent: 'fix', source: 'picker', target: winTarget });
t.eq(JSON.parse(fs.readFileSync(path.join(root, winAnn.id, 'annotation.json'), 'utf8')).target.app.rootHwnd, '555', '句柄要真落进卷宗，不然下次没得比');
let seenExpect = '没传';
checkOne(winAnn, { probeFn: (o) => { seenExpect = o.expectRoot; return probeAt()(); }, appRunning: true });
t.eq(seenExpect, 555, '核对把卷宗里的句柄递给探针');
let seenBlank = '没传';
checkOne(ann, { probeFn: (o) => { seenBlank = o.expectRoot; return probeAt()(); }, appRunning: true });
t.eq(seenBlank, 0, '老卷宗没存句柄就传 0，探针不许瞎猜遮挡');
const dead = checkOne(winAnn, { probeFn: probeAt({ expectAlive: false }), appRunning: true });
t.eq(dead.state, 'unknown', '那个窗口关了要报"确认不了"，不是"还在原位"');
t.eq(dead.basis, 'window', '依据档位写明来自窗口句柄那一层');
const deadSaved = checkById({ id: winAnn.id, store, probeFn: probeAt({ expectAlive: false }), appRunning: true });
t.eq(JSON.parse(fs.readFileSync(path.join(root, winAnn.id, 'annotation.json'), 'utf8')).livecheck.basis, 'window',
  'livecheck 写盘要过 schema：新档位没进 enum 会当场炸');
t.ok(!deadSaved.saved || deadSaved.res.state === 'unknown', '返回与落盘同一个结论');
const aliveOcc = checkOne(winAnn, { probeFn: probeAt({ expectAlive: true, covered: true, topProcessName: 'wemeet' }), appRunning: true });
t.eq(aliveOcc.state, 'occluded', '窗口还活着却被压着 → occluded，与上面那条 gone 不是同一档');

rmrf(root);
t.eq(fs.existsSync(root), false, '临时目录用完清掉');
t.done();
