'use strict';
// 校验器本身要有契约：它放行什么、拦住什么，决定整个 schema 是不是真话。
const path = require('path');
const { createSuite } = require(path.join(__dirname, '..', 'tools', 'gate', 'harness.cjs'));
const { validate } = require('./validate.cjs');

const t = createSuite('core/validate');
const schema = {
  type: 'object',
  required: ['a'],
  additionalProperties: false,
  properties: {
    a: { type: 'string', pattern: '^x[0-9]{2}$' },
    b: { enum: ['one', 'two'] },
    c: { const: 7 },
    n: { type: 'number', minimum: 1, maximum: 3 },
    i: { type: 'integer', minimum: 0 },
    arr: { type: 'array', maxItems: 2, items: { type: 'string' } },
    ref: { $ref: '#/$defs/sub' },
  },
  $defs: { sub: { type: 'object', required: ['k'], properties: { k: { type: 'string' } }, additionalProperties: false } },
};

t.ok(validate(schema, { a: 'x12' }).ok, '最小合法对象应通过');
t.eq(validate(schema, {}).errors.length, 1, '缺必填应只报一条');
t.ok(validate(schema, { a: 'x12', zz: 1 }).errors.some((e) => e.indexOf('未声明的字段') >= 0), 'additionalProperties:false 应拦住多写字段');
t.ok(validate(schema, { a: 'y12' }).errors.some((e) => e.indexOf('不匹配') >= 0), 'pattern 不中应报');
t.ok(validate(schema, { a: 'x12', b: 'three' }).errors.some((e) => e.indexOf('取值须在') >= 0), 'enum 越界应报');
t.ok(validate(schema, { a: 'x12', c: 8 }).errors.some((e) => e.indexOf('必须等于') >= 0), 'const 不符应报');
t.ok(validate(schema, { a: 'x12', n: 4 }).errors.some((e) => e.indexOf('大于') >= 0), 'maximum 应报');
t.ok(validate(schema, { a: 'x12', i: 1.5 }).errors.some((e) => e.indexOf('期望 integer') >= 0), 'integer 不收小数');
t.ok(validate(schema, { a: 'x12', arr: ['p', 'q', 'r'] }).errors.some((e) => e.indexOf('条目多于') >= 0), 'maxItems 应报');
t.ok(validate(schema, { a: 'x12', ref: { k: 'v' } }).ok, '$ref 指向 $defs 应可解析');
t.ok(validate(schema, { a: 'x12', ref: { k: 'v', j: 1 } }).errors.some((e) => e.indexOf('ref.j') >= 0), '$ref 内部路径应带上下文');
t.ok(validate(schema, { a: 'x12', ref: 'str' }).errors.some((e) => e.indexOf('期望 object') >= 0), '$ref 类型不符应报');

t.throws(() => validate({ type: 'object', minProperties: 1 }, {}), 'E_SCHEMA_KEYWORD_UNSUPPORTED', '未实现的关键词必须炸，不能静默放行');
t.throws(() => validate({ $ref: '#/$defs/missing' }, {}), 'E_SCHEMA_REF_BROKEN', '断掉的 $ref 必须炸');
t.throws(() => validate({ $ref: 'http://x/y' }, {}), 'E_SCHEMA_REF_UNSUPPORTED', '外部 $ref 本项目不支持，必须炸');

t.done();
