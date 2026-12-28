'use strict';
// v1 → v2 读迁移契约：抽屉里的旧批注必须在新契约下照样能读能发，且语义翻译不许把旧事实悄悄抹平。
// 夹具取自本机第一条真 v1 记录（含当年那条误判的 matched），不是照着代码编的理想样本。
const fs = require('fs');
const path = require('path');
const { createSuite } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { migrate, migrateV1, needsMigration, isV1, V1_ID } = require('./migrate.cjs');
const { validateAnnotation } = require('./annotation.cjs');

const t = createSuite('core/migrate');
const V1 = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'annotation-v1.json'), 'utf8'));
const v2 = { schema: 'deskmark.annotation/2', id: 'dm-20261227-000000', note: 'x' };

t.eq(isV1(V1), true, '认得 v1');
t.eq(isV1(v2), false, 'v2 不当 v1');
t.eq(needsMigration(V1), true, 'v1 要迁移');
t.eq(needsMigration(v2), false, 'v2 原样过');
t.eq(V1_ID, 'deskmark.annotation/1', 'v1 版本号写死在代码里，与夹具一致');

// v2 原样返回同一对象引用：迁移不许"顺手规范化"把指纹重算一遍
const pass = migrate(v2);
t.eq(pass.obj === v2, true, 'v2 原样返回');
t.eq(pass.notes.length, 0, 'v2 不产说明');
t.eq(pass.error, undefined, 'v2 不报错');

// 坏数据报出来，不硬读
t.eq(migrate(null).error, 'E_NOT_AN_OBJECT', '非对象要报');
t.eq(migrate('x').error, 'E_NOT_AN_OBJECT', '字符串要报');
t.eq(migrate({ schema: 'deskmark.annotation/3' }).error, 'E_UNKNOWN_SCHEMA_VERSION:deskmark.annotation/3', '没见过的版本要报版本号');
t.eq(migrate({}).error, 'E_UNKNOWN_SCHEMA_VERSION:', '连 schema 都没有也要报，不能当 v1 猜');

const m = migrate(V1);
t.eq(m.error, undefined, '真 v1 记录能迁：' + m.error);
t.eq(m.obj.schema, 'deskmark.annotation/2', '迁完是 v2');
t.eq(m.obj.id, V1.id, 'id 不变，匣子目录名对得上');
t.eq(m.obj.anchors.fingerprint, V1.anchors.fingerprint, '旧指纹留着，不冒充新口径');
t.eq(m.obj.anchors.fingerprintVersion, 1, '标成 v1 指纹：不许单靠它算命中');
t.eq(m.obj.anchors.strength, 'exact', '旧强度档位在 v2 里仍然合法就留着');
t.eq(m.obj.anchors.parts.name, undefined, '可见文字不再当身份字段');
t.eq(m.obj.anchors.parts.textHint, '状态栏', '旧 parts.name 挪进 textHint');
t.eq(m.obj.status, 'archived', 'dead → archived：桌面变化不判死档案');
t.ok(m.notes.some((n) => /dead/.test(n)), '状态翻译要写进说明');
t.eq(m.obj.capture.complete, false, 'v1 没取证，卷宗不算完整');
t.ok(m.obj.capture.degraded.some((d) => d.item === 'evidence'), '缺取证要机器写进 degraded，不靠人记得');

// v1 的 delivery.result 讲的是现场，不是投递——两套语义不能平移
t.eq(m.obj.delivery.last.result, 'rendered', 'v1 回执一律降级成 rendered（只出了正文）');
t.eq(m.obj.delivery.last.matched, undefined, 'matched 不再是投递字段');
t.ok(/现场判死/.test(m.obj.delivery.last.note), '原始档位留在 note 里，读得到当时说了什么');
t.eq(m.obj.livecheck.state, 'gone', 'v1 的 dead 翻成现场状态 gone');
t.eq(m.obj.livecheck.basis, 'none', '旧口径（像素一致即命中）已废除，不背书');
t.ok(/Model: DeepSeek/.test(m.obj.livecheck.detail), '当年 matched 到什么控件是唯一的误判痕迹，必须留着');
t.eq(m.obj.livecheck.tookMs, 922, '耗时带过来');
t.eq(m.obj.delivery.history.length, 1, '历史条数不变');
t.ok(m.notes.some((n) => /livecheck/.test(n)), '现场结论挪段要写进说明');

// 幂等：迁过的对象再迁一次不该长出第二批说明
const again = migrate(m.obj);
t.eq(again.notes.length, 0, '迁移幂等');
t.eq(JSON.stringify(again.obj), JSON.stringify(m.obj), '第二次迁移字节一致');

// 迁移产物必须过 v2 契约（否则"能读"是假的）
const res = validateAnnotation(m.obj);
t.ok(res.ok, '迁完就是合法 v2：' + res.errors.slice(0, 3).join(' | '));

// 空壳 v1：各段缺失都不能造出幽灵字段
const bare = migrateV1({ schema: V1_ID, id: 'dm-20261227-111111', createdAt: '2026-12-20T00:00:00.000Z', note: '只有句话', intent: 'fix', source: 'text', status: 'draft' });
t.eq(bare.obj.delivery, undefined, '没投递过就不写 delivery 空壳');
t.eq(bare.obj.livecheck, undefined, '没核对过就不写 livecheck 空壳');
t.eq(bare.obj.assets, undefined, '没附属件就不写 assets 空壳');
t.eq(bare.obj.status, 'draft', '合法状态原样留');
t.ok(validateAnnotation(bare.obj).ok, '最小 v1 也迁成合法 v2：' + JSON.stringify(validateAnnotation(bare.obj).errors));

// 非法状态与越界资产名：翻译时一并收口，不把脏值带进 v2
const dirty = migrateV1({
  schema: V1_ID,
  id: 'dm-20261227-222222',
  createdAt: '2026-12-20T00:00:00.000Z',
  note: '脏 v1',
  intent: 'fix',
  source: 'text',
  status: '已发送',
  target: { kind: 'uia' },
  anchors: { strength: 'identity', parts: { name: '' } },
  assets: { readme: '../../etc/passwd', keep: 'annotation.md' },
  delivery: { last: { result: 'weird' } },
});
t.eq(dirty.obj.status, 'draft', '没见过的状态落 draft 并说明');
t.ok(dirty.notes.some((n) => /draft/.test(n)), '兜底方向要写明白');
t.eq(dirty.obj.assets.readme, undefined, '越界资产名丢弃');
t.eq(dirty.obj.assets.keep, 'annotation.md', '合法资产名留着');
t.eq(dirty.obj.anchors.strength, 'strong', 'v1 自造的 identity 翻成 v2 的 strong（同一含义，换个档位名）');
t.eq(dirty.obj.anchors.parts, undefined, '空 parts 不落空壳');
t.ok(/v1 回执「weird」/.test(dirty.obj.delivery.last.note), '看不懂的 v1 档位原样留痕，不冒充已知档');
t.eq(dirty.obj.livecheck, undefined, '认不出的档位不硬翻成现场状态');

// 认不出的强度档位宁可不背书
const junk = migrateV1({ schema: V1_ID, id: 'dm-20261227-444444', createdAt: 'x', note: 'n', intent: 'fix', source: 'text', target: { kind: 'uia' }, anchors: { strength: '确认过了' } });
t.eq(junk.obj.anchors.strength, 'weak', '没见过的强度 → weak');
const weirdFp = migrateV1({ schema: V1_ID, id: 'dm-20261227-666666', createdAt: 'x', note: 'n', intent: 'fix', source: 'text', target: { kind: 'uia' }, anchors: { strength: 'exact', fingerprint: 'identity-v1', parts: { controlType: 'Button' } } });
t.ok(/^sha1:[0-9a-f]{40}$/.test(weirdFp.obj.anchors.fingerprint), '旧指纹不成摘要格式就补算，别把脏值留在契约里');
t.ok(weirdFp.notes.some((n) => /不是摘要格式/.test(n)), '补算要说清来源，不许冒充旧指纹原值');
t.eq(migrateV1({ schema: V1_ID, id: 'dm-20261227-555555', createdAt: 'x', note: 'n', intent: 'fix', source: 'text', target: { kind: 'uia' } }).obj.anchors.strength, 'pixel-only', '连强度都没有 → 只认像素');

// 已经是 v2 但带了 v1 的 livecheck 脏值：入口不重写，交给校验器判
const half = migrate({ schema: 'deskmark.annotation/2', id: 'dm-20261227-333333', livecheck: { state: 'nope' } });
t.eq(half.obj.livecheck.state, 'nope', 'v2 内容由校验器负责，迁移不越权改写');

t.done();
