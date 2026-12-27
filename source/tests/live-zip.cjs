'use strict';
// ZIP 的活体腿：自家解析器说"包没问题"不算数，要拿**别人的解压器**（.NET BCL / System.Drawing）打开看。
// 这条不进闸门清单（要 PowerShell 与真文件系统），复算：node tests/live-zip.cjs
// 全程只在 var/out/zip 里活动，图是自己画的，不碰团长正在用的任何程序。
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { createStore } = require('../core/store.cjs');
const { sendOne } = require('../cli/send.cjs');
const { parseZip } = require('../core/zip.cjs');

const ROOT = path.join(__dirname, '..');
const PS = process.env.DESKMARK_PS || '<windir>\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
const OUT = path.join(ROOT, 'var', 'out', 'zip');
const failures = [];
const notes = [];
const MARKER = '打包活体验证-中文原话';

function check(cond, msg) {
  if (cond) notes.push('  ok  ' + msg);
  else failures.push(msg);
  return cond;
}

function psFile(file, args) {
  const r = cp.spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file].concat(args), {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  const line = String(r.stdout || '').split(/\r?\n/).filter(Boolean).pop();
  if (r.status !== 0 || !line) throw new Error('E_PS: ' + path.basename(file) + ' -> ' + String(r.stderr || '').split(/\r?\n/)[0]);
  return JSON.parse(line);
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const pngSrc = path.join(OUT, 'drawn.png');
  const made = psFile(path.join(ROOT, 'tests', 'fixtures', 'make-png.ps1'), ['-File', pngSrc, '-Width', '120', '-Height', '80']);
  check(made.w === 120 && made.h === 80, '自己画的图起得来：' + made.w + 'x' + made.h);
  const pngBytes = fs.readFileSync(pngSrc);
  const sha = crypto.createHash('sha256').update(pngBytes).digest('hex');

  const store = createStore({ root: path.join(OUT, 'box') });
  const ann = store.add({
    note: MARKER,
    intent: 'fix',
    source: 'picker',
    target: {
      kind: 'uia',
      app: { process: 'explorer', framework: 'DirectUI', elementAccess: true },
      element: { controlType: 'Button', name: '确定', rect: { x: 400, y: 300, w: 80, h: 26 } },
    },
    evidence: { images: [{ file: 'target.png', kind: 'target', w: 120, h: 80, bytes: pngBytes.length, marked: true }] },
  });
  store.writeAsset(ann.id, 'target.png', pngBytes);
  const t0 = Date.now();
  const sent = sendOne({ id: ann.id, channel: 'drag', store });
  check(!!sent.bundle && sent.bundle.ok === true, 'drag 通道出了包：' + (sent.bundle && sent.bundle.path));
  const mine = parseZip(fs.readFileSync(sent.bundle.path));
  check(mine.length === 3, '自家解析器读到三条：' + mine.map((e) => e.name).join(' , '));

  const ext = path.join(OUT, 'extract');
  const t1 = Date.now();
  const seen = psFile(path.join(ROOT, 'tests', 'fixtures', 'unzip-verify.ps1'), ['-Zip', sent.bundle.path, '-OutDir', ext, '-Marker', MARKER, '-PngName', 'target.png']);
  const bclMs = Date.now() - t1;
  check(seen.count === mine.length, '.NET 读到的条目数与自家一致：' + seen.count);
  check(
    seen.entries.map((e) => e.name).sort().join(',') === mine.map((e) => e.name).sort().join(','),
    'UTF-8 名字标志被认账：' + seen.entries.map((e) => e.name.split('/').pop()).join(' , ')
  );
  check(seen.entries.every((e) => mine.some((m) => m.name === e.name && m.size === e.length)), '每条尺寸两边对得上');
  check(seen.pngSize === pngBytes.length, '解出来的 PNG 字节数一致：' + seen.pngSize);
  check(seen.pngSha256 === sha, '解出来的 PNG 逐字节同哈希（BCL 读的正是我们写的那份）');
  check(seen.markerHit === true, '正文里的中文原话在解压件里命中（BOM 无关，按 UTF-8 读）');
  check(seen.mdChars > 200, '正文长度看着是完整一份：' + seen.mdChars + ' 字');

  const origin = psFile(path.join(ROOT, 'tests', 'fixtures', 'probe-png.ps1'), ['-File', pngSrc]);
  const unpacked = psFile(path.join(ROOT, 'tests', 'fixtures', 'probe-png.ps1'), ['-File', path.join(ext, ann.id, 'target.png')]);
  check(
    origin.r === unpacked.r && origin.g === unpacked.g && origin.b === unpacked.b,
    'System.Drawing 解出的中心像素一致：' + origin.r + ',' + origin.g + ',' + origin.b + ' → ' + unpacked.r + ',' + unpacked.g + ',' + unpacked.b
  );

  // 半份文件必须被拒收，不能"打开再说"——否则 Agent 会拿到一缺件的卷宗还以为齐了
  const cutPath = path.join(OUT, 'half.zip');
  fs.writeFileSync(cutPath, Buffer.from(fs.readFileSync(sent.bundle.path).slice(0, Math.floor(sent.bundle.size * 0.7))));
  let cutErr = '';
  try {
    psFile(path.join(ROOT, 'tests', 'fixtures', 'unzip-verify.ps1'), ['-Zip', cutPath, '-OutDir', path.join(OUT, 'half-out'), '-PngName', 'target.png']);
  } catch (e) {
    cutErr = String(e.message || e);
  }
  check(/E_PS/.test(cutErr), '截断的包 BCL 当场报错：' + cutErr.split('\n')[0].slice(0, 90));

  notes.push('  --  打包 ' + sent.elapsedMs + 'ms / BCL 解压校验 ' + bclMs + 'ms / 包 ' + sent.bundle.size + ' 字节');
  notes.forEach((n) => console.log(n));
  failures.forEach((f) => console.log('  X ' + f));
  if (failures.length) {
    console.log('LIVE: FAIL ' + failures.length + ' 条不对');
    process.exitCode = 1;
    return;
  }
  console.log('LIVE: PASS 第三方解压器打得开，且半份包会被拒收');
}

try {
  main();
} catch (e) {
  console.log('LIVE: ERROR ' + e.message);
  process.exitCode = 2;
}
