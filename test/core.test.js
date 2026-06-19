'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { inferType, inferFormat, infer, merge, mergeAll, generate } = require('../src/core.js');

test('inferType classifies by value (5.0 is integer)', () => {
  assert.equal(inferType(null), 'null');
  assert.equal(inferType(true), 'boolean');
  assert.equal(inferType(5), 'integer');
  assert.equal(inferType(5.0), 'integer'); // value-based, so Node & Python agree
  assert.equal(inferType(5.5), 'number');
  assert.equal(inferType('x'), 'string');
  assert.equal(inferType([]), 'array');
  assert.equal(inferType({}), 'object');
});

test('inferFormat detects common string formats', () => {
  assert.equal(inferFormat('2026-06-19T08:00:00Z'), 'date-time');
  assert.equal(inferFormat('2026-06-19'), 'date');
  assert.equal(inferFormat('a@b.co'), 'email');
  assert.equal(inferFormat('550e8400-e29b-41d4-a716-446655440000'), 'uuid');
  assert.equal(inferFormat('10.0.0.1'), 'ipv4');
  assert.equal(inferFormat('https://x.io/y'), 'uri');
  assert.equal(inferFormat('just a string'), null);
});

test('inferFormat: URI with userinfo is uri (not email); date-time is anchored', () => {
  assert.equal(inferFormat('https://user@github.com/repo'), 'uri');   // uri tried before email
  assert.equal(inferFormat('https://user:pw@host.com/p'), 'uri');
  assert.equal(inferFormat('a@b.co'), 'email');                       // plain email unaffected
  assert.equal(inferFormat('2026-06-19T08:00:00.5+02:00'), 'date-time'); // fractional + offset
  assert.equal(inferFormat('2026-06-19T08:00:00 then junk'), null);   // anchored: trailing junk rejected
});

test('infer: object marks every key required, sorts keys, recurses', () => {
  assert.deepEqual(infer({ b: 1, a: 'x' }), {
    type: 'object',
    properties: { a: { type: 'string' }, b: { type: 'integer' } },
    required: ['a', 'b'],
  });
});

test('infer: array items are the merge of element schemas; empty array has no items', () => {
  assert.deepEqual(infer([1, 2, 3]), { type: 'array', items: { type: 'integer' } });
  assert.deepEqual(infer([1, 'x']), { type: 'array', items: { type: ['integer', 'string'] } });
  assert.deepEqual(infer([]), { type: 'array' });
});

test('infer: string format attached', () => {
  assert.deepEqual(infer('2026-06-19'), { type: 'string', format: 'date' });
});

test('merge: integer + number collapses to number', () => {
  assert.deepEqual(merge({ type: 'integer' }, { type: 'number' }), { type: 'number' });
});

test('merge: mixed scalar/structural types become a sorted type array', () => {
  assert.deepEqual(merge({ type: 'string' }, { type: 'object', properties: {} }), { type: ['object', 'string'] });
});

test('merge: objects union properties and intersect required', () => {
  const a = infer({ id: 1, name: 'x' });       // required [id, name]
  const b = infer({ id: 2, email: 'a@b.co' });  // required [email, id]
  const m = merge(a, b);
  assert.deepEqual(Object.keys(m.properties).sort(), ['email', 'id', 'name']);
  assert.deepEqual(m.required, ['id']); // only id is in both samples
});

test('merge: string format kept only when both agree', () => {
  assert.deepEqual(merge({ type: 'string', format: 'date' }, { type: 'string', format: 'date' }), { type: 'string', format: 'date' });
  assert.deepEqual(merge({ type: 'string', format: 'date' }, { type: 'string', format: 'email' }), { type: 'string' });
  assert.deepEqual(merge({ type: 'string', format: 'date' }, { type: 'string' }), { type: 'string' });
});

test('mergeAll: a key must be in ALL samples to stay required', () => {
  const m = mergeAll([infer({ a: 1, b: 2 }), infer({ a: 1, b: 2 }), infer({ a: 1 })]);
  assert.deepEqual(m.required, ['a']);
  assert.deepEqual(Object.keys(m.properties).sort(), ['a', 'b']);
});

test('generate: wraps with $schema, optional title/$id, key order', () => {
  const s = generate([{ n: 1 }], { title: 'Thing', id: 'https://x/s.json' });
  assert.deepEqual(Object.keys(s), ['$schema', '$id', 'title', 'type', 'properties', 'required']);
  assert.equal(s.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(s.title, 'Thing');
  assert.equal(s.$id, 'https://x/s.json');
  assert.deepEqual(s.properties, { n: { type: 'integer' } });
});
