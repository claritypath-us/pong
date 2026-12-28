import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { currentVersion, stampedVersions } from './tools/stamp.mjs';

test('index.html carries the current version (if not: npm run stamp)', () => {
  assert.deepEqual([...new Set(stampedVersions())], [currentVersion()]);
});

test('every script, style and image address is versioned', () => {
  const page = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const local = [...page.matchAll(/(?:src|href)="([^":]+)"/g)].map(([, address]) => address);
  for (const address of local) assert.match(address, /^vendor\/|\?v=/);
  const code = fs.readFileSync(new URL('./script.js', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('./online.js', import.meta.url), 'utf8');
  for (const [, module] of code.matchAll(/from '(\.\/[^']+)'/g)) assert.ok(page.includes(`"${module}": "${module}?v=`), module);
});
