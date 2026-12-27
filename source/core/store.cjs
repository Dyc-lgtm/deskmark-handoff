'use strict';
// 匣子落盘：一条批注＝一个目录（annotation.json / annotation.md / target.png / context.png / window.png / source.json）。
// 为什么不用单文件 JSON（1042 现役做法）：截图和探针是二进制/大文本，塞一个文件里既难 diff 也没法整体拖给 Agent。
// v2 语义（ADR-0004）：匣子是档案柜，不是桌面指针——任何落盘动作都不许因为界面变了就把批注判死。
const fs = require('fs');
const path = require('path');
const { buildAnnotation, validateAnnotation } = require('./annotation.cjs');
const { migrate, needsMigration } = require('./migrate.cjs');
const { clean, safeFileName } = require('./norm.cjs');
const { packDir, writeZip } = require('./zip.cjs');

const MAX_LIST = 2000;
const CHANNELS = ['clipboard', 'file', 'drag', 'mcp', 'harness', 'http'];
// delivered＝真的交到对方手上；rendered＝只出了正文/包（通道没确认真的送达）；failed＝这次没投出去
const RESULTS = ['delivered', 'rendered', 'failed'];

function defaultRoot() {
  const env = process.env.DESKMARK_HOME;
  if (env) return path.resolve(String(env));
  return path.join(__dirname, '..', 'var', 'box');
}

function safeId(id) {
  const s = String(id || '');
  if (!/^dm-[0-9]{8}-[0-9a-f]{6}$/.test(s)) throw new Error('E_BAD_ID');
  return s;
}

function assetName(name) {
  const s = safeFileName(name);
  if (!s || !/^[A-Za-z0-9._-]+\.(png|json|md|txt|zip)$/i.test(s)) throw new Error('E_ASSET_NAME');
  return s;
}

function writeFile0600(file, data) {
  if (Buffer.isBuffer(data)) fs.writeFileSync(file, data, { mode: 0o600 });
  else fs.writeFileSync(file, String(data), { encoding: 'utf8', mode: 0o600 });
}

function atomically(file, text) {
  const tmp = file + '.tmp-' + process.pid;
  writeFile0600(tmp, text);
  fs.renameSync(tmp, file);
}

function createStore(opts) {
  const o = opts || {};
  const root = o.root ? path.resolve(String(o.root)) : defaultRoot();
  const now = typeof o.now === 'function' ? o.now : () => new Date();
  fs.mkdirSync(root, { recursive: true });

  function dirOf(id) {
    return path.join(root, safeId(id));
  }
  function jsonOf(id) {
    return path.join(dirOf(id), 'annotation.json');
  }

  // 读盘永远先过迁移：v1 记录照样能读、能发、能渲染，但内存里只存在一种形状
  function readMigrated(id) {
    const file = jsonOf(id);
    let raw;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e && e.code === 'ENOENT') throw new Error('E_ANNOTATION_NOT_FOUND');
      throw new Error('E_STORE_READ');
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (_e) {
      throw new Error('E_STORE_CORRUPT');
    }
    const m = migrate(data);
    if (m.error) {
      const err = new Error('E_STORE_VERSION: ' + m.error);
      err.id = id;
      throw err;
    }
    const res = validateAnnotation(m.obj);
    if (!res.ok) {
      const err = new Error('E_STORE_SCHEMA_DRIFT: ' + res.errors.slice(0, 3).join(' | '));
      err.errors = res.errors;
      err.id = id;
      throw err;
    }
    return { ann: m.obj, notes: m.notes };
  }

  function read(id) {
    return readMigrated(id).ann;
  }

  function add(input) {
    const ann = buildAnnotation(input, { now });
    const dir = dirOf(ann.id);
    if (fs.existsSync(dir)) throw new Error('E_ID_COLLISION');
    fs.mkdirSync(dir, { recursive: true });
    try {
      atomically(path.join(dir, 'annotation.json'), JSON.stringify(ann, null, 2) + '\n');
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }
    return ann;
  }

  // upgrade 只在显式调用时回写：读盘不改盘，免得一次 list() 把整抽屉的 mtime 全刷了
  function upgrade(id) {
    const { ann, notes } = readMigrated(id);
    if (!notes.length) return { ann, notes };
    atomically(jsonOf(id), JSON.stringify(ann, null, 2) + '\n');
    return { ann, notes };
  }

  function patch(id, mutate) {
    const ann = read(id);
    const next = mutate(ann) || ann;
    next.updatedAt = new Date(now()).toISOString();
    const res = validateAnnotation(next);
    if (!res.ok) {
      const err = new Error('E_SCHEMA_FAILED: ' + res.errors.slice(0, 3).join(' | '));
      err.errors = res.errors;
      throw err;
    }
    atomically(jsonOf(id), JSON.stringify(next, null, 2) + '\n');
    return next;
  }

  function writeAsset(id, name, data) {
    const file = assetName(name);
    const dir = dirOf(id);
    fs.mkdirSync(dir, { recursive: true });
    writeFile0600(path.join(dir, file), data);
    return path.join(dir, file);
  }

  function hasAsset(id, name) {
    try {
      return fs.existsSync(path.join(dirOf(id), assetName(name)));
    } catch (_e) {
      return false;
    }
  }

  // 出一份"整份可拖走"的包：一条卷宗＝一个目录，但很多 Agent 窗口只吃文件，所以再打一份同名 ZIP。
  // 只读磁盘上已有的字节，绝不重新取证（DM-007）；重打覆盖同一份，不堆历史包。
  function bundle(id) {
    const dir = dirOf(id);
    const ann = read(id);
    const bundleFile = ann.id + '.zip';
    const packed = packDir(dir, { prefix: ann.id, skip: [bundleFile] });
    const info = writeZip(packed.entries, path.join(dir, bundleFile));
    return Object.assign({ id: ann.id, dir, asset: bundleFile, inner: packed.names }, info);
  }

  // 投递回执：记的是「投给谁、成没成功」，与元素活没活无关；status 只准往 sent/archived 走（ADR-0004 结论 4）
  function recordDelivery(id, info) {
    const i = info || {};
    const channel = oneOfChannel(i.channel);
    const result = oneOf(i.result, RESULTS);
    if (!channel) throw new Error('E_CHANNEL');
    if (!result) throw new Error('E_RESULT');
    const files = [];
    if (i.writeAssets && typeof i.writeAssets === 'object') {
      Object.keys(i.writeAssets).forEach((name) => {
        files.push(path.basename(writeAsset(id, name, i.writeAssets[name])));
      });
    }
    const at = new Date(now()).toISOString();
    const elapsedMs = Math.max(0, Math.round(Number(i.elapsedMs) || 0));
    const dir = dirOf(id);
    if (typeof i.body === 'string') files.push(path.basename(writeAsset(id, 'annotation.md', i.body)));
    return patch(id, (cur) => {
      const d = cur.delivery || {};
      const last = {
        at,
        channel,
        result,
        target: clean(i.target, 200),
        note: clean(i.note, 300),
        elapsedMs,
      };
      const listed = Array.from(new Set(files.concat(Array.isArray(i.files) ? i.files.map((f) => path.basename(String(f))) : []))).slice(0, 12);
      if (listed.length) last.files = listed;
      Object.keys(last).forEach((k) => {
        if (last[k] === '') delete last[k];
      });
      const history = Array.isArray(d.history) ? d.history : [];
      history.unshift(Object.assign({}, last, { dir: String(dir) }));
      if (history.length > 50) history.length = 50;
      cur.delivery = { last, history };
      if (result !== 'failed' && cur.status === 'draft') cur.status = 'sent';
      return cur;
    });
  }

  // 清单按"最近动过"排，不按 id 字典序：id 里的十六进制是随机的，同一天内字典序＝乱序，
  // 圈完想立刻找到那条就会翻半天（mtime＝目录里最后一次写入，重发也会顶到最前，符合"最近动过的在最上面"）。
  function listIds() {
    let names;
    try {
      names = fs.readdirSync(root);
    } catch (_e) {
      return [];
    }
    return names
      .filter((n) => /^dm-[0-9]{8}-[0-9a-f]{6}$/.test(n))
      .map((n) => {
        let mt = 0;
        try {
          mt = fs.statSync(path.join(root, n)).mtimeMs;
        } catch (_e) {
          mt = 0;
        }
        return { n, mt };
      })
      .sort((a, b) => b.mt - a.mt || (a.n < b.n ? 1 : a.n > b.n ? -1 : 0))
      .map((x) => x.n)
      .slice(0, MAX_LIST);
  }

  function list() {
    const items = [];
    const broken = [];
    listIds().forEach((id) => {
      try {
        items.push(read(id));
      } catch (e) {
        // 坏件不静默吞：报出来让人看见，但不挡住整个匣子
        broken.push({ id, error: String(e && e.message ? e.message : e) });
      }
    });
    return { items, broken };
  }

  function counts() {
    const { items, broken } = list();
    const c = { draft: 0, sent: 0, archived: 0, broken: broken.length };
    items.forEach((x) => {
      c[x.status] = (c[x.status] || 0) + 1;
    });
    c.total = items.length;
    return c;
  }

  function remove(id) {
    const dir = dirOf(id);
    if (!fs.existsSync(dir)) throw new Error('E_ANNOTATION_NOT_FOUND');
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  }

  return { root, dirOf, add, read, readMigrated, upgrade, patch, list, listIds, counts, remove, recordDelivery, writeAsset, hasAsset, bundle };
}

function oneOf(v, list) {
  const s = String(v || '').toLowerCase();
  return list.indexOf(s) >= 0 ? s : '';
}
function oneOfChannel(v) {
  return oneOf(v, CHANNELS);
}

module.exports = { createStore, defaultRoot, safeId, assetName, CHANNELS, RESULTS };
