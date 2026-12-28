'use strict';
// 门牌取证的离线腿：喂假读数证归一化与台账，不起真 PowerShell（闸门要在任何机器上能跑）。
// 真进程的活体读数记在 tests/live-provenance.cjs 与 picker/README.md，两回事，别互相冒充。
const fs = require('fs');
const path = require('path');
const { createSuite, tmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { createStore } = require('../core/store.cjs');
const { runProvenance, toProvenance, degradedOf, fetchProvenance, loadProvenanceSchema, MIN_BUDGET_MS } = require('./provenance.cjs');

const t = createSuite('picker/provenance');
const root = tmpDir('prov');
fs.mkdirSync(root, { recursive: true });

// 什么都不知道时连进程都不必冷起：一次 PowerShell ≈0.7s，不能为空气付这个钱
const empty = fetchProvenance({});
t.eq(empty.tookMs, 0, '没 pid 没文字时不许起探针');
t.ok(empty.provenance && Object.keys(empty.provenance).length === 0, '跳过就是空门牌，别编字段');
t.ok(empty.degraded.some((d) => d.item === 'provenance.docs'), '跳过要在包里留下痕迹');

// 探针起不来 / 回的不是 JSON / 形状不合规，各报各的码，别统一成"没拿到"
t.throws(() => runProvenance({ pid: 1, ps: path.join(root, 'no-such-powershell.exe') }), 'E_PS_SPAWN', '路径不存在要报起进程失败');
const runner = (res) => () => res;
t.throws(() => runProvenance({ pid: 4242, runner: runner({ status: 0, stdout: 'not json at all\n', stderr: '' }) }), 'E_PROV_JSON', '回非 JSON 要报解析失败');
t.throws(() => runProvenance({ pid: 4242, runner: runner({ status: 0, stdout: '{"tookMs":1}\n', stderr: '' }) }), 'E_PROV_SCHEMA', '缺契约标识要按 schema 挡');
t.throws(() => runProvenance({ pid: 4242, runner: runner({ status: 1, stdout: '', stderr: 'E_SOMETHING bad\r\n' }) }), 'E_PROV_FAILED', '非零退出要带上 stderr 里那条');
// 参数拼错是这条链最容易烂的地方：pid 用 -TargetPid（$PID 在 PowerShell 里是只读自动变量）
const seenArgs = [];
runProvenance({ pid: 4242, title: 'a.md - Proj', value: 'v', windowClass: 'Chrome_WidgetWin_1', runner: (exe, args) => { seenArgs.push(...args); return { status: 0, stdout: '{"provenance":"deskmark.provenance/1","tookMs":3}\n', stderr: '' }; } });
t.ok(seenArgs.indexOf('-TargetPid') >= 0, '进程号要真传过去');
t.ok(seenArgs.indexOf('-Title') >= 0 && seenArgs.indexOf('-Value') >= 0, '标题与元素文字是挖矿原料');
t.ok(seenArgs.join(' ').indexOf('$PID') < 0, '不许拿 PowerShell 的只读自动变量当参数名');

// 归一化：契约没有的门面不收，父进程折进 note，超长截断
const prov = {
  provenance: 'deskmark.provenance/1',
  tookMs: 613,
  pid: 4242,
  exe: '<路径>',
  cmdline: '<路径> --file <路径> https://x.test/a',
  parent: { pid: 99, name: 'explorer.exe' },
  pageTitle: 'a.cjs - Proj',
  windowClass: 'Chrome_WidgetWin_1',
  url: 'https://x.test/a',
  docs: [
    { path: '<路径>', via: 'cmdline', exists: true, line: 88, column: 4 },
    { path: '   ', via: 'title' },
    { path: '<路径>', via: 'title', exists: true },
  ],
  reasons: ['no file path found in the window title'],
  bogusField: 'x',
};
const flat = toProvenance(prov);
t.eq(flat.exe, '<路径>', '可执行文件原样带上');
t.ok(!('pid' in flat) && !('bogusField' in flat), '契约里没登记的键不落卷宗（pid 在 target.app 里已有一份）');
t.ok(/父进程 explorer\.exe/.test(flat.note || ''), '父进程是"谁把它起来的"的线索，得留在包里');
t.eq(flat.docs.length, 1, '空路径丢掉、同一路径只记一次');
t.eq(flat.docs[0].via, 'cmdline', '先到先得：命令行比标题更可信');
t.eq(flat.docs[0].line, 88, '行号跟过去');
t.ok(!('column' in flat.docs[0]), '列号契约没门面，不硬塞');

// 探针的英文原因要落进对应缺失项，混类就等于骗人
const deg = degradedOf({ reasons: ['no file path found in the window title', 'no http(s) URL found', 'executable path not readable'] });
t.eq(deg.map((d) => d.item).join(','), 'provenance.docs,provenance.url,provenance.exe', '缺 docs / 缺 URL / 缺 exe 是三件事');
t.ok(deg[0].reason.indexOf('file path') >= 0, '探针给的原话要留住');

// 预算不够时宁可跳过并说明，也不要偷偷把链路变慢
const broke = fetchProvenance({ pid: 4242, budgetMs: 10 });
t.ok(Object.keys(broke.provenance).length === 0, '跳过后是空门牌，不是假数据');
t.ok(MIN_BUDGET_MS > 0 && /冷起/.test(broke.degraded[0].reason), '要写清为什么跳');

// 并进卷宗：门牌字段过 annotation 契约，缺失台账不被后续装袋顶掉
const store = createStore({ root });
const ann = store.add({
  note: '这里少了个入口',
  intent: 'fix',
  source: 'picker',
  target: { kind: 'uia', app: { process: 'code.exe', elementAccess: true }, element: { controlType: 'Button', name: '提交', rect: { x: 1, y: 2, w: 3, h: 4 } } },
  provenance: flat,
  capture: { tookMs: 1900, degraded: deg },
});
t.eq(ann.provenance.docs[0].path, '<路径>', '门牌真落进卷宗');
['provenance.docs', 'provenance.url', 'provenance.exe'].forEach((item) => {
  t.ok(ann.capture.degraded.some((d) => d.item === item), '探针说过的缺失项要留在台账：' + item);
});
t.ok(ann.capture.degraded.length >= 3, '内核自己推导的缺失只会加不会减');
const { captureInto } = require('./capture.cjs');
const after = captureInto(store, ann, { rect: { x: 1, y: 2, w: 3, h: 4 }, ps: path.join(root, 'no-such-powershell.exe') });
t.ok(after.ann.capture.degraded.some((d) => d.item === 'provenance.docs' && d.reason.indexOf('file path') >= 0), '装袋重算台账时不许把门牌那段具体原因抹掉');
t.ok(after.ann.capture.degraded.some((d) => d.item === 'image.target'), '截图缺失照样要点名');
t.eq(store.read(ann.id).provenance.exe, '<路径>', '回写后磁盘上的门牌还在');

// 契约文件真在被消费（DM-004）
const schema = loadProvenanceSchema();
t.eq(schema.$id, 'deskmark.provenance/1', '门牌契约有版本');
t.eq(schema.required.join(','), 'provenance', '没有契约标识的读数一律算无效');

rmrf(root);
t.eq(fs.existsSync(root), false, '临时目录用完清掉');
t.done();
