/**
 * Stamps index.html with a version made from the contents of the game's files.
 *
 * Cloudflare lets browsers keep scripts, styles and images for 4 hours, but the
 * page for only 10 minutes. Without a new address for each version, returning
 * players would get a new page with old styles.
 *
 * Usage: npm run stamp
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('../', import.meta.url);
const PAGE = new URL('index.html', ROOT);

/**
 * Hashes every script, style, image and manifest the page loads, except vendor/.
 * @returns {string} Eight hex digits.
 */
export function currentVersion() {
  const code = fs.readdirSync(ROOT).filter((f) => /\.(js|css|webmanifest)$/.test(f) && !f.endsWith('.test.js'));
  const art = fs.readdirSync(new URL('assets/', ROOT)).map((f) => `assets/${f}`);
  const hash = createHash('sha256');
  for (const file of [...code, ...art].sort()) hash.update(file).update(fs.readFileSync(new URL(file, ROOT)));
  return hash.digest('hex').slice(0, 8);
}

/**
 * Lists the versions written in index.html.
 * @returns {string[]} One entry per stamped address.
 */
export const stampedVersions = () =>
  [...fs.readFileSync(PAGE, 'utf8').matchAll(/\?v=(\w+)/g)].map(([, version]) => version);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const page = fs.readFileSync(PAGE, 'utf8');
  fs.writeFileSync(PAGE, page.replace(/\?v=\w+/g, `?v=${currentVersion()}`));
}
