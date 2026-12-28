/**
 * Rules for online messages, shared by the game (online.js) and the server
 * (worker/). Everything a player sends passes through cleanMessage.
 */

export const NAME_LENGTH = 10;
export const CODE_LENGTH = 5;
/** Who a player can be. @type {Kid[]} */
export const KIDS = ['girl', 'boy'];
/** No vowels (no accidental words) and nothing that looks like another character. */
const CODE_LETTERS = 'BCDFGHJKMNPQRSTVWXZ';

const COURT = { w: 800, h: 600 };
const MAX_SPEED = 710; // a hair over the game's top ball speed, for rounding

/** @typedef {'girl' | 'boy'} Kid */

/**
 * @typedef {{t: 'start'}
 *   | {t: 'name', name: string, kid?: Kid}
 *   | {t: 'paddle', y: number}
 *   | {t: 'hit', rally: number, x: number, y: number, dx: number, dy: number}
 *   | {t: 'pass', rally: number}
 *   | {t: 'miss', rally: number}} PlayerMessage
 */

/**
 * Makes a random game code.
 * @returns {string} For example "KTBXW".
 */
export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
}

/**
 * Tidies a typed code.
 * @param {string} text What the player typed or the link's hash.
 * @returns {string | null} The code, or null if it cannot be one.
 */
export function parseCode(text) {
  const code = text.toUpperCase().replace(/[\s#-]/g, '');
  const valid = code.length === CODE_LENGTH && [...code].every((c) => CODE_LETTERS.includes(c));
  return valid ? code : null;
}

/**
 * Tests for a finite number within limits.
 * @param {unknown} n Value.
 * @param {number} min Lowest allowed.
 * @param {number} max Highest allowed.
 * @returns {boolean} True if usable.
 */
const within = (n, min, max) => typeof n === 'number' && n >= min && n <= max;

/**
 * Checks one player message and copies only the fields that belong in it.
 * @param {unknown} raw Data as received.
 * @returns {PlayerMessage | null} A safe message, or null to ignore it.
 */
export function cleanMessage(raw) {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  let m;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  switch (m?.t) {
    case 'start':
      return { t: 'start' };
    case 'name': {
      const name = typeof m.name === 'string' ? m.name.trim().slice(0, NAME_LENGTH) : '';
      if (!name) return null;
      return KIDS.includes(m.kid) ? { t: 'name', name, kid: m.kid } : { t: 'name', name };
    }
    case 'paddle':
      return within(m.y, 0, COURT.h) ? { t: 'paddle', y: m.y } : null;
    case 'hit': {
      const ok = Number.isInteger(m.rally) && within(m.x, 0, COURT.w) && within(m.y, 0, COURT.h)
        && within(m.dx, -MAX_SPEED, MAX_SPEED) && within(m.dy, -MAX_SPEED, MAX_SPEED)
        && Math.abs(m.dx) > 50; // must be going somewhere
      return ok ? { t: 'hit', rally: m.rally, x: m.x, y: m.y, dx: m.dx, dy: m.dy } : null;
    }
    case 'pass':
    case 'miss':
      return Number.isInteger(m.rally) ? { t: m.t, rally: m.rally } : null;
    default:
      return null;
  }
}
