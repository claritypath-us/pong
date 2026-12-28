import test from 'node:test';
import assert from 'node:assert/strict';
import { awardPoint, callScore, GAMES_TO_WIN, newScore, pointLabel } from './tennis.js';

const NAMES = { left: 'Girl', right: 'Boy' };

/** Plays a string of points ("l"/"r") and returns the last result. */
const play = (score, rallies) =>
  [...rallies].map((c) => awardPoint(score, c === 'l' ? 'left' : 'right')).at(-1);

test('counts 15, 30, 40, game', () => {
  const s = newScore();
  for (const label of ['15', '30', '40']) {
    assert.equal(play(s, 'l'), 'point');
    assert.equal(pointLabel(s, 'left'), label);
  }
  assert.equal(play(s, 'l'), 'game');
  assert.deepEqual(s, { points: { left: 0, right: 0 }, games: { left: 1, right: 0 } });
});

test('deuce needs two clear points', () => {
  const s = newScore();
  play(s, 'lllrrr');
  assert.equal(callScore(s, NAMES), 'Deuce');
  play(s, 'r');
  assert.equal(callScore(s, NAMES), 'Advantage Boy');
  assert.deepEqual([pointLabel(s, 'left'), pointLabel(s, 'right')], ['40', 'AD']);
  play(s, 'l');
  assert.equal(callScore(s, NAMES), 'Deuce');
  assert.deepEqual([pointLabel(s, 'left'), pointLabel(s, 'right')], ['40', '40']);
  assert.equal(play(s, 'll'), 'game');
});

test('the set needs two clear games', () => {
  const s = newScore();
  s.games = { left: GAMES_TO_WIN - 1, right: GAMES_TO_WIN - 1 };
  assert.equal(play(s, 'llll'), 'game');
  assert.equal(play(s, 'llll'), 'match');
});

test('calls level and uneven scores', () => {
  const s = newScore();
  play(s, 'lr');
  assert.equal(callScore(s, NAMES), '15 all');
  play(s, 'l');
  assert.equal(callScore(s, NAMES), '30 \u2013 15');
});
