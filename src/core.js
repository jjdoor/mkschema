'use strict';

/**
 * mkschema core — pure JSON Schema inference from samples. No fs, no network.
 *
 * `infer` turns one JSON value into a schema node; `merge` combines two nodes;
 * `generate` reduces many samples into one JSON Schema (draft 2020-12). Feeding
 * multiple samples is the point: a key present in *every* sample is `required`,
 * a key in only some is optional, and differing types are unioned — so the
 * schema fits real data instead of over-fitting one example.
 */

const DRAFT = 'https://json-schema.org/draft/2020-12/schema';

/** Compare strings by Unicode code point (matches Python's native str sort). */
function cmpCodePoint(a, b) {
  if (a === b) return 0;
  const aa = Array.from(a), bb = Array.from(b);
  const n = Math.min(aa.length, bb.length);
  for (let i = 0; i < n; i++) {
    const ca = aa[i].codePointAt(0), cb = bb[i].codePointAt(0);
    if (ca !== cb) return ca < cb ? -1 : 1;
  }
  return aa.length === bb.length ? 0 : aa.length < bb.length ? -1 : 1;
}

/** JSON type of a value. Numbers are classified by VALUE — 5.0 is an integer —
 *  so the Node and Python builds agree (JSON.parse can't tell 5 from 5.0). */
function inferType(v) {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  if (typeof v === 'string') return 'string';
  if (Array.isArray(v)) return 'array';
  return 'object';
}

// String formats, tried in order; ASCII digit classes so both builds agree.
const FORMATS = [
  ['date-time', /^[0-9]{4}-[0-9]{2}-[0-9]{2}[Tt][0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?(?:[Zz]|[+-][0-9]{2}:?[0-9]{2})?$/],
  ['date', /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/],
  ['uuid', /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/],
  ['uri', /^[a-zA-Z][a-zA-Z0-9+.\-]*:\/\/\S+$/], // before email: a URI with userinfo (user@host) isn't an email
  ['email', /^[^@\s]+@[^@\s]+\.[^@\s]+$/],
  ['ipv4', /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/],
];
function inferFormat(s) {
  for (const [name, re] of FORMATS) if (re.test(s)) return name;
  return null;
}

/**
 * Infer a schema node from a single JSON value.
 * @returns {{type:string, format?:string, properties?:object, required?:string[], items?:object}}
 */
function infer(v) {
  const t = inferType(v);
  if (t === 'object') {
    const keys = Object.keys(v).sort(cmpCodePoint);
    const properties = {};
    for (const k of keys) properties[k] = infer(v[k]);
    const node = { type: 'object', properties };
    if (keys.length) node.required = keys.slice();
    return node;
  }
  if (t === 'array') {
    if (v.length === 0) return { type: 'array' };
    return { type: 'array', items: mergeAll(v.map(infer)) };
  }
  if (t === 'string') {
    const fmt = inferFormat(v);
    return fmt ? { type: 'string', format: fmt } : { type: 'string' };
  }
  return { type: t };
}

function asTypeSet(node) {
  return Array.isArray(node.type) ? node.type : [node.type];
}

/**
 * Merge two schema nodes. Objects union their properties and intersect their
 * `required`; arrays merge their items; `integer`+`number` collapse to `number`;
 * genuinely different types become a sorted `type` array (structure dropped).
 */
function merge(a, b) {
  const set = new Set([...asTypeSet(a), ...asTypeSet(b)]);
  if (set.has('integer') && set.has('number')) set.delete('integer');
  const types = [...set].sort(cmpCodePoint);

  if (types.length === 1) {
    const t = types[0];
    if (t === 'object') {
      const aProps = a.properties || {}, bProps = b.properties || {};
      const keys = [...new Set([...Object.keys(aProps), ...Object.keys(bProps)])].sort(cmpCodePoint);
      const properties = {};
      for (const k of keys) {
        properties[k] = (k in aProps && k in bProps) ? merge(aProps[k], bProps[k]) : (aProps[k] || bProps[k]);
      }
      const aReq = a.required || [], bReq = b.required || [];
      const required = aReq.filter((k) => bReq.includes(k)).sort(cmpCodePoint);
      const node = { type: 'object', properties };
      if (required.length) node.required = required;
      return node;
    }
    if (t === 'array') {
      const node = { type: 'array' };
      if (a.items && b.items) node.items = merge(a.items, b.items);
      else if (a.items || b.items) node.items = a.items || b.items;
      return node;
    }
    if (t === 'string') {
      const node = { type: 'string' };
      if (a.format && a.format === b.format) node.format = a.format;
      return node;
    }
    return { type: t };
  }
  return { type: types };
}

function mergeAll(nodes) {
  return nodes.reduce((acc, n) => (acc === null ? n : merge(acc, n)), null);
}

/**
 * Generate a JSON Schema (draft 2020-12) from one or more sample values.
 * @param {Array} samples  non-empty array of parsed JSON values
 * @param {{title?:string, id?:string}} [opts]
 */
function generate(samples, opts = {}) {
  const node = mergeAll(samples.map(infer));
  const schema = { $schema: DRAFT };
  if (opts.id) schema.$id = opts.id;
  if (opts.title) schema.title = opts.title;
  Object.assign(schema, node);
  return schema;
}

module.exports = { inferType, inferFormat, infer, merge, mergeAll, generate, cmpCodePoint, DRAFT };
