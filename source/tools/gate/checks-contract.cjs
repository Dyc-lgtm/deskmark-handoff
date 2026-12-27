'use strict';
// 契约判据：schema 真被消费、重定位判据成立、规则账本不作假、ADR/翻车记录有牙、提交信息格式。
const fs = require('fs');
const path = require('path');
const { ROOT, readJson, readText, walk, stripComments, report, git } = require('./lib.cjs');

const COMMIT_RE = /^[a-z0-9-]{2,24}: \S.{2,110}$/;
const TRAILERS = ['claim:', 'tests:', 'rollback:'];

function schemaLive(handlersSource) {
  const errors = [];
  const warnings = [];
  const schemas = walk('schema').filter((f) => f.endsWith('.schema.json'));
  if (!schemas.length) return { errors: ['DM-004：schema/ 下一个 schema 都没有，契约真源丢失'], warnings };
  const consumers = walk('core').concat(walk('picker'), walk('plugins'), walk('tools'));
  schemas.forEach((schemaFile) => {
    const base = path.basename(schemaFile);
    const hit = consumers.some((f) => {
      if (!/\.(cjs|js|mjs|ps1)$/.test(f)) return false;
      const text = stripComments(readText(f), /\.ps1?$/.test(f) ? 'ps' : 'js');
      return text.indexOf(base) >= 0;
    });
    if (!hit) errors.push('DM-004：' + schemaFile + ' 没有任何运行时代码引用它（孤儿 schema＝假契约）');
  });
  const annotated = JSON.parse(readText('schema/annotation.schema.json'));
  if (!annotated.$defs || !annotated.$defs.target) warnings.push('schema 缺 $defs.target，校验面不完整');
  void handlersSource;
  return { errors, warnings };
}

// 谁敢宣称「真的送到对方手上了」，谁就必须拿着通道回执——写死 delivered 就是造假（DM-007）。
// 契约测试是"构造输入"的地方，写 result:'delivered' 正当，故排除。
function deliveryClaimHit(file, text) {
  if (/\.contract\.test\.cjs$/.test(file)) return false;
  return /result:\s*['"]delivered['"]/.test(text);
}

// 发送链路只许读盘：卷宗在按下的那一刻已经封好，投递时再扫桌面＝把生死线交还给已经变了的界面（ADR-0004）。
// 现场核对唯一的合法入口是 cli/locate.cjs；契约测试构造输入不受此限。
const PASSIVE_FILES = ['cli/send.cjs', 'core/store.cjs', 'core/render.cjs', 'core/annotation.cjs', 'core/packet.cjs', 'core/migrate.cjs', 'core/norm.cjs', 'core/args.cjs'];
const PROBE_RE = /runProbe|spawnProbe|spawnSync|child_process|uia-probe|picker\//;

function desktopTouchHit(file, text) {
  if (/\.contract\.test\.cjs$/.test(file)) return false;
  if (file === 'cli/locate.cjs') return false;
  return PROBE_RE.test(text);
}

function sendPathPassive() {
  const errors = [];
  const files = PASSIVE_FILES.concat(walk('plugins').filter((f) => /\.(cjs|js)$/.test(f)));
  files.forEach((f) => {
    if (!fs.existsSync(path.join(ROOT, f))) return;
    const text = stripComments(readText(f), 'js');
    if (!desktopTouchHit(f, text)) return;
    errors.push('DM-007：' + f + ' 在发送链路里碰了探针（' + text.match(PROBE_RE)[0] + '）——卷宗必须自包含，现场核对只走 cli/locate.cjs');
  });
  return errors;
}

// 契约的三态与状态枚举是拍过板的（dead 已废、hit 已废），悄悄加回来＝把旧语义放回来
const WANT_STATUS = 'draft/sent/archived';
const WANT_RESULT = 'delivered/rendered/failed';
const WANT_STATES = 'present,moved,occluded,gone,unknown';

function vocabErrors(v) {
  const o = v || {};
  const errors = [];
  const status = o.status || [];
  const results = o.results || [];
  if (status.join('/') !== WANT_STATUS) {
    errors.push('DM-007：annotation schema 的 status 枚举实为 [' + status.join(',') + ']，v2 只认 ' + WANT_STATUS + '（dead 已随 ADR-0004 废除）');
  }
  if (results.join('/') !== WANT_RESULT) {
    errors.push('DM-007：投递回执枚举实为 [' + results.join(',') + ']，只许 ' + WANT_RESULT + '（v1 的 hit/moved/dead 是现场状态，不是投递结果）');
  }
  const src = o.relocateSrc || '';
  if (src.indexOf('checkLive') < 0 || src.indexOf('exports') < 0) errors.push('DM-007：core/relocate.cjs 没导出 checkLive，五态现场核对没有唯一入口');
  if (o.states !== WANT_STATES) errors.push('DM-007：relocate.cjs 的现场状态档位实为 [' + o.states + ']，五态少一个都不算含糊度对齐');
  return errors;
}

function contractVocabulary() {
  const schema = JSON.parse(readText('schema/annotation.schema.json'));
  const src = stripComments(readText('core/relocate.cjs'), 'js');
  return vocabErrors({
    status: ((schema.properties || {}).status || {}).enum || [],
    results: ((((((schema.$defs || {}).delivery || {}).properties || {}).last || {}).properties || {}).result || {}).enum || [],
    relocateSrc: src,
    states: ((src.match(/LIVE_STATES\s*=\s*\[([^\]]*)\]/) || [])[1] || '').replace(/['"\s]/g, ''),
  });
}

function relocate() {
  return { errors: contractVocabulary().concat(sendPathPassive()), warnings: [] };
}

function rulesConsistency(handlers) {
  const errors = [];
  const warnings = [];
  const rules = readJson('tools/gate/rules.json').rules || [];
  const seen = new Set();
  rules.forEach((r) => {
    if (!r.id || !r.status) return errors.push('rules.json 条目缺 id/status：' + JSON.stringify(r).slice(0, 60));
    if (r.status === 'implemented') {
      if (!r.handler) return errors.push('DM-012：' + r.id + ' 自称 implemented 但没有 handler（假账）');
      if (!handlers.has(r.handler)) return errors.push('DM-012：' + r.id + ' 的 handler "' + r.handler + '" 不在 check.cjs 注册表里');
      seen.add(r.handler);
      return;
    }
    if (r.status === 'not-implemented') {
      if (r.critical) errors.push('DM-012：' + r.id + ' 是 critical 但未实现——要么补检查，要么降级并写 ADR');
      return;
    }
    if (r.status === 'ai-review') {
      if (r.critical) warnings.push('DM-012：' + r.id + ' 只能靠走查（critical，正式发布前必须补成机器判据）');
      return;
    }
    errors.push('DM-012：' + r.id + ' 的 status="' + r.status + '" 不合法');
  });
  handlers.forEach((h) => {
    if (!seen.has(h) && h !== 'tests' && h !== 'gate-selftest') warnings.push('handler "' + h + '" 有实现但没登记进 rules.json（白跑）');
  });
  return { errors, warnings };
}

function adr() {
  const errors = [];
  const files = walk('docs/adr').filter((f) => /ADR-.*\.md$/.test(f));
  if (!files.length) return ['DM-008：docs/adr/ 下没有任何 ADR，规则变更没有落纸'];
  files.forEach((f) => {
    const text = readText(f);
    ['日期', '背景', '选项', '结论', '代价', '复查'].forEach((k) => {
      if (text.indexOf(k) < 0) errors.push('DM-008：' + f + ' 缺「' + k + '」小节');
    });
    if (!/20\d{2}-\d{2}-\d{2}/.test(text)) errors.push('DM-008：' + f + ' 没有绝对日期');
  });
  return errors;
}

function lessons() {
  const errors = [];
  const warnings = [];
  const files = walk('docs/lessons').filter((f) => /\.md$/.test(f) && path.basename(f) !== 'README.md');
  const index = readText('docs/lessons/README.md');
  files.forEach((f) => {
    const text = readText(f);
    ['现场', '我错在哪', '判据落点', '未覆盖'].forEach((k) => {
      if (text.indexOf(k) < 0) errors.push('DM-010：' + f + ' 缺「' + k + '」——翻车记录不写代价和判据等于没写');
    });
    const base = path.basename(f, '.md');
    if (index.indexOf(base) < 0) warnings.push('DM-010：' + f + ' 未进索引表');
  });
  return { errors, warnings };
}

function commitMsg(opts) {
  const o = opts || {};
  const msg = typeof o.message === 'string' ? o.message : lastCommitMessage();
  if (!msg.trim()) return { errors: [], warnings: ['无提交可查（仓库首笔之前跳过）'] };
  const lines = msg.split(/\r?\n/).filter((l) => l.trim());
  const errors = [];
  if (!COMMIT_RE.test(lines[0])) {
    errors.push('DM-009：首行必须是 "<域>: 做了什么（影响范围）"，实为「' + lines[0].slice(0, 60) + '」');
  }
  TRAILERS.forEach((t) => {
    if (!lines.some((l) => l.trim().indexOf(t) === 0)) errors.push('DM-009：缺尾注 ' + t);
  });
  return { errors, warnings: [] };
}

function lastCommitMessage() {
  const r = git(['log', '-1', '--pretty=%B']);
  return r.status === 0 ? r.out : '';
}

function build(handlers, opts) {
  const s = schemaLive();
  const rl = relocate();
  const rc = rulesConsistency(handlers);
  const le = lessons();
  const cm = commitMsg(opts || {});
  return [
    report('schema-live', s.errors, s.warnings),
    report('relocate', rl.errors, rl.warnings),
    report('rules-consistency', rc.errors, rc.warnings),
    report('adr', adr(), []),
    report('lessons', le.errors, le.warnings),
    report('commit-msg', cm.errors, cm.warnings)
  ];
}

module.exports = {
  build,
  schemaLive,
  relocate,
  deliveryClaimHit,
  desktopTouchHit,
  vocabErrors,
  sendPathPassive,
  contractVocabulary,
  rulesConsistency,
  adr,
  lessons,
  commitMsg,
  COMMIT_RE,
  TRAILERS,
  WANT_STATUS,
  WANT_RESULT,
  WANT_STATES,
};
