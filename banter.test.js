import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fillNames, parseBanter, pickLine } from './banter.js';

test('trashtalk.yaml is valid and every section has lines', () => {
  const banter = parseBanter(fs.readFileSync(new URL('./trashtalk.yaml', import.meta.url), 'utf8'));
  for (const [occasion, lines] of Object.entries(banter)) assert.ok(lines.length > 0, occasion);
});

test('tolerates missing sections, empty bullets and numbers', () => {
  assert.deepEqual(parseBanter('point:\n  - 100\n  -\n'), { point: ['100'], game: [], match: [] });
  assert.deepEqual(parseBanter(''), { point: [], game: [], match: [] });
});

test('explains an unquoted colon', () => {
  assert.throws(() => parseBanter('point:\n  - Fact: I win\n'), /double quotes/);
});

test('does not repeat the previous line', () => {
  for (const r of [0, 0.5, 0.99]) assert.notEqual(pickLine(['a', 'b', 'c'], 'b', () => r), 'b');
  assert.equal(pickLine(['a'], 'a'), 'a');
  assert.equal(pickLine([]), undefined);
});

test('fills in names literally', () => {
  assert.equal(fillNames('WINNER beat LOSER! WINNERS', 'LOSER', '$&'), 'LOSER beat $&! WINNERS');
});
