'use strict';
// 闸门反演（DM-014）：每条判据都要"注入违规→变红"实测一次。
// 没有这个文件，check 全绿只能证明"没坏"，不能证明"有人在看"。
const fs = require('fs');
const path = require('path');
const { createSuite, repoTmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { ROOT } = require(path.join(__dirname, '..', 'tools', 'gate', 'lib.cjs'));
const { secretScan, psEncoding, psParamShadow, overlayFieldParity, paths, nonAsciiDirs } = require(path.join(__dirname, '..', 'tools', 'gate', 'checks-static.cjs'));
const { rulesConsistency, commitMsg, schemaLive, deliveryClaimHit, desktopTouchHit, vocabErrors, sendPathPassive, contractVocabulary } = require(path.join(__dirname, '..', 'tools', 'gate', 'checks-contract.cjs'));
const { audit } = require(path.join(__dirname, '..', 'tools', 'gate', 'size-audit.cjs'));
const { validate } = require(path.join(__dirname, '..', 'core', 'validate.cjs'));

const t = createSuite('tools/gate 反演');
const dir = repoTmpDir('gate');
// 中途崩了也要清场：残留的假凭据会让下一次 check 误报，别把锅留给下一个人
process.on('exit', () => rmrf(dir));

// 反演夹具一律落在仓库外的临时目录：判据照样吃得到（它们按 ROOT 拼路径），但不污染仓库
function relOf(abs) {
  return path.relative(ROOT, abs).replace(/\\/g, '/');
}
function write(rel, text) {
  const abs = path.join(dir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, 'utf8');
  return abs;
}
function handlerNames() {
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'gate', 'rules.json'), 'utf8')).rules;
  return rules.filter((r) => r.status === 'implemented' && r.handler).map((r) => r.handler);
}

// 判据一：密钥扫描。假凭据只为触发规则，不来自任何真实系统。DM-SELF 标记让本文件自己不被扫。
write('leak.md', '接入用 AKIA' + 'ABCDEFGHIJKLMNOP\n');
t.ok(secretScan([relOf(path.join(dir, 'leak.md'))]).length >= 1, '密钥特征必须被 secret-scan 抓出来');
write('clean.md', '普通文档，没有凭据。\n');
t.eq(secretScan([relOf(path.join(dir, 'clean.md'))]).length, 0, '干净文件不得误报');

// 判据二：行数红线
const bigAbs = write('big.cjs', Array(820).fill('// 拆文件不是抬线').join('\n') + '\n');
t.ok(audit([relOf(bigAbs)]).over.some((x) => x.file.endsWith('big.cjs')), '超硬顶必须进 over 名单');
const smallAbs = write('small.cjs', '// 短\n');
t.eq(audit([relOf(smallAbs)]).over.length, 0, '正常文件不得误报');

// 判据三：PowerShell 编码
const psBadAbs = write('no-bom.ps1', 'Write-Output "ok"\n');
const psGoodAbs = path.join(dir, 'good.ps1');
fs.writeFileSync(psGoodAbs, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Write-Output "ok"\r\n', 'utf8')]));
t.ok(psEncoding([relOf(psBadAbs)]).errors.length >= 1, '无 BOM 的 .ps1 必须判红（PS 5.1 按 ANSI 读会变形）');
t.eq(psEncoding([relOf(psGoodAbs)]).errors.length, 0, 'BOM+CRLF 的 .ps1 不得误报');

// 判据四：规则账本不许作假
t.ok(rulesConsistency(new Set(['nonexistent'])).errors.length >= 5, 'implemented 却没有真 handler 必须成片判红');
const real = rulesConsistency(new Set(handlerNames()));
t.eq(real.errors.length, 0, 'rules.json 与 check.cjs 注册表必须对得上：' + real.errors.join(' / '));

// 判据五：提交信息格式
t.ok(commitMsg({ message: '随手改点东西\n' }).errors.length >= 2, '无域前缀、无尾注必须判红');
const goodMsg = 'core: 收口指纹口径（影响 store 落盘）\n\nclaim: master#core/annotation.cjs\ntests: node tools/gate/check.cjs\nrollback: revert 本笔\n';
t.eq(commitMsg({ message: goodMsg }).errors.length, 0, '合规模板应放行');

// 判据六：schema 不许变孤儿（这条最容易被"先加个 schema 占位"绕过）
t.eq(schemaLive().errors.length, 0, '现有 schema 必须都被引用');
const orphanAbs = path.join(ROOT, 'schema', 'orphan.schema.json');
// 先确认替换真生效：schema 版本号往上走而这里没跟着改，$id 就不变，这条判据会悄悄变成空跑
const orphanBody = fs.readFileSync(path.join(ROOT, 'schema', 'probe.schema.json'), 'utf8').replace('deskmark.probe/2', 'deskmark.orphan/1');
t.ok(orphanBody.indexOf('"deskmark.orphan/1"') >= 0, '反演夹具必须真的改掉 $id');
fs.writeFileSync(orphanAbs, orphanBody, 'utf8');
try {
  t.ok(schemaLive().errors.length >= 1, '新加一个没人引用的 schema 必须当场判红');
} finally {
  fs.unlinkSync(orphanAbs);
}
t.eq(fs.existsSync(orphanAbs), false, '反演夹具用完必须删干净');

// 判据七：校验器遇到没实现的关键词不许装绿
t.throws(() => validate({ type: 'object', dependentRequired: {} }, {}), 'E_SCHEMA_KEYWORD_UNSUPPORTED', '未实现的关键词必须炸给维护者看');

// 判据八：DM-007 的四条腿各配一次"注入违规→变红"（ADR-0004 之后口径：发送链路禁扫桌面、回执三态与现场五态分家）
t.ok(deliveryClaimHit('plugins/mcp/index.cjs', "store.recordDelivery(id, { channel: 'mcp', result: 'delivered' })"), '适配层写死 result:"delivered" 必须判红');
t.ok(!deliveryClaimHit('plugins/mcp/index.cjs', "store.recordDelivery(id, { result: ack ? 'delivered' : 'failed' })"), '拿通道回执现算就不算写死');
t.ok(!deliveryClaimHit('core/store.contract.test.cjs', "recordDelivery(id, { result: 'delivered' })"), '契约测试构造输入不算违规');
t.ok(deliveryClaimHit('core/store.cjs', "recordDelivery(id, { result: 'delivered' })"), '同一条规则对内核生产代码同样成立');
t.ok(desktopTouchHit('cli/send.cjs', "const { runProbe } = require('../picker/pick.cjs')"), '发送链路 import 探针必须判红（生死线）');
t.ok(desktopTouchHit('core/render.cjs', 'spawnSync(PS, args)'), '渲染器里偷偷起探针同样判红');
t.ok(!desktopTouchHit('cli/locate.cjs', "const { runProbe } = require('../picker/pick.cjs')"), '显式现场核对是唯一的探针入口');
t.ok(!desktopTouchHit('cli/send.contract.test.cjs', 'runProbe'), '契约测试引用探针名字不算违规');
t.eq(sendPathPassive().length, 0, '现役发送链路必须一次桌面都不碰：' + sendPathPassive().join(' / '));
const goodVocab = { status: ['draft', 'sent', 'archived'], results: ['delivered', 'rendered', 'failed'], relocateSrc: 'exports.checkLive', states: 'present,moved,occluded,gone,unknown' };
t.eq(vocabErrors(goodVocab).length, 0, '现网词表必须全绿：' + vocabErrors(goodVocab).join(' / '));
t.ok(vocabErrors(Object.assign({}, goodVocab, { status: ['draft', 'sent', 'archived', 'dead'] })).length >= 1, '把 dead 偷偷加回状态枚举必须判红');
t.ok(vocabErrors(Object.assign({}, goodVocab, { results: ['delivered', 'rendered', 'failed', 'hit'] })).length >= 1, '把 v1 的 hit 加回回执枚举必须判红');
t.ok(vocabErrors(Object.assign({}, goodVocab, { states: 'present,moved,gone,unknown' })).length >= 1, '少一个 occluded 也要判红（遮挡是独立含糊度）');
t.ok(vocabErrors(Object.assign({}, goodVocab, { relocateSrc: 'module.exports = {}' })).length >= 1, 'relocate 不再导出 checkLive 必须判红');
t.eq(contractVocabulary().length, 0, '当前 schema 与 relocate.cjs 的词表必须对得上：' + contractVocabulary().join(' / '));

// 判据九：路径卫生。首笔之前 tracked 是空的，只查已入库文件等于没查——所以这两腿必须能吃到工作树里的东西
const realOwnership = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'ownership.json'), 'utf8'));
t.eq(paths(realOwnership).length, 0, '当前工作树的路径卫生必须干净：' + paths(realOwnership).join(' / '));
write('中文目录/probe.md', 'DM-SELF 只为触发目录名判据\n');
const dirHit = nonAsciiDirs().filter((e) => e.indexOf('中文目录') >= 0);
t.ok(dirHit.length >= 1, '非 ASCII 目录名必须当场判红（中文文件名不拦）');
t.ok(!nonAsciiDirs().some((e) => /probe\.md/.test(e) && e.indexOf('中文目录') < 0), '中文文件名本身不得误报');
rmrf(path.join(dir, '中文目录'));
t.ok(paths({ neverTrack: ['no-such-ignore-*.txt'] }).length >= 1, 'neverTrack 写了但 git 不忽略 → 必须判假账');
t.ok(paths({ neverTrack: ['*.pfx'] }).length === 0, '.gitignore 真忽略掉的条目不得误报');

// 判据十：PS 参数名被"只差大小写"的赋值盖掉（F-009：探针阈值被计数器静默吞了）
const shadowBad = write('shadow-bad.ps1', 'param([int]$Dark = 40)\r\n$dark = 0\r\n$dark++\r\n');
t.ok(psParamShadow([relOf(shadowBad)]).some((e) => e.indexOf('DM-019') >= 0 && e.indexOf('$Dark') >= 0), '同名不同大小写的赋值必须判红（PowerShell 不分大小写，阈值会被盖成计数器）');
const shadowGood = write('shadow-good.ps1', 'param([int]$Dark = 40)\r\n$Dark = 90\r\n$nDark = 0\r\n$nDark++\r\n');
t.eq(psParamShadow([relOf(shadowGood)]).length, 0, '同名同大小写的正常赋值、以及 n* 形式的计数器都不得误报');
t.eq(psParamShadow(['picker/overlay.ps1', 'picker/capture.ps1', 'picker/probe.ps1', 'tests/fixtures/scan-band.ps1', 'tests/fixtures/find-window.ps1', 'tests/fixtures/probe-png.ps1', 'tests/fixtures/sandbox-form.ps1', 'tests/fixtures/mk-two-tone.ps1']).length, 0, '现役探针脚本必须已经清完这类撞名');

// 判据十一：悬浮层回吐的字段与 schema 必须一一对应（对不上＝桥把每次真圈选都判成 E_OVERLAY_SCHEMA）
t.eq(overlayFieldParity().length, 0, '现役 overlay.ps1 与 overlay.schema.json 必须对得上');
const parityPs = write('ovl-bad.ps1', 'Emit ([ordered]@{\r\n    overlay = 1\r\n    extraField = 2\r\n})\r\nexit 0\r\n');
const paritySchema = write('ovl-bad.schema.json', JSON.stringify({ required: ['overlay', 'screen'], properties: { overlay: {}, hint: {} } }));
const parityHits = overlayFieldParity(relOf(parityPs), relOf(paritySchema));
t.ok(parityHits.some((e) => e.indexOf('extraField') >= 0), '脚本回吐了 schema 没声明的字段必须判红（additionalProperties:false → 整条读数被拒）');
t.ok(parityHits.some((e) => e.indexOf('screen') >= 0), 'schema 要求 required 但脚本没回吐必须判红（否则这条 required 是纸面契约）');
t.ok(!parityHits.some((e) => e.indexOf('hint') >= 0 && e.indexOf('没声明') >= 0), 'schema 里声明了但这一轮没回吐的可选字段不得误报（退路形状本来就分两条）');
const parityOkPs = write('ovl-ok.ps1', '$out = [ordered]@{\r\n    overlay = 1\r\n})\r\n$out.screen = 2\r\nEmit $out\r\n');
const parityOkSchema = write('ovl-ok.schema.json', JSON.stringify({ required: ['overlay', 'screen'], properties: { overlay: {}, screen: {} } }));
t.eq(overlayFieldParity(relOf(parityOkPs), relOf(parityOkSchema)).length, 0, '$out.xxx 形式的补字段也要认得，不然好件被判红');

rmrf(dir);
t.eq(fs.existsSync(dir), false, '临时目录已清理');
t.done();
