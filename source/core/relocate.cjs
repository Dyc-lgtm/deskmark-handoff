'use strict';
// 现场核对（可选加餐）：这条批注指的东西现在还在不在原位。
// v2 的边界（ADR-0004 结论 5）：发送链路绝不走这里——只有人或 Agent 显式调用 cli/locate.cjs 才扫桌面。
// 纯函数，不碰进程：真探针在 picker/，这里只负责把「现场快照 vs 当初锚点」判成五种含糊度不同的状态。
const { buildAnchors, anchorClass } = require('./annotation.cjs');
const { whereLine, elementLine } = require('./render.cjs');
const { normName, clean } = require('./norm.cjs');

const MOVE_TOLERANCE_PX = 8;
const LIVE_STATES = ['present', 'moved', 'occluded', 'gone', 'unknown'];

function sameRect(a, b, tol) {
  if (!a || !b) return false;
  const t = Number.isFinite(tol) ? tol : MOVE_TOLERANCE_PX;
  return Math.abs(a.x - b.x) <= t && Math.abs(a.y - b.y) <= t && Math.abs(a.w - b.w) <= t && Math.abs(a.h - b.h) <= t;
}

function identity(anchors) {
  const p = (anchors && anchors.parts) || {};
  return [p.framework || '', p.controlType || '', p.automationId || '', anchorClass(p.className) || ''].join('|');
}

function identityUsable(id) {
  return id.replace(/\|/g, '') !== '';
}

function rectOf(target) {
  if (!target) return null;
  return (target.region && target.region.rect) || (target.element && target.element.rect) || null;
}

function out(state, basis, detail, extra) {
  return Object.assign({ state, basis, detail: clean(detail, 300), matched: '', occludedBy: '', rect: null }, extra || {});
}

// candidate：picker 归一化后的 target（形状同 annotation.target），null＝现场没找到
// ctx：{ probeError, appRunning, occludedBy, windowGone, tolerancePx }
// windowGone 由探针的 expectAlive=false 得出，优先级高于一切身份比对：窗口没了，认什么都不是它。
function checkLive(ann, candidate, ctx) {
  const c = ctx || {};
  const tol = Number.isFinite(c.tolerancePx) ? c.tolerancePx : MOVE_TOLERANCE_PX;
  const anchors = (ann && ann.anchors) || {};
  const oldRect = rectOf(ann && ann.target);

  if (c.probeError) {
    return out('unknown', 'none', '探针没跑成：' + c.probeError + '。这是工具的故障，不是批注的错');
  }
  if (c.appRunning === false) {
    return out('gone', 'none', '这个应用当前没有开着，窗口一关坐标就作废');
  }
  if (!candidate) {
    return out(c.appRunning === true ? 'gone' : 'unknown', 'none',
      c.appRunning === true ? '应用还开着，但这个界面上已经找不到它' : '现场没取到元素，且不确定应用是否还开着');
  }

  const fresh = buildAnchors(candidate);
  const newRect = rectOf(candidate);
  const matched = elementLine(candidate) + ' @ ' + whereLine(candidate);
  const base = { matched, rect: newRect };

  const idSame = identityUsable(identity(anchors)) && identity(anchors) === identity(fresh);
  if (c.windowGone) {
    // 句柄不再存在＝当初那个窗口实例关了。同身份的元素可能活在新窗口里，那也不能算"还在原位"，
    // 但说"找不到"会让人白跑一趟——所以给 unknown，并把两种可能都写进这句话。
    return out('unknown', 'window', idSame
      ? '当初那个顶层窗口已经关了；现在这个位置上的元素身份相同，但属于另一个窗口实例，不敢算命中'
      : '当初那个顶层窗口已经关了，这个位置上的也不是它了', base);
  }
  if (c.occludedBy) {
    return out('occluded', 'identity', '找得到，但上面压着别的窗口：' + c.occludedBy, Object.assign(base, { occludedBy: clean(c.occludedBy, 200) }));
  }
  // 矩形一致只能证明"这块像素没变"，同位置换了别的东西照样成立——所以永远不单独作为命中依据（F-003）
  if (anchors.strength === 'pixel-only' || fresh.strength === 'pixel-only') {
    if (!oldRect || !newRect) return out('unknown', 'none', '两边都没有可比坐标', base);
    return out('unknown', 'pixel-hint',
      sameRect(oldRect, newRect, tol)
        ? '像素位置一致（容差 ' + tol + 'px），但这类批注只有像素，同位置换物看不出来'
        : '像素位置已变（容差 ' + tol + 'px 之外），这类批注只有像素',
      base);
  }
  if (fresh.fingerprint === anchors.fingerprint && anchors.fingerprintVersion === 2 && fresh.fingerprintVersion === 2) {
    if (oldRect && newRect && !sameRect(oldRect, newRect, tol)) {
      return out('moved', 'fingerprint', '同一元素但位置变了（布局或窗口移动）', base);
    }
    return out('present', 'fingerprint', 'v2 指纹一致', base);
  }
  // v2 指纹含结构路径与同级序号。身份三样没变、指纹却变了，最常见的是同一排里的另一项
  // （列表第 3 个"删除"和第 7 个长得一模一样）——这时报 present 就是把话说不圆（F-003 反例）。
  if (idSame && anchors.fingerprintVersion === 2 && fresh.fingerprintVersion === 2 && anchors.fingerprint !== fresh.fingerprint) {
    return out('unknown', 'identity', '控件身份相同，但它在自己那层里的位置变了（同级序号或祖先路径）：不敢保证还是原来那一项', base);
  }
  if (idSame) {
    if (oldRect && newRect && !sameRect(oldRect, newRect, tol)) {
      return out('moved', 'identity', '控件身份相同、位置变了；可见文字或结构有出入', base);
    }
    return out('present', 'identity', '控件身份相同（未用可见文字判定）', base);
  }
  if (normName(anchors.parts && anchors.parts.textHint) === normName(candidate.element && candidate.element.name)
    && normName(candidate.element && candidate.element.name) !== '') {
    return out('unknown', 'identity', '只有可见文字相同，身份对不上，不敢算命中', base);
  }
  return out('gone', 'none', '身份对不上：这个位置上已经不是我圈的那个东西了', base);
}

function tookMs(started) {
  const ms = Date.now() - Number(started);
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
}

module.exports = { checkLive, sameRect, identity, tookMs, MOVE_TOLERANCE_PX, LIVE_STATES };
