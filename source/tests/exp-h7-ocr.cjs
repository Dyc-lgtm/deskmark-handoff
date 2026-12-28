'use strict';
// H-7 的可行性腿：PS 5.1 能不能零安装调起 WinRT OCR，识别质量与耗时够不够当文字锚点。
// 不做产品接线，只出读数（判据照抄对方原文：关键字符召回 ≥80% 且单次 ≤1200ms 即活；缺中文包/召回 <50%/耗时 >3000ms 即死）。
// 复算：node tests/exp-h7-ocr.cjs
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'h7');
const OCR = path.join(H.ROOT, 'tests', 'fixtures', 'ocr-probe.ps1');
const TXT = path.join(H.ROOT, 'tests', 'fixtures', 'text-png.ps1');
const CASES = [
  { id: 'en-large', text: 'Submit order 1427', size: 26, lang: 'en-US' },
  { id: 'en-small', text: 'Invoice number AB-90127 ready', size: 14, lang: 'en-US' },
  { id: 'zh-large', text: '提交订单号一二三四', size: 26, lang: 'zh-Hans-CN' },
  { id: 'zh-small', text: '客户草稿七号待发货', size: 14, lang: 'zh-Hans-CN' },
  // 对方在「最没把握的一条」里点名：只用干净大字会误判活了。这两条把"图被裁"与"识别力不够"分开：
  //   zh-wide 给足宽度（排除裁切），zh-tiny 用真实小字号 11px（贴近 125% 下的辅助文字）
  { id: 'zh-wide', text: '提交订单号一二三四', size: 26, lang: 'zh-Hans-CN', width: 640, height: 90 },
  { id: 'zh-tiny', text: '客户草稿七号待发货', size: 11, lang: 'zh-Hans-CN', width: 420, height: 60 },
];
// 真实截屏腿：没有已知原文可算召回，只回答"能不能从真实截屏里出字、多久"
// （data/ 是对外交接包里的目录，仓库根没有；这里用包内那两张真截图 + 一张纯色块当反证）
const REAL = ['var/out/h10/A/window.png', 'var/out/t5-stage/data/window.png', 'var/out/t5-stage/data/target.png'];

function run(psFile, args) {
  const r = cp.spawnSync(H.PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile].concat(args), { encoding: 'utf8', timeout: 180000 });
  const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop();
  if (!line || line.charAt(0) !== '{') return { error: 'E_NO_JSON rc=' + r.status + ' ' + String(r.stderr || '').split(/\r?\n/).slice(-2).join(' / ').slice(0, 200) };
  return JSON.parse(line);
}

// 字符召回：按"原文里每个非空白字符是否出现在识别结果里"的袋式重合（顺序无关，够判锚点可用性）
function recall(known, got) {
  const bag = {};
  for (const ch of String(got || '')) bag[ch] = (bag[ch] || 0) + 1;
  let hit = 0;
  let total = 0;
  for (const ch of String(known || '')) {
    if (/\s/.test(ch)) continue;
    total += 1;
    if (bag[ch] > 0) { bag[ch] -= 1; hit += 1; }
  }
  return total ? hit / total : 0;
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  console.log('=== 第一步：语言包与 WinRT 类型能否在 PS 5.1 里装载 ===');
  const first = run(OCR, ['-Path', '', '-Repeat', '1']);
  console.log('  stage=' + first.stage + ' ok=' + first.ok + ' 语言包=' + JSON.stringify(first.availableLanguages) +
    ' 引擎=' + (first.engine || '-') + (first.error ? ' 错误=' + String(first.error).slice(0, 160) : ''));
  if (!first.availableLanguages || !first.availableLanguages.length) {
    console.log('  判据读数：H-7 死（PS 5.1 侧拿不到任何识别语言，零安装前提不成立）');
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), first, cases: [] }, null, 2) + '\n');
    return;
  }

  console.log('');
  console.log('=== 第二步：已知原文的图，逐张识别 ===');
  const cases = [];
  for (const c of CASES) {
    const file = path.join(OUT, c.id + '.png');
    const made = run(TXT, ['-File', file, '-Text', c.text, '-FontSize', String(c.size)]
      .concat(c.width ? ['-Width', String(c.width)] : []).concat(c.height ? ['-Height', String(c.height)] : []));
    if (made.error) { console.log('  ' + c.id + '：造图失败 ' + made.error); continue; }
    const got = run(OCR, ['-Path', file, '-Repeat', '3', '-Lang', c.lang]);
    const rc = recall(c.text, got.text);
    // 同一张图再用本机默认引擎跑一遍：把"引擎选错"和"OCR 不行"两种解释分开
    const dflt = c.lang !== String(first.engine || '') ? run(OCR, ['-Path', file, '-Repeat', '1']) : null;
    const rcDflt = dflt && dflt.ok ? recall(c.text, dflt.text) : null;
    const ms = (got.ms || []).slice().sort((a, b) => a - b);
    // 丢字位置：识别结果里缺了原文哪几个字（裁切＝缺尾巴，识别错＝缺中间）
    const gotStr = String(got.text || '').replace(/\s+/g, '');
    const missing = Array.from(String(c.text)).filter((ch) => gotStr.indexOf(ch) < 0).join('');
    cases.push({ id: c.id, text: c.text, lang: c.lang, defaultEngineRecall: rcDflt, pixels: made.w + 'x' + made.h, ok: !!got.ok, recall: Math.round(rc * 100) / 100, ms: got.ms, missing, ocrText: got.text, engine: got.engine, error: got.error || '', stage: got.stage });
    if (rcDflt !== null) {
      console.log('  ' + c.id + ' 对照：默认引擎(' + (dflt.engine || '-') + ') 召回=' + Math.round(rcDflt * 100) + '% → "' + String(dflt.text || '').slice(0, 20) + '"');
    }
    console.log('  ' + c.id.padEnd(10) + ' 图=' + made.w + 'x' + made.h + ' ok=' + (!!got.ok) + ' 召回=' + Math.round(rc * 100) + '% 缺字="' + missing + '"' +
      ' 耗时=' + JSON.stringify(got.ms) + 'ms 引擎=' + (got.engine || '-') + (got.error ? ' 错误=' + String(got.error).slice(0, 120) : '') + ' → 识别成 "' + String(got.text || '').slice(0, 26) + '"');
  }

  console.log('');
  console.log('=== 第二步之二：真实截屏（没有已知原文，只看出不出字与耗时）===');
  const real = [];
  for (const rel of REAL) {
    const abs = path.join(H.ROOT, rel);
    if (!fs.existsSync(abs)) { console.log('  ' + rel + '：文件不在，跳过'); continue; }
    const got = run(OCR, ['-Path', abs, '-Repeat', '2']);
    const chars = String(got.text || '').replace(/\s+/g, '').length;
    real.push({ file: rel, ok: !!got.ok, chars, ms: got.ms, engine: got.engine, head: String(got.text || '').replace(/\s+/g, ' ').slice(0, 40), error: got.error || '' });
    console.log('  ' + rel.padEnd(26) + ' ok=' + (!!got.ok) + ' 出字=' + chars + ' 字 耗时=' + JSON.stringify(got.ms) + 'ms 引擎=' + (got.engine || '-') +
      (got.error ? ' 错误=' + String(got.error).slice(0, 100) : '') + ' → "' + String(got.text || '').replace(/\s+/g, ' ').slice(0, 34) + '"');
  }

  const good = cases.filter((c) => c.ok);
  const recallOk = good.filter((c) => c.recall >= 0.8);
  const slowest = Math.max.apply(null, [0].concat(good.map((c) => Math.max.apply(null, [0].concat(c.ms.map(Number))))));
  const zh = good.filter((c) => /[\u4e00-\u9fff]/.test(c.text));
  console.log('');
  console.log('=== 判据读数 ===');
  console.log('  可用语言包：' + JSON.stringify(first.availableLanguages) + '（含 zh=' + !!first.hasZh + '，含 en=' + !!first.hasEn + '）');
  console.log('  召回 ≥80% 的用例：' + recallOk.length + '/' + cases.length + '；最慢单次 ' + slowest + 'ms（判据 ≤1200ms）');
  console.log('  中文用例召回：' + (zh.length ? zh.map((c) => c.id + '=' + Math.round(c.recall * 100) + '%').join(', ') : '无'));
  const alive = good.length >= Math.max(1, cases.length - 1) && recallOk.length >= Math.ceil(cases.length * 0.5) && slowest <= 1200;
  const dead = !first.hasZh || good.length === 0 || recallOk.length === 0 || slowest > 3000;
  console.log('  H-7 判据（原文：关键字符召回 ≥80% 且单次 ≤1200ms 即活；缺中文包/召回 <50%/耗时 >3000ms 即死）：' + (dead ? 'H-7 死' : (alive ? 'H-7 活' : 'H-7 中间态')));
  console.log('  默认引擎 vs 显式语言：' + cases.filter((c) => c.defaultEngineRecall !== null && c.defaultEngineRecall !== undefined).map((c) => c.id + ' 默认=' + Math.round(c.defaultEngineRecall * 100) + '% / 显式 ' + c.lang + '=' + Math.round(c.recall * 100) + '%').join(', '));
  console.log('  样本边界（必须写进结论）：图是我自己用 GDI+ 画的干净白底字，不是真实截屏；真实截屏有缩放/抗锯齿/背景，召回只会更低。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ at: new Date().toISOString(), first, cases, alive, dead }, null, 2) + '\n');
  console.log('  明细：' + path.join(OUT, 'result.json'));
}

try {
  main();
} catch (e) {
  console.log('H7: ERROR ' + e.message);
  process.exitCode = 2;
}
