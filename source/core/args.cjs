'use strict';
// 命令行入参归一：`--kv=value` 与 `--flag` 两种形状，三个入口（pick / send / locate）共用一份。
// 放在 core（DM-013）：入口层之间不许互相 import——send 以前借 picker/pick.cjs 拿这个函数，
// 等于把探针模块拖进了发送链路，那是生死线上不该出现的边。
function parseArgs(argv) {
  const out = { flags: {}, kv: {} };
  (Array.isArray(argv) ? argv : []).forEach((a) => {
    const s = String(a == null ? '' : a);
    if (s.indexOf('--') !== 0) return;
    const body = s.slice(2);
    const eq = body.indexOf('=');
    if (eq < 0) out.flags[body] = true;
    else out.kv[body.slice(0, eq)] = body.slice(eq + 1);
  });
  return out;
}

module.exports = { parseArgs };
