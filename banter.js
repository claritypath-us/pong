/**
 * Trash talk: reads trashtalk.yaml text and picks lines. Free of any DOM code.
 */
import { load } from './vendor/js-yaml.mjs';

/**
 * @typedef {'point' | 'point_reply' | 'match' | 'match_reply'} Occasion
 * @typedef {Record<Occasion, string[]>} Banter
 */

/** @type {Occasion[]} */
const OCCASIONS = ['point', 'point_reply', 'match', 'match_reply'];

/**
 * Creates a set of empty lists.
 * @returns {Banter} No lines for any occasion.
 */
export const noBanter = () => ({ point: [], point_reply: [], match: [], match_reply: [] });

/**
 * Parses the trash talk file. Missing sections become empty lists.
 * @param {string} text YAML text.
 * @returns {Banter} Lines per occasion.
 * @throws {Error} If the YAML is malformed or an entry is not plain text.
 */
export function parseBanter(text) {
  const data = load(text) ?? {};
  const banter = noBanter();
  for (const occasion of OCCASIONS) {
    const lines = data[occasion] ?? [];
    if (!Array.isArray(lines)) throw new Error(`"${occasion}" must be a list of lines starting with "- "`);
    for (const line of lines) {
      if (line === null) continue; // an empty "-" bullet
      if (typeof line === 'object') {
        throw new Error(`Put double quotes around this ${occasion} line: ${JSON.stringify(line)}`);
      }
      banter[occasion].push(String(line));
    }
  }
  return banter;
}

/**
 * Picks a random line, avoiding the previous one when there is a choice.
 * @param {string[]} lines Lines to pick from.
 * @param {string} [previous] Line used last time.
 * @param {() => number} [random] Random source, 0 to 1.
 * @returns {string | undefined} A line, or undefined if there are none.
 */
export function pickLine(lines, previous, random = Math.random) {
  const fresh = lines.filter((line) => line !== previous);
  const pool = fresh.length ? fresh : lines;
  return pool[Math.floor(random() * pool.length)];
}

/**
 * Puts the player names into a line.
 * @param {string} line Line with WINNER and LOSER placeholders.
 * @param {string} winner Winner's name.
 * @param {string} loser Loser's name.
 * @returns {string} Finished line.
 */
export function fillNames(line, winner, loser) {
  return line.replace(/\b(WINNER|LOSER)\b/g, (word) => (word === 'WINNER' ? winner : loser));
}
