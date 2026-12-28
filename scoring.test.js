import test from 'node:test';
import assert from 'node:assert/strict';
import { awardPoint, callScore, newScore, opponent, pointLabel } from './scoring.js';

test('climbs the first 12 primes, and 37 wins', () => {
  const s = newScore();
  assert.equal(pointLabel(s, 'left'), '0');
  const results = Array.from({ length: 12 }, () => [awardPoint(s, 'left'), pointLabel(s, 'left')]);
  assert.deepEqual(results.map(([, label]) => label), '2 3 5 7 11 13 17 19 23 29 31 37'.split(' '));
  assert.deepEqual(results.map(([won]) => won), [...Array(11).fill('point'), 'match']);
  assert.equal(pointLabel(s, 'right'), '0');
});

test('calls level and uneven scores', () => {
  const s = newScore();
  assert.equal(callScore(s), '0 all');
  awardPoint(s, 'right');
  assert.equal(callScore(s), '0 \u2013 2');
  awardPoint(s, 'left');
  assert.equal(callScore(s), '2 all');
});

test('names the opponent', () => {
  assert.deepEqual([opponent('left'), opponent('right')], ['right', 'left']);
});
