'use strict';
// JSON Schema 子集校验器。只实现本项目 schema 用到的关键词，缺关键词时报错而不是静默放行。
// 为什么不用 npm 上的 ajv：这个仓库 M0 零依赖，且校验面越窄越好审计（DM-004 要求 schema 真被消费）。
const SUPPORTED = new Set([
  '$schema', '$id', '$ref', '$defs', 'title', 'description',
  'type', 'properties', 'required', 'additionalProperties', 'items',
  'enum', 'const', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'maxItems', 'minItems',
]);

function fail(errors, path, msg) {
  errors.push(path + ': ' + msg);
}

function typeOk(t, v) {
  switch (t) {
    case 'object': return v !== null && typeof v === 'object' && !Array.isArray(v);
    case 'array': return Array.isArray(v);
    case 'string': return typeof v === 'string';
    case 'integer': return Number.isInteger(v);
    case 'number': return typeof v === 'number' && Number.isFinite(v);
    case 'boolean': return typeof v === 'boolean';
    case 'null': return v === null;
    default: return false;
  }
}

function resolveRef(ref, root) {
  if (typeof ref !== 'string' || ref.charAt(0) !== '#') throw new Error('E_SCHEMA_REF_UNSUPPORTED:' + ref);
  let node = root;
  ref
    .replace(/^#\/?/, '')
    .split('/')
    .filter(Boolean)
    .forEach((seg) => {
      const key = decodeURIComponent(seg).replace(/~1/g, '/').replace(/~0/g, '~');
      if (!node || typeof node !== 'object' || !(key in node)) throw new Error('E_SCHEMA_REF_BROKEN:' + ref);
      node = node[key];
    });
  return node;
}

function walk(schema, value, path, root, errors) {
  if (!schema || typeof schema !== 'object') throw new Error('E_SCHEMA_NODE@' + path);
  Object.keys(schema).forEach((k) => {
    if (!SUPPORTED.has(k)) throw new Error('E_SCHEMA_KEYWORD_UNSUPPORTED:' + k + '@' + path);
  });

  if (schema.$ref) return walk(resolveRef(schema.$ref, root), value, path, root, errors);

  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length && !types.some((t) => typeOk(t, value))) {
    return fail(errors, path, '期望 ' + types.join('|') + '，实为 ' + (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value));
  }
  if ('const' in schema && value !== schema.const) return fail(errors, path, '必须等于 ' + JSON.stringify(schema.const));
  if (Array.isArray(schema.enum) && !schema.enum.some((x) => x === value)) {
    return fail(errors, path, '取值须在 [' + schema.enum.join('|') + ']，实为 ' + JSON.stringify(value));
  }
  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) fail(errors, path, '不匹配 ' + schema.pattern);
    if (schema.minLength != null && value.length < schema.minLength) fail(errors, path, '短于 ' + schema.minLength);
    if (schema.maxLength != null && value.length > schema.maxLength) fail(errors, path, '长于 ' + schema.maxLength);
  }
  if (typeof value === 'number') {
    if (schema.minimum != null && value < schema.minimum) fail(errors, path, '小于 ' + schema.minimum);
    if (schema.maximum != null && value > schema.maximum) fail(errors, path, '大于 ' + schema.maximum);
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) fail(errors, path, '条目少于 ' + schema.minItems);
    if (schema.maxItems != null && value.length > schema.maxItems) fail(errors, path, '条目多于 ' + schema.maxItems);
    if (schema.items) value.forEach((v, i) => walk(schema.items, v, path + '[' + i + ']', root, errors));
    return;
  }
  if (value && typeof value === 'object') {
    const props = schema.properties || {};
    (schema.required || []).forEach((k) => {
      if (!(k in value)) fail(errors, path + '.' + k, '缺必填');
    });
    Object.keys(value).forEach((k) => {
      const p = path ? path + '.' + k : k;
      if (props[k]) return walk(props[k], value[k], p, root, errors);
      if (schema.additionalProperties === false) return fail(errors, p, '未声明的字段');
      if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        return walk(schema.additionalProperties, value[k], p, root, errors);
      }
    });
  }
}

function validate(schema, value) {
  const errors = [];
  walk(schema, value, '', schema, errors);
  return { ok: errors.length === 0, errors };
}

module.exports = { validate, typeOk, SUPPORTED };
