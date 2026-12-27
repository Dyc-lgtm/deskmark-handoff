'use strict';
// 静态判据：密钥、编码、路径、目录归属、依赖方向。
const fs = require('fs');
const path = require('path');
const { ROOT, git, readJson, trackedFiles, walk, report } = require('./lib.cjs');

// 本文件自身的规则字符串带 DM-SELF 标记，扫描时跳过该行，避免自己把自己判红。
const SECRET_PATTERNS = [
  { name: 'private-key', re: /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/ },
  { name: 'aws-akid', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'aliyun-akid', re: /\bLTAI[A-Za-z0-9]{12,20}\b/ },
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'generic-cred', re: /(?:password|passwd|secret|api[_-]?key|access[_-]?token|private[_-]?token)\s*[:=]\s*["'][^"'\s]{8,}["']/i },
  { name: ' bearer', re: /[Aa]uthorization\s*[:=]\s*["']?Bearer\s+[A-Za-z0-9._~+/-]{16,}/ }
];

function sourceFiles() {
  return Array.from(new Set(trackedFiles().concat(walk('.')))).filter(
    (f) => !/^var\//.test(f) && !/^node_modules\//.test(f) && /\.(cjs|mjs|js|ts|tsx|json|md|ps1|psm1|txt|yml|yaml|html|css)$/.test(f)
  );
}

function secretScan(files) {
  const errors = [];
  files.forEach((file) => {
    let text;
    try {
      text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    } catch (_e) {
      return;
    }
    text.split(/\r?\n/).forEach((line, i) => {
      if (line.indexOf('DM-SELF') >= 0) return;
      SECRET_PATTERNS.forEach((p) => {
        if (p.re.test(line)) errors.push(file + ':' + (i + 1) + ' 命中密钥特征 ' + p.name);
      });
    });
  });
  return errors;
}

function psEncoding(files) {
  const errors = [];
  const warnings = [];
  files.filter((f) => /\.(ps1|psm1)$/.test(f)).forEach((file) => {
    let buf;
    try {
      buf = fs.readFileSync(path.join(ROOT, file));
    } catch (_e) {
      return; // 多窗口共用工作树，扫到一半文件被别窗动过不算判据失败
    }
    if (buf.length < 3 || buf[0] !== 0xef || buf[1] !== 0xbb || buf[2] !== 0xbf) {
      errors.push(file + ': 缺 UTF-8 BOM —— PowerShell 5.1 会按 ANSI 读，中文与引号当场变形（DM-011）');
    }
    if (buf.indexOf(0x0a) >= 0 && buf.indexOf(0x0d) < 0) {
      errors.push(file + ': 不是 CRLF 行尾（DM-011）');
    }
    if (/[^\x00-\x7f]/.test(buf.slice(3).toString('utf8'))) {
      warnings.push(file + ': 探针脚本含非 ASCII 字符，建议注释走英文（DM-011）');
    }
  });
  return { errors, warnings };
}

// PowerShell 变量名不分大小写：`param([int]$Dark)` 之后写一行 `$dark = 0`，盖掉的正是阈值本身。
// 12-27 的活体探针就这么把 -Dark/-Bright 变成自增计数器，读数看着像证据（F-009）。
// 判据取"参数名"与"赋值名"只在大小写上不同这一形状，同名的正常复用不报。
function psParamShadow(files) {
  const errors = [];
  files.filter((f) => /\.(ps1|psm1)$/.test(f)).forEach((file) => {
    let text;
    try {
      text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    } catch (_e) {
      return; // 多窗口共用工作树，扫到一半文件被别窗动过不算判据失败
    }
    let pm = text.match(/param\s*\(([\s\S]*?)\r?\n\)/);
    if (!pm) pm = text.match(/param\s*\(([^\r\n]*)\)/);
    if (!pm) return;
    const names = [];
    let m;
    const reName = /\$([A-Za-z_][A-Za-z0-9_]*)/g;
    while ((m = reName.exec(pm[1]))) names.push(m[1]);
    const clash = {};
    const reSet = /\$([A-Za-z_][A-Za-z0-9_]*)\s*(?:=(?!=)|\+\+|--)/g;
    while ((m = reSet.exec(text))) {
      const v = m[1];
      names.forEach((p) => {
        if (p.toLowerCase() === v.toLowerCase() && p !== v) clash[p] = (clash[p] || 0) + 1;
      });
    }
    Object.keys(clash).forEach((p) => {
      errors.push('DM-019：' + file + ' 的参数 $' + p + ' 被只差大小写的赋值盖掉（共 ' + clash[p] + ' 处）——PowerShell 变量名不分大小写，阈值/初值会静默失效（F-009）');
    });
  });
  return errors;
}

// 悬浮层的字段对不上 schema 时，桥会把每一次真圈选都判成 E_OVERLAY_SCHEMA——桌面上层照样弹、照样收，
// 只有最终读数变红，12-27 就为这口返工过一次。契约测试里有同一条腿，但它是"跑测试才知道"，
// 这条放在静态层：改了 .ps1 或 .schema.json 任一边，闸门当场说清缺哪几个字段。
function overlayFieldParity(psRel, schemaRel) {
  let ps;
  let schema;
  try {
    ps = fs.readFileSync(path.join(ROOT, psRel || 'picker/overlay.ps1'), 'utf8');
    schema = JSON.parse(fs.readFileSync(path.join(ROOT, schemaRel || 'schema/overlay.schema.json'), 'utf8'));
  } catch (_e) {
    return []; // 文件不在由 schema-live / ownership 那两条报，这里不重复报错
  }
  const emitted = new Set();
  const lines = ps.split(/\r?\n/);
  // 回吐只有两种形状：Emit ([ordered]@{ ... })（退路那条）与 $out = [ordered]@{ ... }（成功那条）。
  // 故意不认通用的 [ordered]@{ ——cover/Build-Rect 也用这个字面量，认了就把 x/y/w/h 当成回吐字段误报。
  const START = /^\s*(?:Emit\s*\(?\s*|\$out\s*=\s*)\[ordered\]@\{/;
  let depth = 0;
  lines.forEach((line) => {
    if (depth === 0) {
      if (!START.test(line)) return;
      depth = (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
      const first = line.slice(line.indexOf('[ordered]@{') + 11).match(/^\s*([A-Za-z][A-Za-z0-9]*)\s*=/);
      if (first) emitted.add(first[1]);
      return;
    }
    const k = line.match(/^\s*([A-Za-z][A-Za-z0-9]*)\s*=/);
    if (k) emitted.add(k[1]);
    depth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
  });
  lines.forEach((line) => {
    const m = line.match(/\$out\.([A-Za-z][A-Za-z0-9]*)\s*=/);
    if (m) emitted.add(m[1]);
  });
  const declared = Object.keys((schema.properties) || {});
  const errors = [];
  // 形状一改就解析不到任何回吐块 → 这条判据会悄悄变成空跑，所以先自证"我确实读到了字段"
  if (!emitted.size) {
    errors.push('DM-020：' + (psRel || 'picker/overlay.ps1') + ' 里一个回吐块都没解析到——判据变空跑了，形状改了要同步这条腿');
    return errors;
  }
  const missing = [];
  emitted.forEach((k) => {
    if (declared.indexOf(k) < 0) missing.push(k);
  });
  const silent = [];
  (schema.required || []).forEach((k) => {
    if (!emitted.has(k)) silent.push(k);
  });
  const psName = psRel || 'picker/overlay.ps1';
  if (missing.length) errors.push('DM-020：' + psName + ' 会回吐但 schema 没声明的字段 → ' + missing.join(', ') + '（additionalProperties:false，桥会整条拒收）');
  if (silent.length) errors.push('DM-020：schema 把 ' + silent.join(', ') + ' 列为 required，但 ' + psName + ' 两条退路都没回吐它');
  return errors;
}

function paths(ownership) {
  const errors = [];
  // 首笔之前 trackedFiles() 是空的，只查已入库文件等于不查；所以这条腿扫工作树（walk 已跳过 .git/var/node_modules）
  const present = walk('.');
  (ownership.neverTrack || []).forEach((glob) => {
    const re = new RegExp('^' + String(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\/$/, '/.*') + '$');
    present.forEach((f) => {
      if (re.test(f)) errors.push('DM-006：' + f + ' 落在 neverTrack（' + glob + '）里，运行数据不得入库');
    });
  });
  return errors.concat(neverTrackActuallyIgnored(ownership), nonAsciiDirs());
}

// neverTrack 写进 json 不算拦住——真拦住的是 .gitignore。所以拿 git 自己的判定当证据：
// 给每条 glob 造一个探针路径，问 `git check-ignore`，它说不忽略就是假账。
function neverTrackActuallyIgnored(ownership) {
  const errors = [];
  (ownership.neverTrack || []).forEach((glob) => {
    const g = String(glob);
    let probe;
    if (/\/$/.test(g)) probe = g + 'probe.txt';            // 目录型：探一个里面的路径
    else if (/\*/.test(g)) probe = g.replace(/\*/, 'probe'); // 通配型：拿一个会被它命中的名字
    else probe = g;                                        // 字面型：直接拿它自己
    const r = git(['check-ignore', '-q', probe]);
    if (r.status !== 0) errors.push('DM-006：neverTrack 的「' + g + '」git 并不忽略（探针 ' + probe + ' 未被忽略）——只写在 json 里不算拦住');
  });
  return errors;
}

// 目录段必须 ASCII（文件名可用中文）：git 状态会把中文路径打成八进制转义、PowerShell 5.1 读无 BOM 当 ANSI，
// 两边都踩过。放在 paths 里而不是新立一条规则，是为了让「路径卫生」只有一个出口报错。
function nonAsciiDirs() {
  const errors = [];
  sourceFiles().forEach((f) => {
    const segs = f.split('/');
    const bad = segs.slice(0, -1).filter((s) => /[^\x20-\x7e]/.test(s));
    if (bad.length) {
      errors.push('DM-006：目录段含非 ASCII（' + bad.join('/') + '）→ ' + f + '；目录名一律 ASCII，文件名才可用中文');
    }
  });
  return errors;
}

function ownershipCheck(ownership) {
  const errors = [];
  const warnings = [];
  const registered = Object.keys(ownership.top || {});
  const present = fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'var')
    .map((e) => e.name);
  const extras = ['var'].filter((d) => fs.existsSync(path.join(ROOT, d)));
  present.concat(extras).forEach((d) => {
    if (registered.indexOf(d) < 0) errors.push('DM-003：顶层目录 ' + d + '/ 未在 docs/ownership.json 登记职责');
  });
  registered.forEach((d) => {
    if (!fs.existsSync(path.join(ROOT, d))) warnings.push('DM-003：ownership.json 登记了 ' + d + '/ 但目录不存在（漂移）');
  });
  return { errors, warnings };
}

// 依赖单向：core 不认得任何适配层；picker/plugins 不互相 import
const LAYER = { core: [], picker: ['core', 'schema'], plugins: ['core', 'schema'], cli: ['core', 'picker', 'schema'], tools: ['schema'] };

function deps() {
  const errors = [];
  Object.keys(LAYER).forEach((layer) => {
    walk(layer).forEach((file) => {
      if (!/\.(cjs|js|mjs)$/.test(file)) return;
      const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
      const re = /require\(\s*['"]\.\.\/([a-z]+)/g;
      let m;
      while ((m = re.exec(text))) {
        const target = m[1];
        if (target === layer) continue;
        const allowed = LAYER[layer];
        if (allowed.indexOf(target) < 0) {
          errors.push('DM-013：' + file + ' 引用了 ../' + target + '（' + layer + ' 只允许 → ' + (allowed.join('/') || '无') + '）');
        }
      }
    });
  });
  return errors;
}

function build(opts) {
  const o = opts || {};
  const files = o.files || sourceFiles();
  const ownership = readJson('docs/ownership.json');
  const ps = psEncoding(files);
  const own = ownershipCheck(ownership);
  return [
    report('secret-scan', secretScan(files), []),
    report('ps-encoding', ps.errors, ps.warnings),
    report('ps-param-shadow', psParamShadow(files), []),
    report('overlay-fields', overlayFieldParity(), []),
    report('freeze-fields', overlayFieldParity('picker/freeze.ps1', 'schema/freeze.schema.json'), []),
    report('toast-fields', overlayFieldParity('picker/toast.ps1', 'schema/toast.schema.json'), []),
    report('paths', paths(ownership), []),
    report('ownership', own.errors, own.warnings),
    report('deps', deps(), [])
  ];
}

module.exports = { build, secretScan, psEncoding, psParamShadow, overlayFieldParity, paths, nonAsciiDirs, ownershipCheck, deps, SECRET_PATTERNS, sourceFiles };
