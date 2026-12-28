/**
 * Tennis scoring for a single set, free of any DOM or Phaser code.
 */

/** Games needed to win the set (two clear). Use 6 for a full-length set. */
export const GAMES_TO_WIN = 3;

const POINT_NAMES = ['0', '15', '30', '40'];

/**
 * @typedef {'left' | 'right'} Side
 * @typedef {{left: number, right: number}} Tally
 * @typedef {{points: Tally, games: Tally}} Score
 */

/**
 * Creates a love-all score.
 * @returns {Score} Fresh score.
 */
export function newScore() {
  return { points: { left: 0, right: 0 }, games: { left: 0, right: 0 } };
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
 * @returns {'point' | 'game' | 'match'} The biggest thing the point won.
 */
export function awardPoint(score, winner) {
  const { points, games } = score;
  const loser = opponent(winner);
  points[winner] += 1;
  if (points[winner] < 4 || points[winner] - points[loser] < 2) return 'point';
  points.left = 0;
  points.right = 0;
  games[winner] += 1;
  return games[winner] >= GAMES_TO_WIN && games[winner] - games[loser] >= 2 ? 'match' : 'game';
}

/**
 * Formats one side's points for the scoreboard.
 * @param {Score} score Current score.
 * @param {Side} side Side to format.
 * @returns {string} "0", "15", "30", "40" or "AD".
 */
export function pointLabel({ points }, side) {
  const lead = points[side] - points[opponent(side)];
  if (points[side] > 3 && lead > 0) return 'AD';
  return POINT_NAMES[Math.min(points[side], 3)];
}

/**
 * Words the umpire's call for the current game, left side first.
 * @param {Score} score Current score.
 * @param {{left: string, right: string}} names Player names.
 * @returns {string} For example "15 – 0", "Deuce" or "Advantage Girl".
 */
export function callScore(score, names) {
  const { left, right } = score.points;
  if (left >= 3 && right >= 3) {
    if (left === right) return 'Deuce';
    return `Advantage ${left > right ? names.left : names.right}`;
  }
  if (left === right) return `${POINT_NAMES[left]} all`;
  return `${pointLabel(score, 'left')} \u2013 ${pointLabel(score, 'right')}`;
}
