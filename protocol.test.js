import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMessage, newCode, parseCode } from './protocol.js';

const clean = (m) => cleanMessage(JSON.stringify(m));

test('codes survive being typed badly', () => {
  for (let i = 0; i < 200; i++) assert.equal(parseCode(` #${newCode().toLowerCase()} `)?.length, 5);
  assert.equal(parseCode('AEIOU'), null);
  assert.equal(parseCode('BCD'), null);
  assert.equal(parseCode(''), null);
});

test('keeps valid messages and drops extra fields', () => {
  assert.deepEqual(clean({ t: 'paddle', y: 10, evil: 1 }), { t: 'paddle', y: 10 });
  assert.deepEqual(clean({ t: 'name', name: '  A very long name ' }), { t: 'name', name: 'A very lon' });
  for (const kid of ['girl', 'boy']) assert.deepEqual(clean({ t: 'name', name: 'A', kid }), { t: 'name', name: 'A', kid });
  assert.deepEqual(clean({ t: 'name', name: 'A', kid: 'x.png' }), { t: 'name', name: 'A' });
  const hit = { t: 'hit', rally: 2, x: 92, y: 300, dx: 340, dy: -20 };
  assert.deepEqual(clean(hit), hit);
});

test('rejects junk', () => {
  for (const m of [null, 5, {}, { t: 'point' }, { t: 'paddle', y: '1' }, { t: 'paddle', y: -1 },
    { t: 'name', name: ' ' }, { t: 'miss' }, { t: 'hit', rally: 1, x: 1, y: 1, dx: 9999, dy: 0 },
    { t: 'hit', rally: 1, x: 1, y: 1, dx: 0, dy: 0 }]) assert.equal(clean(m), null, JSON.stringify(m));
  assert.equal(cleanMessage('{'), null);
  assert.equal(cleanMessage(new ArrayBuffer(2)), null);
  assert.equal(cleanMessage(JSON.stringify({ t: 'start', pad: 'x'.repeat(400) })), null);
});
