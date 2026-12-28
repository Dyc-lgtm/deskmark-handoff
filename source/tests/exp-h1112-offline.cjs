'use strict';
// H-11 / H-12 的离线腿：把"拆分台账 + 顶部 3 行指令"到底改了什么，先变成能数出来的东西。
// 判据照抄对方原文：
//   H-11＝盲测里"怀疑隐藏信息/去搜不存在的东西"的次数下降 ≥50% 且新增误报=0 即活；<25% 即死。
//   H-12＝陌生 Agent 目标指认正确率提升 ≥20pp 且误用退化路径/空兜底次数下降 ≥30pp 即活；<10pp 即死。
// 这两条的行为层都要"两个不装插件的陌生 Agent"，本机现在没有可用的新会话（靶子会话 e6555dc5… 还没到用时）
// → 本腿只做能自己数的部分：造出 13 份边界卷宗的 A/B 两版，数清 A 版里那几处失真各有几次、B 版是否清零、字节代价多少，
//   并把打乱顺序的盲测包与真值表落到 var/out/h1112/blind/，等团长给会话就能直接开测。
// 复算：node tests/exp-h1112-offline.cjs
const fs = require('fs');
const path = require('path');
const { buildAnnotation } = require('../core/annotation.cjs');
const { toMarkdown } = require('../core/render.cjs');
const { deriveDegraded } = require('../core/packet.cjs');

const OUT = path.join(__dirname, '..', 'var', 'out', 'h1112');
const CEILING = ['self-drawn', 'protected-process', 'remote-desktop', 'drm', 'browser-shell', 'no-identity-tree', 'capture-blocked', 'unknown-app'];

// 四类边界 × 三档强度，凑 12 份自然样本 + 1 份分支可达性探针（全是我自己造的假 target，不含任何真实屏幕内容）
const CASES = [
  { id: 'winforms-exact', kind: '普通 WinForms', target: { kind: 'uia', element: { controlType: 'Button', automationId: 'btnSubmit', name: 'Submit order', className: 'WindowsForms10.BUTTON.app.0.1f3c', rect: { x: 120, y: 200, w: 140, h: 34 }, ancestors: [{ controlType: 'Pane', automationId: 'panelMain', siblingIndex: 0 }] }, app: { process: 'fixture', rootHwnd: '1234', windowTitle: '深层对拍靶窗', elementAccess: true } }, images: [{ kind: 'target', file: 'target.png', w: 140, h: 34, bytes: 4211 }] },
  { id: 'winforms-strong', kind: '普通 WinForms', target: { kind: 'uia', element: { controlType: 'Pane', name: 'Delete', className: 'WindowsForms10.BUTTON.app.0.1f3c', rect: { x: 320, y: 242, w: 84, h: 25 }, siblingIndex: 2, siblingCount: 5, ancestors: [{ controlType: 'Pane', className: 'WindowsForms10.Window.8.app.0.1f3c', siblingIndex: 0 }] }, app: { process: 'fixture', rootHwnd: '1234', windowTitle: '深层对拍靶窗', elementAccess: true } }, images: [{ kind: 'target', file: 'target.png', w: 84, h: 25, bytes: 316 }] },
  { id: 'winforms-weak', kind: '普通 WinForms', target: { kind: 'uia', element: { controlType: 'Pane', className: 'WindowsForms10.Window.8.app.0.1f3c', rect: { x: 60, y: 140, w: 120, h: 80 }, ancestors: [{ controlType: 'Pane', className: 'WindowsForms10.Window.8.app.0.1f3c', siblingIndex: 3 }] }, app: { process: 'fixture', rootHwnd: '1234', elementAccess: true } }, images: [{ kind: 'window', file: 'window.png', w: 640, h: 420, bytes: 9121 }] },
  { id: 'elevated-empty', kind: '模拟提权（元素读不到）', target: { kind: 'uia', element: { controlType: 'Pane', rect: { x: 40, y: 60, w: 200, h: 40 } }, app: { process: 'elevated-app', rootHwnd: '9999', elementAccess: false } }, images: [{ kind: 'target', file: 'target.png', w: 200, h: 40, bytes: 3321 }] },
  { id: 'elevated-region', kind: '模拟提权（只圈到块）', target: { kind: 'region', region: { rect: { x: 300, y: 400, w: 260, h: 120 }, scale: 1.25, monitor: '\\\\.\\DISPLAY1' }, app: { process: 'elevated-app', rootHwnd: '9999', elementAccess: false } }, images: [{ kind: 'target', file: 'target.png', w: 260, h: 120, bytes: 7711 }] },
  { id: 'drm-allblack', kind: 'DRM 全黑截图', target: { kind: 'uia', element: { controlType: 'Pane', name: 'Player', className: 'Shell_TrayWnd', rect: { x: 800, y: 200, w: 640, h: 360 } }, app: { process: 'player', rootHwnd: '4242', elementAccess: true } }, images: [{ kind: 'target', file: 'target.png', w: 640, h: 360, bytes: 5120, allBlack: true, reason: 'whole frame is black: window blocks capture' }] },
  { id: 'drm-window', kind: 'DRM 全黑截图', target: { kind: 'region', region: { rect: { x: 10, y: 20, w: 300, h: 200 }, scale: 1.25 }, app: { process: 'player', rootHwnd: '4242' } }, images: [{ kind: 'window', file: 'window.png', w: 300, h: 200, bytes: 4096, allBlack: true, reason: 'whole frame is black' }] },
  { id: 'shell-selfdraw', kind: '无障碍空壳（自绘）', target: { kind: 'uia', element: { controlType: 'Pane', className: 'Chrome_RenderWidgetHostHWND', rect: { x: 220, y: 300, w: 180, h: 28 } }, app: { process: 'canvas-app', rootHwnd: '5150', elementAccess: false, framework: 'Win32' } }, images: [{ kind: 'target', file: 'target.png', w: 180, h: 28, bytes: 6033 }] },
  // 无障碍树读得到、但整棵都是匿名 Pane（Electron/自绘套壳常见）：? 段与空 `` 兜底就在这条上出现
  { id: 'shell-questionpath', kind: '读得到树但全层匿名（无 aid 无类名）', target: { kind: 'uia', element: { controlType: 'Pane', rect: { x: 90, y: 90, w: 60, h: 60 }, siblingIndex: 4, ancestors: [{ controlType: 'Pane', siblingIndex: 1 }, { controlType: 'Pane', siblingIndex: 0 }] }, app: { process: 'canvas-app', rootHwnd: '5150', windowTitle: 'Canvas', elementAccess: true } }, images: [{ kind: 'target', file: 'target.png', w: 60, h: 60, bytes: 2044 }] },
  { id: 'page-nourl', kind: '网页但没拿到 URL', target: { kind: 'page', element: { controlType: 'Edit', automationId: 'q', name: '', rect: { x: 500, y: 160, w: 320, h: 24 } }, app: { process: 'msedge', rootHwnd: '6161', windowTitle: 'Search', elementAccess: true }, page: { route: '', selector: '' } }, images: [{ kind: 'target', file: 'target.png', w: 320, h: 24, bytes: 2810 }] },
  { id: 'file-codeline', kind: '有源码文件但没行号', target: { kind: 'uia', element: { controlType: 'Document', automationId: 'editor', name: '', className: 'Scintilla', rect: { x: 40, y: 80, w: 900, h: 600 } }, app: { process: 'editor', rootHwnd: '7171', windowTitle: 'main.cjs', elementAccess: true } }, code: { file: 'src/main.cjs', line: 0 }, images: [{ kind: 'window', file: 'window.png', w: 1200, h: 800, bytes: 15233 }] },
  { id: 'pixel-only', kind: '纯像素（什么都没读到）', target: { kind: 'region', region: { rect: { x: 1400, y: 700, w: 120, h: 90 }, scale: 1.25 } }, images: [{ kind: 'target', file: 'target.png', w: 120, h: 90, bytes: 3001 }] },
  // 可达性探针：render.cjs:102 用 Math.round(bytes/1024)，<512B 的图就被写成 0KB。这条不是自然样本，专证该分支可达。
  { id: 'tiny-crop', kind: '极小裁剪（纯色小块）', target: { kind: 'region', region: { rect: { x: 640, y: 200, w: 24, h: 18 }, scale: 1.25 } }, images: [{ kind: 'target', file: 'target.png', w: 24, h: 18, bytes: 380 }] },
];

// B 版三件事：真失败与"能力天花板/不适用"分家、顶部固化 3 行、把会误导的兜底话撤掉
const CEILING_OF = {
  'elevated-empty': 'protected-process', 'elevated-region': 'protected-process',
  'drm-allblack': 'drm', 'drm-window': 'drm',
  'shell-selfdraw': 'self-drawn', 'shell-questionpath': 'anonymous-shell',
  'page-nourl': 'browser-shell', 'pixel-only': 'no-identity-tree',
};

function build(cs) {
  return buildAnnotation({
    note: '把这里的空态文案改成中文占位', intent: 'fix', source: 'picker',
    target: cs.target, code: cs.code, provenance: {},
    // 图挂在 evidence 下（core/annotation.cjs:277 只从这里读），挂错地方整节 图 就不渲染
    evidence: { images: cs.images },
    capture: { tookMs: 1200, degraded: [] },
  }, { now: () => new Date('2026-12-28T02:00:00+08:00') });
}

function count(re, s) { return (String(s).match(re) || []).length; }

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const blind = path.join(OUT, 'blind');
  fs.mkdirSync(path.join(blind, 'A'), { recursive: true });
  fs.mkdirSync(path.join(blind, 'B'), { recursive: true });
  const rows = [];
  console.log('=== 四类边界 × A（现行渲染）/ B（拆分台账＋顶部 3 行）===');
  for (const cs of CASES) {
    const ann = build(cs);
    const dir = path.join(OUT, 'packets');
    fs.mkdirSync(dir, { recursive: true });
    const mdA = toMarkdown(ann, { dir });
    const degA = (ann.capture || {}).degraded || deriveDegraded({ evidence: { images: cs.images }, target: cs.target, provenance: {} });
    // 把"本来就不是失败"的几类从 degraded 里挑出去
    const ceiling = CEILING_OF[cs.id] || '';
    const isCeiling = (d) => /读不到控件|不向外暴露|全黑|blocks capture|没拿到页面 URL|只能靠这块矩形/.test(String((d || {}).reason || '') + String((d || {}).item || ''));
    const kept = degA.filter((d) => !isCeiling(d));
    const moved = degA.filter(isCeiling);
    const lines = [];
    lines.push('> 找回：确定度=' + ann.anchors.strength + (ann.anchors.reason ? '（' + ann.anchors.reason + '）' : ''));
    lines.push('> 优先信：' + (ann.anchors.parts.automationId ? 'AutomationId `' + ann.anchors.parts.automationId + '`'
      : (ann.anchors.parts.textHint ? '可见文字「' + ann.anchors.parts.textHint + '」' : '只有这块矩形的位置')) +
      '；不要信：绝对坐标' + (ann.anchors.parts.siblingIndex !== undefined ? '、同级序号 #' + ann.anchors.parts.siblingIndex : ''));
    lines.push('> 禁用：结构路径里带 `?` 的段不参与检索；空 `` 不算线索。' + (ceiling ? ' 这台机器上这类界面本就读不到元素（ceiling=' + ceiling + '），不是漏拍。' : ''));
    let mdB = lines.join('\n') + '\n\n' + mdA;
    // 撤掉两处误导话术（现行 render.cjs:81 的"找不到再用可见文字 `` 兜底"与带 ? 的结构路径指令）
    const stripped = count(/再用可见文字 `` 兜底/, mdB) + count(/按结构路径 `[^`]*\?[^`]*`/, mdB);
    mdB = mdB.replace(/找不到再用可见文字 `` 兜底。/g, '（此处不给空文字兜底）。')
      .replace(/按结构路径 `[^`]*\?[^`]*` 找，/g, '（结构路径已退化，不据此检索），');
    const degB = kept.concat(moved.length ? [{ item: 'capability.ceiling', reason: 'ceiling=' + ceiling + '；这 ' + moved.length + ' 条属能力边界不是失败：' + moved.map((d) => d.item).join(', ') }] : []);
    fs.writeFileSync(path.join(blind, 'A', cs.id + '.md'), mdA);
    fs.writeFileSync(path.join(blind, 'B', cs.id + '.md'), mdB);
    rows.push({
      id: cs.id, kind: cs.kind, strength: ann.anchors.strength, ceiling,
      degA: degA.length, degB: degB.length, movedOut: moved.length,
      emptyFallback: count(/再用可见文字 `` 兜底/g, mdA), questionPath: count(/\?/g, ann.anchors.parts.structurePath || ''),
      misleadingStripped: stripped, zeroKB: count(/0KB/g, mdA), completeA: (ann.capture || {}).complete,
      bytesA: Buffer.byteLength(mdA), bytesB: Buffer.byteLength(mdB),
    });
    const r = rows[rows.length - 1];
    console.log('  ' + cs.id.padEnd(19) + ' 档=' + String(r.strength).padEnd(10) + ' A.degraded=' + r.degA + ' B.degraded=' + r.degB + '（挪出 ' + r.movedOut + ' 条记成天花板）' +
      ' A 空兜底=' + r.emptyFallback + ' ?段=' + r.questionPath + ' 0KB=' + r.zeroKB + ' 撤掉=' + r.misleadingStripped + ' 字节 ' + r.bytesA + '→' + r.bytesB + '（+' + (r.bytesB - r.bytesA) + '）');
  }
  const sum = (k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
  const delta = sum('bytesB') - sum('bytesA');
  console.log('');
  console.log('=== 读数 ===');
  const N = rows.length;
  console.log('  ' + N + ' 份里 A 版空 `` 兜底共 ' + sum('emptyFallback') + ' 处、结构路径带 ? 共 ' + sum('questionPath') + ' 段、图片被四舍五入成 0KB 共 ' + sum('zeroKB') + ' 处（其中 tiny-crop 是我专造来验这条分支可达的，不是自然样本）');
  console.log('  B 版撤掉的误导话术共 ' + sum('misleadingStripped') + ' 处（本腿只数不修产品码，真要改得动 core/render.cjs:80）');
  console.log('  degraded 条数：A 共 ' + sum('degA') + ' → B 共 ' + sum('degB') + '；其中挪进"能力天花板"的 ' + sum('movedOut') + ' 条');
  console.log('  md 体积代价：' + delta + 'B / ' + N + ' 份 = ' + Math.round(delta / N) + 'B 每条（对方上限 360B/条）');
  const truth = rows.map((r) => ({ id: r.id, kind: r.kind, strength: r.strength, ceiling: r.ceiling || '', realFailureItems: r.degB }));
  const order = rows.map((r, i) => ({ n: i + 1, file: 'packets/' + r.id + '-' + ((i * 7) % 12) + '.md', truth: r.id })).sort((a, b) => (a.n * 31) % 13 - (b.n * 31) % 13);
  fs.writeFileSync(path.join(blind, 'truth.json'), JSON.stringify({ at: new Date().toISOString(), cases: truth, ceilings: CEILING }, null, 2) + '\n');
  fs.writeFileSync(path.join(blind, 'shuffle.json'), JSON.stringify(order, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), rows, totals: { emptyFallback: sum('emptyFallback'), questionPath: sum('questionPath'), zeroKB: sum('zeroKB'), movedOut: sum('movedOut'), bytesDelta: delta } }, null, 2) + '\n');
  console.log('  盲测包：' + path.join(blind, 'A') + ' / ' + path.join(blind, 'B') + '（同名同 ' + N + ' 份，真值表 truth.json，乱序表 shuffle.json）');
  console.log('  行为层没测到：H-11 要"两个陌生 Agent 的次数下降 ≥50%"、H-12 要"指认正确率提升 ≥20pp"——都要全新会话，本机现在没有，等团长给。');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('H1112: ERROR ' + e.message);
  process.exitCode = 2;
}
