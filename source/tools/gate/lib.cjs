'use strict';
// 闸门公共件：只放"怎么读仓库"，不放判据（判据在 checks-*.cjs）。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

function git(args, cwd) {
  // 数组传参 + 不看 shell：cmd 下 2>/dev/null 之类会当场失效（1042 踩过）
  const r = spawnSync('git', args, { cwd: cwd || ROOT, encoding: 'utf8', windowsHide: true });
  return { status: r.status, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

function trackedFiles() {
  const r = git(['-c', 'core.quotePath=false', 'ls-files']);
  if (r.status !== 0) return [];
  return r.out.split(/\r?\n/).filter(Boolean);
}

function readJson(rel) {
  const file = path.join(ROOT, rel);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readText(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

const WALK_SKIP = new Set(['.git', 'node_modules', 'var', '.qoder']);

function walk(relDir) {
  const base = path.join(ROOT, relDir);
  const out = [];
  if (!fs.existsSync(base)) return out;
  const stack = [base];
  while (stack.length) {
    const dir = stack.pop();
    fs.readdirSync(dir, { withFileTypes: true }).forEach((ent) => {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!WALK_SKIP.has(ent.name)) stack.push(full);
        return;
      }
      out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
    });
  }
  return out.sort();
}

function lineCount(file) {
  const txt = fs.readFileSync(file, 'utf8');
  if (txt === '') return 0;
  return txt.split(/\r?\n/).length;
}

// 注释遮罩：判"这条规则有没有真被消费"时，注释里的名字不算命中（学 1042 SE-042 的口径）
function stripComments(text, lang) {
  if (lang === 'js') return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  if (lang === 'ps') return text.replace(/<#[\s\S]*?>#>/g, '').replace(/(^|\s)#.*$/gm, '$1');
  if (lang === 'md') return text;
  return text;
}

function langOf(file) {
  if (/\.(cjs|mjs|js)$/.test(file)) return 'js';
  if (/\.(ps1|psm1)$/.test(file)) return 'ps';
  if (/\.md$/.test(file)) return 'md';
  if (/\.(json|cjs)$/.test(file)) return 'json';
  return 'other';
}

function branchName() {
  // 首笔之前 HEAD 是不存在的引用，rev-parse 会 128；symbolic-ref 在 unborn 分支上照样给得出名字
  const r = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (r.status === 0 && r.out.trim() && r.out.trim() !== 'HEAD') return r.out.trim();
  const s = git(['symbolic-ref', '--short', 'HEAD']);
  return s.status === 0 ? s.out.trim() : 'unknown';
}

function head() {
  const r = git(['rev-parse', 'HEAD']);
  return r.status === 0 ? r.out.trim() : '';
}

function report(name, errors, warnings, meta) {
  return { name, ok: errors.length === 0, errors, warnings, meta: meta || {} };
}

module.exports = { ROOT, git, trackedFiles, readJson, readText, walk, lineCount, stripComments, langOf, branchName, head, report };
