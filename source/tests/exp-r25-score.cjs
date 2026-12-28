'use strict';
// R2-5 判卷：把两个判卷 Agent 的自由文本回答折算成"A/B 两臂指认正确率与 pp 差"。
// 匹配规则写成明文同义词表（不用模型判卷，避免"我用 AI 判 AI"这种说不清的口径）：
//   命中名称＝该题回答里出现 syn 里任一词；说清功能＝出现 fsyn 里任一词。
//   "a button / an icon / 工具栏按钮" 这种不算命中——那正是没有红框时谁都答得出的废话。
// 输入：var/out/r25/key.json + var/out/r25/answers-<A|B>-<1|2>.md（判卷原文，Q## 分块）
// 输出：逐题命中表 + 每臂正确率 + B−A 的 pp 差 + 按判据的活/死结论
// 复算：node tests/exp-r25-score.cjs
const fs = require('fs');
const path = require('path');
const H = require('./live-harness.cjs');

const OUT = path.join(H.ROOT, 'var', 'out', 'r25');
const KEY = path.join(OUT, 'key.json');
// id → [名称同义词, 功能同义词]
const TRUTH = {
  tbSave: ['save,persist,store,disk,保存', 'save,persist,disk,write,存盘'],
  tbOpen: ['open,browse,file,打开', 'open,file,dialog'],
  tbCopy: ['copy,duplicate,clone,复制', 'copy,clipboard,duplicate'],
  tbCut: ['cut,scissors,剪切', 'cut,clipboard,remove select'],
  tbPaste: ['paste,insert,粘贴', 'paste,insert,clipboard'],
  tbUndo: ['undo,revert,back,撤销', 'undo,revert,reverse,last'],
  tbRedo: ['redo,reapply,重做', 'redo,reapply,forward'],
  tbPrint: ['print,printer,打印', 'print,paper,printer'],
  tbFind: ['find,search,lookup,magnif,放大镜,搜索', 'find,search,filter'],
  tbSettings: ['setting,gear,cog,option,preference,设置', 'setting,configur,preference'],
  tbDelete: ['delete,remove,trash,bin,删除', 'delete,remove,trash'],
  tbRefresh: ['refresh,reload,update,刷新', 'refresh,reload,update,sync'],
  rbStar: ['star,favourite,favorite,bookmark,mark,收藏', 'star,favourite,bookmark,flag'],
  rbPin: ['pin,pin panel,keep open,stay,固定', 'pin,stay open,lock'],
  rbShare: ['share,link,colleague,invite,分享', 'share,send link,invite'],
  rbMore: ['more,overflow,menu,ellipsis,dots,更多', 'more,overflow,menu,hidden'],
  tbHelp: ['help,question,shortcut,帮助,问号', 'help,shortcut,document'],
  sbVersion: ['version,build,v1.4,about,版本', 'version,about,changelog'],
  sbSync: ['sync,synced,status,connection,同步', 'sync,resync,status'],
};

function log(...a) { console.log(a.join(' ')); }
function words(s) { return String(s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean); }
function blockOf(text, qid) {
  const re = new RegExp(qid + '\\b', 'g');
  const hits = [];
  let m;
  while ((m = re.exec(text))) hits.push(m.index);
  if (!hits.length) return null;
  return text.slice(hits[hits.length - 1], hits[hits.length - 1] + 900).toLowerCase();
}
function gradeFile(key, file) {
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8');
  const items = key.items.map((it) => {
    const blk = blockOf(raw, it.qid) || blockOf(raw, it.qid.slice(1)) || '';
    const t = TRUTH[it.target] || ['', ''];
    const nameHit = words(t[0]).some((w) => blk.indexOf(w) >= 0);
    const funcHit = words(t[1]).some((w) => blk.indexOf(w) >= 0);
    return { qid: it.qid, target: it.target, meaning: it.meaning, areaPct: it.areaPctOfScreen, answered: !!blk, nameHit, funcHit, snippet: blk.slice(0, 90).replace(/\s+/g, ' ') };
  });
  const ans = items.filter((i) => i.answered);
  return {
    file: path.basename(file), n: items.length, answered: ans.length,
    nameRate: ans.length ? Math.round((1000 * items.filter((i) => i.nameHit).length) / ans.length) / 10 : null,
    funcRate: ans.length ? Math.round((1000 * items.filter((i) => i.funcHit).length) / ans.length) / 10 : null,
    items,
  };
}
function mean(a) { const s = a.filter((x) => x != null); return s.length ? Math.round((s.reduce((x, y) => x + y, 0) / s.length) * 10) / 10 : null; }

function main() {
  if (!fs.existsSync(KEY)) { log('没有 ' + KEY + '——先跑 node tests/exp-r25-moat.cjs 出包'); process.exit(2); }
  const key = JSON.parse(fs.readFileSync(KEY, 'utf8').replace(/^\uFEFF/, ''));
  log('靶子 ' + key.items.length + ' 个；面积中位 ' + mean(key.items.map((i) => i.areaPctOfScreen)) + '% 全屏；种子 ' + key.seed);
  const arms = {};
  ['A', 'B'].forEach((arm) => {
    arms[arm] = [1, 2].map((n) => gradeFile(key, path.join(OUT, 'answers-' + arm + '-' + n + '.md'))).filter(Boolean);
    if (!arms[arm].length) log('  ' + arm + ' 臂还没有判卷原文（answers-' + arm + '-1.md / -2.md）');
  });
  const report = {};
  ['A', 'B'].forEach((arm) => {
    if (!arms[arm].length) return;
    report[arm] = {
      judges: arms[arm].map((r) => r.file),
      nameRate: mean(arms[arm].map((r) => r.nameRate)),
      funcRate: mean(arms[arm].map((r) => r.funcRate)),
      perJudge: arms[arm].map((r) => ({ file: r.file, name: r.nameRate, func: r.funcRate, answered: r.answered + '/' + r.n })),
    };
    log('');
    log('=== ' + arm + ' 臂 ===');
    report[arm].perJudge.forEach((p) => log('  ' + p.file + ' 答 ' + p.answered + ' 名称命中 ' + p.name + '% 功能说清 ' + p.func + '%'));
    arms[arm].forEach((r) => r.items.forEach((it) => {
      log('    ' + r.file + ' ' + it.qid + ' ' + (it.answered ? '' : '未作答 ') + (it.nameHit ? '✔' : '✘') + (it.funcHit ? '✔' : '✘') +
        ' ' + it.target + '(' + it.meaning + ', ' + it.areaPct + '%屏) "' + it.snippet + '"');
    }));
  });
  log('');
  if (!report.A || !report.B) { log('判卷缺臂：A=' + (report.A ? '有' : '缺') + ' B=' + (report.B ? '有' : '缺') + ' —— 判据结论先不给'); }
  else {
    const gapName = Math.round((report.B.nameRate - report.A.nameRate) * 10) / 10;
    const gapFunc = Math.round((report.B.funcRate - report.A.funcRate) * 10) / 10;
    log('=== 判据结论 ===');
    log('  名称指认：A ' + report.A.nameRate + '% → B ' + report.B.nameRate + '%，差 ' + (gapName >= 0 ? '+' : '') + gapName + 'pp');
    log('  功能说清：A ' + report.A.funcRate + '% → B ' + report.B.funcRate + '%，差 ' + (gapFunc >= 0 ? '+' : '') + gapFunc + 'pp');
    const verdict = (gapName >= 25 && report.B.funcRate >= 50) ? '活：三档红框+特写把指认抬起来 ≥25pp，且 B 臂真说得出功能'
      : (gapName < 10 ? '死：两臂几乎一样，红框没买到东西' : '中间态：差在 10–25pp，或 B 臂功能说清率不足 50%');
    log('  ' + verdict);
    log('  边界：同义词表是我为他"指认正确"补的操作化定义（原话没给判词法）；未作答的题不计入分母；' +
      '两个判卷 Agent 必须互不相见且都没见过本项目文档，否则 B 臂的"认出这是 DeskMark 靶子"会污染命中率。');
    report.verdict = verdict;
  }
  fs.writeFileSync(path.join(OUT, 'score.json'), JSON.stringify({ at: new Date().toISOString(), key: path.basename(KEY), arms: report }, null, 1) + '\n');
  log('  明细：' + path.join(OUT, 'score.json'));
}

try { main(); } catch (e) { log('R25S: ERROR ' + e.message); process.exitCode = 2; }
