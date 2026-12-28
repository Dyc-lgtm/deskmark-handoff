'use strict';
// 现场核对契约（v2 五态）：这是显式加餐的判据，不参与发送链路（ADR-0004 结论 5）。
// 重点钉 F-003 那条误判：像素位置一致曾被当成"命中"，同位置换了别的东西照样成立——现在只准报 unknown。
const path = require('path');
const { createSuite } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { buildAnnotation } = require('./annotation.cjs');
const { checkLive, sameRect, identity, tookMs, MOVE_TOLERANCE_PX, LIVE_STATES } = require('./relocate.cjs');

const t = createSuite('core/relocate');

function ann(target, over) {
  return buildAnnotation(Object.assign({ note: 'n', intent: 'fix', source: 'picker', target }, over || {}), { now: () => new Date('2026-12-27T08:00:00Z') });
}

function cand(over) {
  return Object.assign(
    {
      kind: 'uia',
      app: { process: 'chrome.exe', framework: 'Chrome', elementAccess: true },
      element: { controlType: 'Button', automationId: 'submit', name: '提交订单', className: 'button', rect: { x: 1200, y: 640, w: 96, h: 32 } },
    },
    over || {}
  );
}

const a = ann(cand());
t.eq(a.anchors.fingerprintVersion, 2, '前置条件：新记录是 v2 指纹');

const same = checkLive(a, cand(), { appRunning: true });
t.eq(same.state, 'present', '原样回来 → present');
t.eq(same.basis, 'fingerprint', 'v2 指纹一致才算最硬的一档');
t.ok(same.matched.indexOf('submit') >= 0, 'matched 要写清现在这个位置是什么控件');
t.ok(same.matched.indexOf('Chrome') >= 0, 'matched 带上落在哪个应用窗口，人一眼能核');
t.ok(same.rect && same.rect.w === 96, '回最新坐标，界面改版后照这个坐标动作');

// 探针故障与"应用没开"是两回事，不能都推给批注
t.eq(checkLive(a, null, { probeError: 'E_PS_SPAWN: 拒绝访问' }).state, 'unknown', '探针没跑成 → unknown');
t.ok(/工具的故障/.test(checkLive(a, null, { probeError: 'x' }).detail), '工具故障要说清不是批注的错');
t.eq(checkLive(a, null, { appRunning: false }).state, 'gone', '应用关了 → gone（坐标随之作废）');
t.eq(checkLive(a, null, { appRunning: true }).state, 'gone', '应用开着但界面上找不到了 → gone');
t.eq(checkLive(a, null, {}).state, 'unknown', '连应用开没开都不确定时不硬判');
t.ok(/当前没有开着/.test(checkLive(a, null, { appRunning: false }).detail), 'gone 要给人话原因');

// 遮挡与位移
t.eq(checkLive(a, cand(), { appRunning: true, occludedBy: '腾讯会议' }).state, 'occluded', '上面压着别的窗口要单独说');
t.eq(checkLive(a, cand(), { appRunning: true, occludedBy: 'x' }).basis, 'identity', '遮挡时身份仍然算认得');
// 窗口实例没了（探针 expectAlive=false）：F-003 的另一半——"没了"和"被压着"必须分开说
const deadWin = checkLive(a, cand(), { appRunning: true, windowGone: true });
t.eq(deadWin.state, 'unknown', '原窗口关了，认得出同名身份也不许说"还在原位"');
t.eq(deadWin.basis, 'window', '依据要写明是窗口句柄那一层');
t.ok(/另一个窗口实例/.test(deadWin.detail), '要告诉人现在看到的是另一个实例，而不是干脆一句无法确认');
const deadWrong = checkLive(a, cand({ element: Object.assign({}, cand().element, { automationId: 'cancel' }) }), { appRunning: true, windowGone: true });
t.ok(/也不是它了/.test(deadWrong.detail), '窗口关了、位置上又是别的东西，就不许硬说"身份相同"：' + deadWrong.detail);
t.eq(checkLive(a, null, { appRunning: true, windowGone: true }).state, 'gone', '窗口关了、位置上也空了 → 老老实实 gone');
const shifted = checkLive(a, cand({ element: Object.assign({}, cand().element, { rect: { x: 1500, y: 300, w: 96, h: 32 } }) }), { appRunning: true });
t.eq(shifted.state, 'moved', '同一元素位置挪了 → moved');
t.ok(/位置/.test(shifted.detail), 'moved 要给人话原因');

// 换文案：可见文字已挪出指纹，控件身份没变 → present（v1 曾因此误报 moved）
const renamed = checkLive(a, cand({ element: Object.assign({}, cand().element, { name: '立即提交' }) }), { appRunning: true });
t.eq(renamed.state, 'present', '改文案不改身份，v2 不再把换字当成漂移');

// 同排另一项：类型/ AutomationId / 类名全同，只有同级序号不同 → 不许说"还在原位"（F-003 反例 4）
const rowAnn = ann({
  kind: 'uia',
  app: { process: 'outlook.exe', framework: 'Win32', elementAccess: true },
  element: {
    controlType: 'Button', automationId: '', name: '删除', className: 'TBButton', siblingIndex: 2, siblingCount: 9,
    rect: { x: 100, y: 200, w: 60, h: 24 },
    ancestors: [{ controlType: 'ListItem', automationId: '', name: '', className: 'row', siblingIndex: 4 }],
  },
});
t.eq(rowAnn.anchors.strength, 'strong', '前置条件：这条靠结构定位，同级序号已进锚点');
const otherRow = checkLive(rowAnn, {
  kind: 'uia',
  app: { process: 'outlook.exe', framework: 'Win32', elementAccess: true },
  element: {
    controlType: 'Button', automationId: '', name: '删除', className: 'TBButton', siblingIndex: 6, siblingCount: 9,
    rect: { x: 100, y: 200, w: 60, h: 24 },
    ancestors: [{ controlType: 'ListItem', automationId: '', name: '', className: 'row', siblingIndex: 4 }],
  },
}, { appRunning: true });
t.eq(otherRow.state, 'unknown', '第 3 项被认成第 7 项＝串项，五态里没有任何一档敢说命中');
t.eq(otherRow.basis, 'identity', '依据要写明手里只有身份线索');
t.ok(/位置变了/.test(otherRow.detail), '要告诉人为什么不敢认，而不是只丢一句无法确认');
const sameRow = checkLive(rowAnn, {
  kind: 'uia',
  app: { process: 'outlook.exe', framework: 'Win32', elementAccess: true },
  element: {
    controlType: 'Button', automationId: '', name: '移除', className: 'TBButton', siblingIndex: 2, siblingCount: 9,
    rect: { x: 100, y: 200, w: 60, h: 24 },
    ancestors: [{ controlType: 'ListItem', automationId: '', name: '', className: 'row', siblingIndex: 4 }],
  },
}, { appRunning: true });
t.eq(sameRow.state, 'present', '同级序号一致才算回的是原来那一项');

// Tailwind 类名整批换掉：类名早就不进指纹（token 超 4 个＝构建产物），身份不该随之掉（F-003 反例 6）
const tail = (extra) => ({
  kind: 'uia',
  app: { process: 'Capy', framework: 'Chrome', elementAccess: true },
  element: {
    controlType: 'Group', automationId: '', name: '会话', className: 'flex items-center gap-2 px-3 rounded-lg' + extra,
    rect: { x: 60, y: 80, w: 400, h: 60 },
    ancestors: [{ controlType: 'List', automationId: 'msg-list', name: '', className: '' }],
  },
});
const tailAnn = ann(tail(''));
t.eq(tailAnn.anchors.parts.className, undefined, '前置条件：一长串工具类名不被当身份');
const tailMoved = checkLive(tailAnn, tail(' bg-blue-500'), { appRunning: true });
t.eq(tailMoved.state, 'present', '同一元素换了套 Tailwind 类名，指纹不该翻');

// 完全另一个控件 → gone，绝不能把别的东西说成"还在"
const wrong = checkLive(a, cand({ element: Object.assign({}, cand().element, { automationId: 'cancel', name: '取消' }) }), { appRunning: true });
t.eq(wrong.state, 'gone', '身份对不上必须判 gone');
t.ok(/不是/.test(wrong.detail), '判 gone 要写清为什么');

// 只有可见文字相同：不敢算命中，也不判死
const textOnly = checkLive(a, cand({ element: Object.assign({}, cand().element, { automationId: '', className: '' }) }), { appRunning: true });
t.eq(textOnly.state, 'unknown', '只凭文字相同不背书');
t.eq(textOnly.basis, 'identity', '但要说清手里只有身份线索');

// 像素档：位置一致也只知道"这块像素没变"
const p = ann({ kind: 'region', app: { process: 'game.exe', elementAccess: false }, region: { rect: { x: 300, y: 200, w: 120, h: 80 } } });
t.eq(p.anchors.strength, 'pixel-only', '前置条件：这条只有像素');
const px = checkLive(p, { kind: 'region', app: { process: 'game.exe', elementAccess: false }, region: { rect: { x: 300, y: 205, w: 120, h: 80 } } }, { appRunning: true });
t.eq(px.state, 'unknown', '同位置换物看不出来，容差内也只报无法确认（F-003）');
t.eq(px.basis, 'pixel-hint', '依据档位要写明只是像素提示');
t.ok(/同位置换物/.test(px.detail), '要把"为什么不敢算命中"讲给人听');
t.eq(checkLive(p, { kind: 'region', app: { process: 'game.exe', elementAccess: false }, region: { rect: { x: 900, y: 200, w: 120, h: 80 } } }, { appRunning: true }).state, 'unknown', '挪远了同样只有像素线索');
t.eq(checkLive(p, { kind: 'window', app: { process: 'game.exe', elementAccess: false } }, { appRunning: true }).state, 'unknown', '两边没坐标 → unknown，不是 gone');

// 弱锚点（没 framework）也要闭环：身份三样齐 → present
const weakAnn = ann({ kind: 'uia', app: { process: 'a.exe', elementAccess: true }, element: { controlType: 'Button', automationId: 'save', name: '保存', className: 'TButton', rect: { x: 1, y: 1, w: 2, h: 2 } } });
t.eq(weakAnn.anchors.strength, 'strong', '缺 framework → 降到 strong');
const twin = { kind: 'uia', app: { process: 'a.exe', elementAccess: true }, element: { controlType: 'Button', automationId: 'save', name: '保存', className: 'TButton', rect: { x: 1, y: 1, w: 2, h: 2 } } };
t.eq(checkLive(weakAnn, twin, { appRunning: true }).state, 'present', '弱一档的锚点命中照样要成立，否则大部分应用没得用');

// v1 迁来的记录：指纹口径不同代，只能走身份腿
const legacy = JSON.parse(JSON.stringify(a));
legacy.anchors.fingerprintVersion = 1;
legacy.anchors.fingerprint = 'sha1:' + '0'.repeat(40);
const leg = checkLive(legacy, cand(), { appRunning: true });
t.eq(leg.state, 'present', '旧记录靠控件身份仍能确认还在');
t.eq(leg.basis, 'identity', '并且要说明没拿可见文字当依据');
const legMoved = checkLive(legacy, cand({ element: Object.assign({}, cand().element, { rect: { x: 1200, y: 900, w: 96, h: 32 } }) }), { appRunning: true });
t.eq(legMoved.state, 'moved', '旧记录位置漂移也报得出');

t.eq(identity({ parts: {} }), '|||', '没有身份字段时 identity 就是空壳，调用方据此不判命中');
t.eq(identity(legacy.anchors), identity(a.anchors), '身份串与指纹代次无关：v1 迁来的记录照样比得出身份');
t.eq(LIVE_STATES.join('/'), 'present/moved/occluded/gone/unknown', '五态档位固定');
t.eq(MOVE_TOLERANCE_PX, 8, '容差是写死的数（改动要同笔改测试）');
t.ok(sameRect({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }, 10) === true, 'sameRect 按四边同时比');
t.ok(sameRect(null, { x: 0, y: 0, w: 1, h: 1 }) === false, '缺坐标不判命中');
t.eq(typeof tookMs(Date.now() - 40), 'number', '耗时给得出数');

t.done();
