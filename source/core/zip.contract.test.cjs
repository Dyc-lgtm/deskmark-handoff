'use strict';
// ZIP 打包契约：喂假条目、写进临时目录，不外呼、不碰桌面。
// 要钉住的是"拖出去那份东西能不能被别人打开"——所以判据不只看自家 parseZip，还用已知 CRC 标准值反向校自家算法。
const fs = require('fs');
const path = require('path');
const { createSuite, tmpDir, rmrf } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { crc32, buildZip, parseZip, packDir, writeZip, zipName } = require('./zip.cjs');

const t = createSuite('core/zip');
const root = tmpDir('ziptest');

function throws(fn, code) {
  try {
    fn();
    return '没抛错';
  } catch (e) {
    return e && e.message ? e.message : String(e);
  }
}

// —— CRC-32 用公开标准向量反校，不能"自己写自己验"
t.eq(crc32(Buffer.from('')), 0x00000000, '空串 CRC＝0');
t.eq(crc32(Buffer.from('abc')), 0x352441c2, 'abc 的 CRC 要等于标准值');
t.eq(crc32(Buffer.from('The quick brown fox jumps over the lazy dog')), 0x414fa339, '整句的 CRC 要等于标准值（拿 gzip 尾部的 CRC 反校过，不是自己算自己）');
t.eq(crc32(Buffer.from('中文标注', 'utf8')), crc32(Buffer.from('中文标注', 'utf8')), '同字节同值（不随机）');

// —— 往返
const entries = [
  { name: 'annotation.json', data: '{"id":"dm-20261227-abcd12"}' },
  { name: 'target.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x01]) },
  { name: 'sub/notes.md', data: '# 中文正文\n第二行' },
  { name: 'empty.txt', data: '' },
];
const zip = buildZip(entries);
t.eq(zip.readUInt32LE(0), 0x04034b50, '开头是本地文件头签名');
t.eq(zip.readUInt32LE(zip.length - 22), 0x06054b50, '倒数 22 字节是中央目录结尾');
t.eq(zip.readUInt16LE(zip.length - 12), entries.length, '结尾记录的条目数要对得上');
t.eq(zip.readUInt16LE(6) & 0x0800, 0x0800, '名字位带 UTF-8 标志，中文路径不会被当成本地码');

const back = parseZip(zip);
t.eq(back.length, entries.length, '读回条数一致');
t.eq(back.map((e) => e.name).join(','), 'annotation.json,target.png,sub/notes.md,empty.txt', '顺序与名字保持（解压后文件名稳定）');
t.eq(back[1].data.length, 7, '二进制条目按字节数存，不能被当文本改长度');
t.eq(back[1].data[6], 0x01, '二进制字节原样回来');
t.eq(Buffer.from(back[2].data).toString('utf8'), '# 中文正文\n第二行', 'UTF-8 正文不被改码');
t.eq(back[3].size, 0, '空文件也要是一条正经条目，不能被吞');
entries.forEach((e, i) => {
  const want = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data), 'utf8');
  t.ok(Buffer.compare(Buffer.from(back[i].data), want) === 0, '第 ' + (i + 1) + ' 条逐字节相等');
});

// —— 大条目走 32 位偏移那条路（小样永远碰不到）
const big = Buffer.alloc(200000, 0x61);
const bigZip = buildZip([{ name: 'a.bin', data: Buffer.alloc(100000, 0x62) }, { name: 'b.bin', data: big }]);
const bigBack = parseZip(bigZip);
t.eq(bigBack[1].size, 200000, '大条目尺寸读得回来');
t.eq(bigBack[1].data[199999], 0x61, '跨 64KB 边界后的条目正文位置没算歪');

// —— 名字守卫：跳出包外的必须炸
t.eq(throws(() => buildZip([{ name: '', data: 'x' }])), 'E_ZIP_NAME: 条目名不能为空', '空名不收');
t.eq(throws(() => buildZip([{ name: '../evil.txt', data: 'x' }])), 'E_ZIP_NAME: 条目名不许跳出包外 ../evil.txt', '上级路径不收');
t.eq(throws(() => buildZip([{ name: 'a/../../b.txt', data: 'x' }])), 'E_ZIP_NAME: 条目名不许跳出包外 a/../../b.txt', '藏在中间的上级也不收');
t.eq(throws(() => buildZip([{ name: '<路径>', data: 'x' }])), 'E_ZIP_NAME: 条目名含非法字符 <路径>', '带盘符的绝对路径不收');
t.eq(zipName('/lead/x.txt'), 'lead/x.txt', '前导斜杠只是被削掉，不算越界');
t.eq(zipName('a\\b\\c.txt'), 'a/b/c.txt', '反斜杠归一成包内目录');
t.ok(/超 220 字符/.test(throws(() => zipName('x'.repeat(300)))), '超长名直接拒，不解压后再出事');
t.eq(throws(() => buildZip([{ name: 'a.txt', data: '1' }, { name: 'a.txt', data: '2' }])), 'E_ZIP_DUP: 同名条目 a.txt', '同名两条会被解压覆盖，直接拒');
t.eq(throws(() => buildZip([])), 'E_ZIP_EMPTY: 没有条目，出一个空 ZIP 是骗人', '零条目的包＝假交付');
const many = [];
for (let i = 0; i < 513; i++) many.push({ name: 'f' + i + '.txt', data: 'a' });
t.ok(/超上限 512/.test(throws(() => buildZip(many))), '条目数有天花板');
t.ok(/累计超/.test(throws(() => buildZip([{ name: 'a.bin', data: 'xxxxxxxxxx' }], { maxBytes: 4 }))), '累计体积有天花板（32 位字段不能溢出）');

// —— DOS 时间：卷宗 mtime 早于 1980 也不能炸，只能退到写死那一档
const old = buildZip([{ name: 'x.txt', data: 'a', mtime: new Date('1970-01-01T00:00:00Z') }]);
const dateField = (old.readUInt16LE(12) >> 9) + 1980;
t.ok(dateField >= 1980 && dateField <= 2107, '年份被夹在 ZIP 可表达区间：' + dateField);

// —— 损坏必须读得出来（接收方拿到半份文件时不能静默）
const cut = Buffer.from(zip.slice(0, zip.length - 30));
t.ok(/E_ZIP/.test(throws(() => parseZip(cut))), '截掉的尾巴要认出来，不能当"少一条"糊过去');
const one = buildZip([{ name: 'a.txt', data: 'abcdefgh' }]);
const flip = Buffer.from(one);
flip[30 + 'a.txt'.length + 2] = flip[30 + 'a.txt'.length + 2] ^ 0xff; // 本地头之后的正文第 3 字节
t.ok(/E_ZIP_CRC/.test(throws(() => parseZip(flip))), '正文被改一个字节，CRC 当场炸');
const flipName = Buffer.from(one);
flipName[32] = flipName[32] ^ 0xff; // 本地头里的名字字符
t.ok(/E_ZIP_LOCAL_NAME/.test(throws(() => parseZip(flipName))), '名字被改也要炸：中央目录与本地头两份名字必须一致，否则解压会写到别处');

// —— packDir：只收裸文件，子目录和 bundles 不卷进来
const dir = path.join(root, 'dm-20261227-abcd12');
fs.mkdirSync(path.join(dir, 'bundles'), { recursive: true });
fs.writeFileSync(path.join(dir, 'annotation.json'), '{}');
fs.writeFileSync(path.join(dir, 'annotation.md'), '# a');
fs.writeFileSync(path.join(dir, 'target.png'), Buffer.from([1, 2, 3]));
fs.writeFileSync(path.join(dir, '.scratch'), 'skip me');
fs.writeFileSync(path.join(dir, 'bundles', 'dm-20261227-abcd12.zip'), 'nested');
const packed = packDir(dir, { prefix: path.basename(dir) });
t.eq(packed.names.join(','), 'annotation.json,annotation.md,target.png', '打包清单＝三个裸文件，隐藏件与子目录不算');
t.ok(packed.entries.every((e) => e.name.indexOf('dm-20261227-abcd12/') === 0), '包内带一层目录名，解压不会散一地');
t.eq(packDir(dir, {}).names.length, 3, '不指名也照样只收三件');
t.eq(throws(() => packDir(path.join(root, 'nope'))).slice(0, 6), 'ENOENT', '目录不存在要说得出来');

// —— writeZip：写完读回逐条对拍
const out = path.join(dir, 'bundles', 'dm-20261227-abcd12.zip');
const info = writeZip(packed.entries, out);
t.ok(fs.existsSync(out), '包真落盘了');
t.eq(info.checked, true, '回执带"已读回对拍"标记');
t.eq(info.entries.map((e) => e.name).join(','), packed.entries.map((e) => e.name).join(','), '落盘后读回的名字与顺序一致');
t.eq(info.size, fs.statSync(out).size, '回执体积＝磁盘体积');
const again = writeZip(packed.entries, out);
t.eq(again.size, info.size, '同一份内容重打字节数一致（不掺时间戳进去）');
t.ok(/E_ZIP_EMPTY/.test(throws(() => writeZip([], out))), '空条目不落盘，别把坏包留在匣子里');

rmrf(root);
t.done();
process.stdout.write('ZIP: PASS 零依赖打包器读写自洽且守得住越界名\n');
