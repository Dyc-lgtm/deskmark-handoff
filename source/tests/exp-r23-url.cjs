'use strict';
// R2-3 浏览器主战场：作用域 UIA（只看目标窗，不从桌面根扫）能不能稳定拿到完整 URL + 根标题？
// 假设（Gemini 原话口径）：10 种页面类型上，完整 URL 命中率 ≥80% 且耗时 ≤400ms = 活；<40% 或 >1000ms = 死。
// 对照：现役 picker/provenance.ps1 是从"标题/命令行/元素文本"里正则挖 URL，标题派生到底够不够，本表一并读数。
// 硬约束：只用独立临时 --user-data-dir 新起 Edge，绝不碰用户已经开着的浏览器窗口；跑完自己关干净。
// 复算：node tests/exp-r23-url.cjs   （约 3-5 分钟，逐页起停一台临时 Edge）
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('./live-harness.cjs');

const PS = H.PS;
const LEG = path.join(H.ROOT, 'tests', 'url-scope.ps1');
const FIND = path.join(H.ROOT, 'tests', 'fixtures', 'find-window.ps1');
const EDGE = '<路径> Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(H.ROOT, 'var', 'out', 'r23');
const SETTLE_MS = Number(process.env.R23_SETTLE || 2500);

function log(...a) { console.log(a.join(' ')); }
function jsonLine(stdout) {
  const s = String(stdout || '').trim();
  if (!s) return null;
  const line = s.split(/\r?\n/).filter(Boolean).pop();
  try { return JSON.parse(line.replace(/^﻿/, '')); } catch (e) { return null; }
}
function findWindow(title) {
  const r = cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FIND, '-Title', title, '-Contains'],
    { encoding: 'utf8', timeout: 90000 });
  const j = jsonLine(r.stdout);
  const wins = (j && j.windows) || [];
  return wins.length === 1 ? wins[0] : null;
}
// A dropped page must say WHY the window was not usable: 0 matches (title gate wrong) vs >1 (a second
// same-named window, e.g. a profile-picker dialog) lead to different fixes. Without this E_WINDOW is unfalsifiable.
function dumpWindows(title) {
  const r = cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', FIND, '-Title', title, '-Contains'],
    { encoding: 'utf8', timeout: 90000 });
  const j = jsonLine(r.stdout);
  const wins = (j && j.windows) || [];
  return wins.map((w) => JSON.stringify(String(w.t || '').slice(0, 62)) + '@' + w.hwnd).join(' | ') || '(0 命中)';
}
function killTree(pid) { cp.spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 30000 }); H.wait(800); }
function readUrl(hwnd, label) {
  // 两个耗时都记：ms_total 是量腿进程内的作用域读取（判据原文那个 ≤400ms 指的是它），
  // wall_ms 是"产品真付的钱"——含 PowerShell 冷启动与 Add-Type 编译（R2-1 实测基线约 430ms）。
  const t0 = Date.now();
  const r = cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LEG, '-Hwnd', String(hwnd), '-Label', label],
    { encoding: 'utf8', timeout: 120000 });
  const j = jsonLine(r.stdout) || { error: 'rc=' + r.status + ' ' + String(r.stderr || '').replace(/\s+/g, ' ').slice(0, 200) };
  j.wall_ms = Date.now() - t0;
  return j;
}
function norm(u) {
  const s = String(u || '').trim();
  if (!s) return '';
  return s.replace(/\s+/g, '').replace(/\/$/, '').toLowerCase();
}
function median(a) { const s = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; }

function writeFixtures() {
  const files = {};
  files['spa.html'] = '<!doctype html><meta charset="utf-8"><title>DMKSPA</title><h1>spa</h1>';
  files['long.html'] = '<!doctype html><meta charset="utf-8"><title>DMKLONGQ</title><h1>long query</h1>';
  files['中文路径-页.html'] = '<!doctype html><meta charset="utf-8"><title>DMKCJKPATH</title><h1>cjk</h1>';
  files['push.html'] = '<!doctype html><meta charset="utf-8"><title>DMKPUSH</title><h1>push</h1>' +
    '<script>setTimeout(function(){history.pushState({}, "", "#/order/7788");}, 300);</script>';
  files['target.html'] = '<!doctype html><meta charset="utf-8"><title>DMKTARGET</title><h1>target</h1>';
  files['redirect.html'] = '<!doctype html><meta charset="utf-8"><title>DMKREDIR</title>' +
    '<script>location.replace("target.html?from=redir");</script>';
  Object.keys(files).forEach((f) => fs.writeFileSync(path.join(OUT, f), files[f]));
  // Smallest possible real PDF (one empty page) so the Edge PDF viewer path is exercised, not a fake extension.
  const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
  fs.writeFileSync(path.join(OUT, 'dmkpdf.pdf'), pdf);
  const fileUrl = (f) => 'file:///' + path.join(OUT, f).replace(/\\/g, '/');
  return { fileUrl };
}

function pages(FU) {
  return [
    { kind: '普通 https', url: 'https://example.com/', title: 'Example Domain', loose: true },
    { kind: '带查询串', url: 'https://www.bing.com/search?q=deskmark+uia+%E6%A0%87%E6%B3%A8', title: 'deskmark uia', loose: true },
    { kind: '带片段(#)', url: FU('spa.html') + '#detail/42', title: 'DMKSPA' },
    { kind: '超长查询(24 参)', url: FU('long.html') + '?' + Array.from({ length: 24 }, (_, i) => 'p' + i + '=value' + i + i).join('&'), title: 'DMKLONGQ' },
    { kind: '百分号中文路径', url: encodeURI(FU('中文路径-页.html')), title: 'DMKCJKPATH', loose: true },
    { kind: 'about:blank', url: 'about:blank', title: 'about:blank' },
    { kind: 'data: 内联页', url: 'data:text/html,<!doctype html><title>DMKDATA</title><h1>inline</h1>', title: 'DMKDATA', expect: 'data:text/html,', loose: true },
    { kind: '本地 PDF 查看器', url: FU('dmkpdf.pdf'), title: 'dmkpdf', settleMs: SETTLE_MS + 2000 },
    { kind: 'pushState 改地址', url: FU('push.html'), title: 'DMKPUSH', expect: FU('push.html') + '#/order/7788', settleMs: SETTLE_MS + 900 },
    // 本地重定向：不靠外网也能复算"跳转之后地址栏报的是原始地址还是当前地址"。
    { kind: '重定向(本地 file→file)', url: FU('redirect.html'), title: 'DMKTARGET', expect: FU('target.html?from=redir'), settleMs: SETTLE_MS + 1200 },
    // 外网那条只在能连时有效：本机连 github 慢到 30s 内出不来标题，跑不出来就记"没测到"，不折算成失败。
    { kind: '重定向(https 外网)', url: 'http://github.com/login', title: 'Sign in to GitHub', expect: 'https://github.com/login', loose: true, external: true },
  ];
}

// 命中判定分档，全都能在 result.json 里复核。为什么不能只准字面相等（run2 实测逼出来的）：
//   地址栏 ValuePattern 给的是"显示文本"，浏览器会自己规范化 ——
//   file:/// 协议被剥掉（#3/#4/#5/#8/#9）、查询串里的百分号转义被还原（#2/#5）、站点重定向后 host 变了（#2）。
//   这些都是"读到了且读对了当前地址"，不是"读不到"。所以拆两档：
//   aligned = 与请求地址能对齐（exact / 两侧解码后相等 / 补回协议后相等 / 互为前缀）
//   literal = 字面完全相等（Gemini 判据按最严字面读时用的是这一档）
function dec(s) { try { return decodeURIComponent(String(s || '')); } catch (e) { return String(s || ''); } }
function judge(got, want, loose) {
  const g = norm(got), w = norm(want);
  if (!g) return { mode: 'none', aligned: false, literal: false };
  const literal = g === w;
  if (literal) return { mode: 'exact', aligned: true, literal: true };
  const dg = dec(g), dw = dec(w);
  if (dg === dw) return { mode: 'decoded', aligned: true, literal: false };
  if (dg && ('file:///' + dg) === dw) return { mode: 'scheme-stripped', aligned: true, literal: false };
  if (loose && (dg.indexOf(dw) === 0 || dw.indexOf(dg) === 0)) return { mode: 'prefix', aligned: true, literal: false };
  // 读到的是另一条真地址（站点自己跳了）：不算命中，但也不能算"读不到"，单独记账。
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(dg) || dg.indexOf('/') === 0) return { mode: 'redirect', aligned: false, literal: false };
  return { mode: 'none', aligned: false, literal: false };
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const { fileUrl } = writeFixtures();

  log('=== 出厂态 9222 有没有在听（不开调试口，只看现状）===');
  const ns = cp.spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', timeout: 60000 });
  const listen = String(ns.stdout || '').split(/\r?\n/).filter((l) => l.indexOf(':9222') >= 0 && /LISTENING/i.test(l));
  log('  9222 监听条目=' + listen.length + (listen.length ? '：' + listen[0].trim() : '（默认没在听 —— 远程调试不是白拿的）'));

  if (!fs.existsSync(EDGE)) { log('  找不到 Edge，本实验判"没测到"'); process.exitCode = 2; return; }

  const rows = [];
  // R23_ONLY=3 or 1,3,9 runs a subset. Needed because a full pass starts/stops ten Edge instances; without
  // it a single broken leg wastes minutes instead of being caught on one page.
  const only = (process.env.R23_ONLY || '').split(',').map((x) => parseInt(x.trim(), 10)).filter(Number.isFinite);
  const cases = pages(fileUrl).filter((_, i) => !only.length || only.indexOf(i + 1) >= 0);
  if (only.length) log('  子集模式 R23_ONLY=' + only.join(','));
  cases.forEach((c, i) => {
    log('');
    log('=== #' + (i + 1) + ' ' + c.kind + ' ===');
    // 一页一个新 profile：复用同一个 --user-data-dir 时 Edge 会弹"恢复会话"并多开一扇窗，
    // findWindow 见到同名多扇就不敢猜，整条会被误判成 E_WINDOW。新 profile 也顺手保证每页都是冷启动。
    const profile = path.join(OUT, 'edge-profile-' + i);
    const child = cp.spawn(EDGE, ['--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
      '--disable-sync', '--hide-crash-restore-bubble', '--window-size=1100,760', '--window-position=1150,120', c.url],
    { stdio: 'ignore', detached: true });
    child.unref();
    let win = null;
    const t0 = Date.now();
    while (!win && Date.now() - t0 < 30000) { H.wait(600); win = findWindow(c.title || 'Microsoft Edge'); }
    if (!win) {
      const dump = dumpWindows(c.title || 'Microsoft Edge');
      log('  窗口没找到（或同名多扇不敢猜），丢掉这条。门标题=' + JSON.stringify(c.title || 'Microsoft Edge') + ' 现场同名窗=' + dump);
      killTree(child.pid);
      rows.push({ kind: c.kind, url: c.url, error: 'E_WINDOW', windows_seen: dump });
      return;
    }
    H.wait(c.settleMs || SETTLE_MS);
    const m = readUrl(win.hwnd, c.kind);
    m.kind = c.kind;
    m.expect = c.expect || c.url;
    m.requested = c.url;
    m.external = !!c.external;
    m.root_title = m.root_title || '';
    const jd = judge(m.url, m.expect, !!c.loose);
    m.hitMode = jd.mode; m.aligned = jd.aligned; m.literalHit = jd.literal;
    m.ok = jd.aligned;
    m.title_has_full_url = norm(m.root_title).length > 3 && norm(m.expect).indexOf(norm(m.root_title)) >= 0;
    m.title_len = String(m.root_title).length;
    log('  UIA 地址栏=' + String(m.url || m.error || '∅').slice(0, 96));
    log('  期望=' + String(m.expect).slice(0, 96));
    log('  命中=' + (m.ok ? '是（' + m.hitMode + '）' : '否') + '  rank=' + m.pick_rank +
      ' Edit 节点=' + m.edits + ' 走了 ' + m.visited + ' 个节点 耗时=' + m.ms_total + 'ms 根标题=' + JSON.stringify(m.root_title).slice(0, 60));
    rows.push(m);
    killTree(child.pid);
    fs.rmSync(profile, { recursive: true, force: true });
  });

  const usable = rows.filter((r) => !r.error);
  const hits = usable.filter((r) => r.aligned);
  const lits = usable.filter((r) => r.literalHit);
  const redirs = usable.filter((r) => r.hitMode === 'redirect');
  const ms = usable.map((r) => Number(r.ms_total)).filter((x) => Number.isFinite(x));
  const med = median(ms);
  const pct = (n) => (usable.length ? Math.round((n / usable.length) * 1000) / 10 : null);
  const rate = pct(hits.length);
  // 分母 0 时报"没测到"，不报 0%：0% 会被读成"量腿跑通了但全没命中"，那是撒谎（run1 就是这么被骗过一次）。
  const fmtPct = (v) => (v === null ? '没测到（分母 0）' : v + '%');
  const titleOk = usable.filter((r) => r.title_has_full_url).length;
  log('');
  log('=== 判据结论 ===');
  log('  口径 A「与请求地址能对齐」命中率=' + fmtPct(rate) + '（' + hits.length + '/' + usable.length + '）——阈值 ≥80%');
  log('  口径 B「字面完全相同」命中率=' + fmtPct(pct(lits.length)) + '（' + lits.length + '/' + usable.length + '）');
  log('  其中读到"另一条真实地址"（站点跳转）=' + redirs.length + ' 条：' + (redirs.map((r) => r.kind).join('，') || '无'));
  log('  作用域读取中位耗时=' + (med == null ? 'n/a' : med + 'ms') + '；阈值 ≤400ms（>1000ms 判死）');
  const wallMed = median(usable.map((r) => Number(r.wall_ms)).filter((x) => Number.isFinite(x)));
  log('  同一条读数按"每次新起进程"算的产品成本中位=' + (wallMed == null ? 'n/a' : wallMed + 'ms') +
    '（含 PS 冷启动与 Add-Type；判据原文的 ≤400ms 指的是上一行那个进程内读数，两行不能混用）');
  log('  只用根标题能还原完整 URL 的比例=' + titleOk + '/' + usable.length + '（这就是现役标题派生路径的天花板）');
  const alive = rate >= 80 && med != null && med <= 400;
  const aliveStrict = pct(lits.length) >= 80 && med != null && med <= 400;
  const dead = rate < 40 || (med != null && med > 1000);
  const verdict = usable.length === 0 ? '没测到（一条可用读数都没有，先修量腿再谈活死）'
    : alive ? '活' : (dead ? '死' : '中间态（未达活，也够不上死）');
  log('  判定：口径 A ' + verdict +
    '；口径 B（最严字面）' + (aliveStrict ? '活' : '不达"活"，差在浏览器规范化而非读不到（逐条见上）'));
  rows.forEach((r, i) => log('   #' + (i + 1) + ' ' + String(r.kind).padEnd(20) +
    (r.error ? '没测到 ' + r.error : ((r.aligned ? '对齐 ✓' : '未对齐 ·') + '(' + r.hitMode + (r.literalHit ? '/字面✓' : '') + ')')) +
    ' ' + String(r.ms_total) + 'ms rank=' + r.pick_rank + ' edits=' + r.edits));
  log('  边界：命中率的分母只算"窗口真找到"的页；data:/about:blank 这类非 http 口按同一判据算，' +
    '因为产品卷宗也要能回填它们；pushState 那条测的是"客户端主动改地址后我们还报不报得准"。');
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({
    at: new Date().toISOString(), settleMs: SETTLE_MS, listen9222: listen.length, rows, rate, med,
    literalRate: pct(lits.length), redirectKinds: redirs.map((r) => r.kind), wallMed,
  }, null, 1) + '\n');
  log('  明细：' + path.join(OUT, 'result.json'));
}

try { main(); } catch (e) { log('R23: ERROR ' + e.message + '\n' + String(e.stack || '').split('\n').slice(0, 4).join('\n')); process.exitCode = 2; }
