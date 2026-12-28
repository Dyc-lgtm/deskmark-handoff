'use strict';
// 分层存活实测：04 那张五层表一直是我手写的档位，这条腿把它换成真读数。
// 做法＝自己起一个沙箱窗口 → 取元素装袋 → **把窗口关掉** → 逐层数"卷宗里还剩什么能用"。
// 关窗后另外跑一次显式现场核对（cli/locate），把"L3 离开桌面就重建不了"钉成一个状态而不是形容词。
// 不进闸门清单（要真桌面，且会短暂在我方小窗上抢一下焦点）。复算：node tests/live-layers.cjs [--rounds=3]
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { createStore } = require('../core/store.cjs');
const { checkById } = require('../cli/locate.cjs');

const ROOT = path.join(__dirname, '..');
const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const OUT = path.join(ROOT, 'var', 'out', 'layers');
const FORM = path.join(ROOT, 'tests', 'fixtures', 'sandbox-form.ps1');
const DONE = path.join(OUT, 'done.flag');

const argRounds = (process.argv.slice(2).find((a) => a.indexOf('--rounds=') === 0) || '').split('=')[1];
const ROUNDS = Math.min(6, Math.max(1, Number(argRounds) || 3));
const NOTES = [
  '这块蓝点下去没反应，应该提交表单',
  '这里的默认值选错了，进来该是「草稿」',
  '文案太硬，用户不知道下一步干什么',
  '这一排少了个「取消」，走不掉',
  '字号在 150% 缩放下被截断',
  '这里点两下会重复提交',
];

function wait(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function spawnForm(pos, idx) {
  const box = path.join(OUT, 'round-' + idx);
  fs.mkdirSync(box, { recursive: true });
  const infoFile = path.join(box, 'form.json');
  fs.writeFileSync(infoFile, '');
  const log = fs.openSync(infoFile, 'w');
  const child = cp.spawn(PS, [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FORM,
    '-DoneFile', DONE, '-TimeoutMs', '120000', '-RaiseMs', '300',
    '-Left', String(pos[0]), '-Top', String(pos[1]), '-Width', '520', '-Height', '320',
  ], { stdio: ['ignore', log, 'ignore'] });
  let info = null;
  const t0 = Date.now();
  while (!info && Date.now() - t0 < 25000) {
    const txt = fs.readFileSync(infoFile, 'utf8').trim();
    const line = txt.split(/\r?\n/).filter(Boolean).pop();
    if (line && line.charAt(0) === '{') info = JSON.parse(line);
    else wait(200);
  }
  if (!info) {
    child.kill();
    fs.closeSync(log);
    throw new Error('E_FORM_TIMEOUT: 沙箱窗口没报出坐标');
  }
  return { child, info, log, box };
}

function killForm(f) {
  fs.writeFileSync(DONE, '1');
  wait(900);
  try { f.child.kill(); } catch (_e) { /* already out */ }
  try { fs.closeSync(f.log); } catch (_e) { /* closed */ }
}

// 有值不等于可信：aid 若是窗口句柄那种假身份（F-004），照样不算 L3 立住了
function realAid(v) {
  const s = String(v || '');
  return s !== '' && !/^\d+$/.test(s);
}

function layersOf(ann) {
  const t = ann.target || {};
  const el = t.element || {};
  const app = t.app || {};
  const prov = ann.provenance || {};
  const imgs = ann.evidence && ann.evidence.images || [];
  const byKind = {};
  imgs.forEach((i) => { byKind[i.kind] = i; });
  const good = (k) => !!byKind[k] && !byKind[k].failed && byKind[k].allBlack !== true && /^sha1:/.test(byKind[k].sha1 || '');
  const exeAlive = !!prov.exe && fs.existsSync(prov.exe);
  return {
    L1: {
      label: '像素层',
      items: ['target.png', 'context.png', 'window.png', 'sha1', 'rect+scale'],
      got: [good('target'), good('context'), good('window'), good('target') || good('window'), !!((t.region || {}).rect)],
      afterClose: [good('target'), good('context'), good('window'), good('target') || good('window'), !!((t.region || {}).rect)],
    },
    L2: {
      label: '窗口层',
      items: ['app.process', 'app.framework', 'app.windowTitle', 'app.rootHwnd', 'app.pid'],
      got: [!!app.process, !!app.framework, !!app.windowTitle, !!app.rootHwnd, !!app.pid],
      // 关窗后 hwnd/pid 必然作废，只剩"名字类线索"
      afterClose: [!!app.process, !!app.framework, !!app.windowTitle, false, false],
      rebuildable: exeAlive,
    },
    L3: {
      label: '控件层',
      items: ['controlType', 'className', '真 automationId', 'name', 'siblingIndex', 'ancestors', 'fingerprint v2', 'strength'],
      got: [!!el.controlType, !!el.className, realAid(el.automationId), !!el.name, Number.isFinite(el.siblingIndex),
        (el.ancestors || []).length > 0, ann.anchors && ann.anchors.fingerprintVersion === 2, ann.anchors && ann.anchors.strength],
      afterClose: [!!el.controlType, !!el.className, realAid(el.automationId), !!el.name, Number.isFinite(el.siblingIndex),
        (el.ancestors || []).length > 0, ann.anchors && ann.anchors.fingerprintVersion === 2, ann.anchors && ann.anchors.strength],
    },
    L4: {
      label: '语义层',
      items: ['element.value/文本', 'provenance.exe', 'exe 在盘上还找得到', 'cmdline', '父进程', '标题挖出的来源文件', 'url'],
      got: [!!((t.text || {}).value), !!prov.exe, exeAlive, !!prov.cmdline, !!prov.parent,
        (prov.docs || []).length > 0, !!prov.url],
      afterClose: [!!((t.text || {}).value), !!prov.exe, exeAlive, !!prov.cmdline, !!prov.parent,
        (prov.docs || []).length > 0, !!prov.url],
    },
    L5: {
      label: '意图层',
      items: ['note 原话', 'intent', 'source', 'status'],
      got: [!!ann.note, !!ann.intent, !!ann.source, !!ann.status],
      afterClose: [!!ann.note, !!ann.intent, !!ann.source, !!ann.status],
    },
  };
}

function yes(v) {
  if (v === true) return '有';
  if (v === false) return '—';
  if (v === undefined || v === null) return '—';
  return String(v);
}

// 沙箱窗是 TopMost，但仍可能被别的 TopMost（我方的 Qoder 会话窗）盖住：
// 上一版按对角偏移摆位，round 2/3 就被会话窗盖了个正着，卷宗装进去的是**别人的窗口**，读数全废。
// 所以每一轮摆完必须用"句柄对得上我自己的窗"判归属，对不上就换个位置重来，绝不把外来的当成沙箱样本。
const POSITIONS = [[1500, 60], [40, 780], [1500, 780], [40, 60], [900, 820]];

function ownedBy(ann, info) {
  const a = (ann.target || {}).app || {};
  const e = (ann.target || {}).element || {};
  return String(a.rootHwnd || '') === String(info.handle) ||
    String(e.nativeWindowHandle || '') === String(info.panelHandle);
}

function pickOnce(box, cx, cy, note) {
  const t0 = Date.now();
  const picked = cp.spawnSync(process.execPath, [path.join(ROOT, 'picker', 'pick.cjs'),
    '--point=' + cx + ',' + cy, '--note=' + note, '--intent=fix', '--save', '--root=' + box], {
    encoding: 'utf8', timeout: 60000, cwd: ROOT,
  });
  const tookMs = Date.now() - t0;
  const dirLine = String(picked.stdout || '').split(/\r?\n/).find((l) => l.indexOf('已存进匣子') >= 0);
  if (picked.status !== 0 || !dirLine) {
    throw new Error('E_PICK（exit ' + picked.status + '）：' +
      String(picked.stderr || picked.stdout || '').split(/\r?\n/).filter(Boolean).slice(0, 2).join(' / '));
  }
  const dir = dirLine.replace('已存进匣子：', '').trim();
  const store = createStore({ root: box });
  const ids = store.listIds();
  return { dir, store, id: ids[0], ann: store.read(ids[0]), tookMs };
}

function oneRound(idx) {
  const note = NOTES[idx % NOTES.length];
  const foreign = [];
  for (const pos of POSITIONS) {
    const f = spawnForm(pos, idx);
    const cx = f.info.target.x + Math.floor(f.info.target.w / 2);
    const cy = f.info.target.y + Math.floor(f.info.target.h / 2);
    let got = null;
    try {
      got = pickOnce(f.box, cx, cy, note);
    } catch (e) {
      killForm(f);
      return { error: e.message, foreign };
    }
    if (ownedBy(got.ann, f.info)) {
      const before = layersOf(got.ann);
      killForm(f);
      let loc = { state: 'E_LOCATE_THROW', detail: got.ann && got.ann.id, tookMs: 0 };
      try {
        const out = checkById({ id: got.id, root: f.box, nosave: true });
        loc = { state: out.res.state, detail: out.res.detail, basis: out.res.basis, tookMs: out.res.tookMs, matched: out.res.matched };
      } catch (e) {
        loc.detail = e.message;
      }
      const after = layersOf(got.store.read(got.id));
      return { dir: got.dir, id: got.id, tookMs: got.tookMs, strength: (got.ann.anchors || {}).strength,
        before, after, locate: loc, exe: (got.ann.provenance || {}).exe, pos, foreign };
    }
    // 认领失败：记下"被谁盖了"，换下一个位置（这条本身就是实测：点选拿的是最上面那个窗口）
    const fa = got.ann.target || {};
    const hit = { at: pos, process: (fa.app || {}).process, rootHwnd: String((fa.app || {}).rootHwnd || ''), mine: String(f.info.handle),
      controlType: (fa.element || {}).controlType, name: ((fa.element || {}).name || '').slice(0, 40) };
    foreign.push(hit);
    console.log('    位 ' + pos.join(',') + ' 拿到的不是我起的窗：' + hit.process + '/' + hit.controlType + ' rootHwnd=' + hit.rootHwnd + '（我的 ' + hit.mine + '）name=' + hit.name);
    killForm(f);
    fs.rmSync(f.box, { recursive: true, force: true });
  }
  return { error: 'E_NO_OWNERSHIP: ' + POSITIONS.length + ' 个位置都没能把沙箱窗摆在点得着的最上层', foreign };
}

function rate(list) {
  const n = list.filter(Boolean).length;
  return n + '/' + list.length;
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const rounds = [];
  const rejected = [];
  for (let i = 0; i < ROUNDS; i += 1) {
    let r;
    try {
      r = oneRound(i);
    } catch (e) {
      r = { error: e.message };
    }
    (r.foreign || []).forEach((x) => rejected.push(x));
    if (r.error) {
      console.log('round ' + (i + 1) + '：X ' + r.error);
      continue;
    }
    r.idx = i;
    rounds.push(r);
    console.log('round ' + (i + 1) + '：摆位 ' + r.pos.join(',') + ' / 装袋 ' + r.tookMs + 'ms / 锚点档 ' + r.strength + ' / 关窗后现场核对 ' + r.locate.state + '（' + r.locate.tookMs + 'ms）');
  }
  if (!rounds.length) {
    console.log('LAYERS: FAIL 一轮都没跑成，没有读数可给');
    process.exitCode = 1;
    return;
  }

  console.log('');
  console.log('=== 五层实测（' + rounds.length + ' 轮，每轮都是"自己起的沙箱窗 + 关掉"）===');
  console.log('层     数据项                     关窗前        关窗后        关窗后能否重建');
  const keys = ['L1', 'L2', 'L3', 'L4', 'L5'];
  const rebuild = {};
  for (const k of keys) {
    const spec = rounds[0].before[k];
    const items = spec.items;
    const aliveNow = items.map((_x, i) => rounds.every((r) => !!r.before[k].got[i]));
    const aliveAfter = items.map((_x, i) => rounds.every((r) => !!r.after[k].afterClose[i]));
    const canRebuild = k === 'L3'
      ? rounds.every((r) => r.locate.state === 'present' || r.locate.state === 'moved')
      : (k === 'L2' ? rounds.every((r) => !!r.before.L2.rebuildable) : aliveAfter.every(Boolean));
    rebuild[k] = canRebuild;
    for (let i = 0; i < items.length; i += 1) {
      console.log('  ' + (i === 0 ? rounds[0].before[k].label + ' '.repeat(Math.max(0, 4 - String(rounds[0].before[k].label).length)) : '      ') + '  ' +
        items[i].padEnd(24) + ' ' + (aliveNow[i] ? '在      ' : '缺      ') + ' ' + (aliveAfter[i] ? '在      ' : '作废    ') +
        ' ' + (i === 0 ? (canRebuild ? '能' : '不能（窗口实例已没了）') : ''));
    }
  }

  console.log('');
  console.log('=== 命中率与档位 ===');
  console.log('  锚点档分布：' + rounds.map((r) => r.strength).join(', '));
  console.log('  关窗后现场核对判定：' + rounds.map((r) => r.locate.state).join(', ') + '（present/moved 才算重建成功）');
  console.log('  真 automationId 命中：' + rate(rounds.map((r) => r.before.L3.got[2])));
  console.log('  门牌 exe 关窗后仍在盘上：' + rate(rounds.map((r) => !!r.before.L2.rebuildable)));
  console.log('  来源文件（docs）有值：' + rate(rounds.map((r) => r.before.L4.got[5])));
  console.log('  url 有值：' + rate(rounds.map((r) => r.before.L4.got[6])));
  console.log('  祖先链非空：' + rate(rounds.map((r) => r.before.L3.got[5])));
  console.log('  三档图齐且带 sha1：' + rate(rounds.map((r) => r.before.L1.got[0] && r.before.L1.got[1] && r.before.L1.got[2])));

  const json = path.join(OUT, 'audit.json');
  fs.writeFileSync(json, JSON.stringify({ at: new Date().toISOString(), rejectedForeign: rejected, rounds: rounds.map((r) => ({ idx: r.idx, id: r.id, dir: r.dir, pos: r.pos, tookMs: r.tookMs, strength: r.strength, locate: r.locate, L1: r.before.L1.got, L2: r.before.L2.got, L2rebuildable: r.before.L2.rebuildable, L3: r.before.L3.got, L4: r.before.L4.got, L5: r.before.L5.got, L3after: r.after.L3.afterClose })) }, null, 2) + '\n');
  console.log('');
  console.log('明细落盘：' + json);
  const ok = rounds.length >= 1 && rebuild.L1 && rebuild.L5;
  console.log('LAYERS: ' + (ok ? 'PASS' : 'CHECK') + ' 分层存活实测完成（' + rounds.length + '/' + ROUNDS + ' 轮）');
  if (!ok) process.exitCode = 1;
}

try {
  main();
} catch (e) {
  console.log('LAYERS: ERROR ' + e.message);
  process.exitCode = 2;
}
