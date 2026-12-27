'use strict';
// 零依赖 ZIP（STORE 法，只打包不压缩）：卷宗要能被"整份拖进 Agent 窗口"，靠的是**一个文件**。
// 为什么不引 archiver/jszip（DM-001 依赖面）：PNG 本身已压过，STORE 后体积几乎不变，
// 而多一个依赖就多一条分发与审计链；写一个只出的 ZIP 是 200 行的事，读回校验也在本文件里自给自足。
// 铁律同 ADR-0004：打包只读卷宗目录里的字节，绝不碰桌面，也不改卷宗内容。
const fs = require('fs');
const path = require('path');

const MAX_ENTRIES = 512;
const MAX_NAME = 220;
const MAX_BYTES = 256 * 1024 * 1024;
const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const FLAG_UTF8 = 0x0800;

let CRC_TABLE = null;
function crcTable() {
  if (CRC_TABLE) return CRC_TABLE;
  CRC_TABLE = new Int32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[i] = c;
  }
  return CRC_TABLE;
}

function crc32(buf) {
  const t = crcTable();
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

// 1980-01-01 起算的 DOS 时间戳；超范围（早于 1980／晚于 2107）一律退回写死的一档，不猜
function dosDateTime(d) {
  const dt = d instanceof Date && !Number.isNaN(d.getTime()) ? d : new Date(315532800000);
  const y = Math.min(2107, Math.max(1980, dt.getFullYear()));
  const date = ((y - 1980) << 9) | ((dt.getMonth() + 1) << 5) | dt.getDate();
  const time = (dt.getHours() << 11) | (dt.getMinutes() << 5) | Math.floor(dt.getSeconds() / 2);
  return { time, date };
}

function zipName(name) {
  const s = String(name || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!s) throw new Error('E_ZIP_NAME: 条目名不能为空');
  if (s.length > MAX_NAME) throw new Error('E_ZIP_NAME: 条目名超 ' + MAX_NAME + ' 字符');
  if (/[:*?<>|]/.test(s)) throw new Error('E_ZIP_NAME: 条目名含非法字符 ' + s);
  const parts = s.split('/').filter((p) => p !== '' && p !== '.');
  if (parts.some((p) => p === '..')) throw new Error('E_ZIP_NAME: 条目名不许跳出包外 ' + s);
  return parts.join('/');
}

// entries: [{ name, data(Buffer|string), mtime? }] → ZIP 字节
function buildZip(entries, opts) {
  const o = opts || {};
  const list = Array.isArray(entries) ? entries : [];
  if (!list.length) throw new Error('E_ZIP_EMPTY: 没有条目，出一个空 ZIP 是骗人');
  if (list.length > MAX_ENTRIES) throw new Error('E_ZIP_TOO_MANY: ' + list.length + ' 条超上限 ' + MAX_ENTRIES);
  const seen = {};
  const locals = [];
  const centrals = [];
  let offset = 0;
  let total = 0;
  const cap = Number.isFinite(Number(o.maxBytes)) && Number(o.maxBytes) > 0 ? Number(o.maxBytes) : MAX_BYTES;
  list.forEach((item) => {
    const name = zipName(item.name);
    if (seen[name]) throw new Error('E_ZIP_DUP: 同名条目 ' + name);
    seen[name] = 1;
    const data = Buffer.isBuffer(item.data) ? item.data : Buffer.from(String(item.data == null ? '' : item.data), 'utf8');
    if (total + data.length > cap) throw new Error('E_ZIP_TOO_BIG: 累计超 ' + cap + ' 字节');
    total += data.length;
    const stamp = dosDateTime(item.mtime || o.mtime);
    const crc = crc32(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(FLAG_UTF8, 6);
    local.writeUInt16LE(0, 8); // method = STORE
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    locals.push(local, data);
    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(FLAG_UTF8, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(stamp.time, 12);
    central.writeUInt16LE(stamp.date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);
    offset += local.length + data.length;
  });
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(list.length, 8);
  eocd.writeUInt16LE(list.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([Buffer.concat(locals), cd, eocd]);
}

// 读回中央目录（自证用，也给"接收方能不能打开"提供机器判据）
function parseZip(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  let at = -1;
  for (let i = b.length - 22; i >= 0 && i > b.length - 66000; i--) {
    if (b.readUInt32LE(i) === SIG_EOCD) { at = i; break; }
  }
  if (at < 0) throw new Error('E_ZIP_NO_EOCD: 结尾没有中央目录，这文件不是一份 ZIP');
  const count = b.readUInt16LE(at + 10);
  const cdAt = b.readUInt32LE(at + 16);
  const out = [];
  let p = cdAt;
  for (let i = 0; i < count; i++) {
    if (b.readUInt32LE(p) !== SIG_CENTRAL) throw new Error('E_ZIP_CENTRAL: 第 ' + (i + 1) + ' 条中央目录头不对');
    const nameLen = b.readUInt16LE(p + 28);
    const extraLen = b.readUInt16LE(p + 30);
    const commentLen = b.readUInt16LE(p + 32);
    const localAt = b.readUInt32LE(p + 42);
    const size = b.readUInt32LE(p + 24);
    const crc = b.readUInt32LE(p + 16);
    const name = b.slice(p + 46, p + 46 + nameLen).toString('utf8');
    if (b.readUInt32LE(localAt) !== SIG_LOCAL) throw new Error('E_ZIP_LOCAL: ' + name + ' 指向的本地头不对');
    const lhNameLen = b.readUInt16LE(localAt + 26);
    const lhExtra = b.readUInt16LE(localAt + 28);
    // 中央目录与本地头各存一份名字，只校一边等于没校：名字被改一处，解压方会写到别的位置去
    if (b.slice(localAt + 30, localAt + 30 + lhNameLen).toString('utf8') !== name) {
      throw new Error('E_ZIP_LOCAL_NAME: ' + name + ' 的本地头名字与中央目录不一致');
    }
    const dataAt = localAt + 30 + lhNameLen + lhExtra;
    const data = b.slice(dataAt, dataAt + size);
    if (data.length !== size) throw new Error('E_ZIP_TRUNCATED: ' + name + ' 正文被截断');
    if (crc32(data) !== crc) throw new Error('E_ZIP_CRC: ' + name + ' 内容变了（CRC 对不上）');
    out.push({ name, size, crc, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// 把一个目录打成待打包的条目列表：只收裸文件（子目录/符号链接天然被 isFile 挡掉），隐藏件不收
function packDir(dir, opts) {
  const o = opts || {};
  const skip = {};
  (Array.isArray(o.skip) ? o.skip : []).forEach((n) => {
    skip[String(n)] = 1;
  });
  const entries = [];
  const names = [];
  fs.readdirSync(dir).sort().forEach((n) => {
    if (skip[n] || n.charAt(0) === '.') return;
    const full = path.join(dir, n);
    let st;
    try {
      st = fs.statSync(full);
    } catch (_e) {
      return;
    }
    if (!st.isFile()) return;
    // 包内带一层目录名：解压出来是一叠文件而不是散在解压目录根上的裸文件
    entries.push({ name: cleanPrefix(o.prefix) + n, data: fs.readFileSync(full), mtime: st.mtime });
    names.push(n);
  });
  if (!entries.length) throw new Error('E_ZIP_EMPTY: ' + dir + ' 里没有可打包的文件');
  return { entries, names };
}

function cleanPrefix(p) {
  if (p == null) return '';
  const s = String(p).trim().replace(/[\\/:*?"<>|]/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return s ? s + '/' : '';
}

// 把喂进去的条目算成"应该读回什么"（名字/字节数/CRC），给下面的对拍用
function entriesDigest(entries) {
  return (Array.isArray(entries) ? entries : []).map((e) => {
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data == null ? '' : e.data), 'utf8');
    return { name: zipName(e.name), size: data.length, crc: crc32(data) };
  });
}

// 落盘并当场读回逐条对拍——写完不自查等于没写：文件名写歪、字节被截、CRC 变了，都在这一步炸
function writeZip(entries, outPath, opts) {
  const o = opts || {};
  const bytes = buildZip(entries, o);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, bytes);
  const want = entriesDigest(entries);
  const got = parseZip(fs.readFileSync(outPath)).map((e) => ({ name: e.name, size: e.size, crc: e.crc }));
  if (got.length !== want.length) throw new Error('E_ZIP_READBACK: 写进去 ' + want.length + ' 条，读回 ' + got.length + ' 条');
  want.forEach((w, i) => {
    const g = got[i] || {};
    if (g.name !== w.name || g.size !== w.size || g.crc !== w.crc) {
      throw new Error('E_ZIP_READBACK: 第 ' + (i + 1) + ' 条读回不一致（要 ' + w.name + '/' + w.size + '，得 ' + g.name + '/' + g.size + '）');
    }
  });
  return { path: outPath, size: bytes.length, entries: got, checked: true };
}

module.exports = { crc32, buildZip, parseZip, packDir, writeZip, zipName, MAX_BYTES, MAX_ENTRIES };
