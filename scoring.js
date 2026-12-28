/**
 * Prime-number scoring for a single match, free of any DOM or Phaser code.
 * Each rally won moves a player one step up PRIMES; the last step wins.
 */

/** What the scoreboard shows after 1, 2, 3... rallies won. */
export const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];

/**
 * @typedef {'left' | 'right'} Side
 * @typedef {{left: number, right: number}} Score Rallies won by each side, not the primes shown.
 */

/**
 * Creates a nil-nil score.
 * @returns {Score} Fresh score.
 */
export function newScore() {
  return { left: 0, right: 0 };
}

/**
 * Names the other side.
 * @param {Side} side One side.
 * @returns {Side} The opponent.
 */
export function opponent(side) {
  return side === 'left' ? 'right' : 'left';
}

/**
 * Awards a point, updating the score in place.
 * @param {Score} score Score to update.
 * @param {Side} winner Side that won the rally.
 * @returns {'point' | 'match'} The biggest thing the point won.
 */
export function awardPoint(score, winner) {
  score[winner] += 1;
  return score[winner] >= PRIMES.length ? 'match' : 'point';
}

/**
 * Formats one side's score for the scoreboard.
 * @param {Score} score Current score.
 * @param {Side} side Side to format.
 * @returns {string} "0", or a prime from "2" to "37".
 */
export function pointLabel(score, side) {
  return String(score[side] === 0 ? 0 : PRIMES[score[side] - 1]);
}

/**
 * Words the umpire's call, left side first.
 * @param {Score} score Current score.
 * @returns {string} For example "5 – 3" or "7 all".
 */
export function callScore(score) {
  const left = pointLabel(score, 'left');
  return score.left === score.right ? `${left} all` : `${left} \u2013 ${pointLabel(score, 'right')}`;
}
