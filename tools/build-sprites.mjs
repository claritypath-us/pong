/**
 * Bakes the game's black-and-white art from LPC layers.
 *
 * Does what the Universal LPC Spritesheet Generator does (stack 64px layers in
 * z-order), plus three things it cannot do for the child body: fit the
 * adult-only pigtails, crop trousers into shorts, and reduce to four tones.
 *
 * Usage: npm install && npm run sprites
 */
import fs from 'node:fs';
import { PNG } from 'pngjs';

const LAYERS = new URL('./lpc-layers/', import.meta.url);
const ASSETS = new URL('../assets/', import.meta.url);
const CELL = 64;
/** The complete sprite palette: black, two greys, white. */
const TONES = [0, 88, 176, 255];

/**
 * Loads one LPC layer.
 * @param {string} name File name without extension.
 * @returns {PNG} Decoded image.
 */
const load = (name) => PNG.sync.read(fs.readFileSync(new URL(`${name}.png`, LAYERS)));

/**
 * Writes an image to the assets folder.
 * @param {string} name File name without extension.
 * @param {PNG} png Image to encode.
 */
const save = (name, png) => fs.writeFileSync(new URL(`${name}.png`, ASSETS), PNG.sync.write(png));

/**
 * Sets one opaque grey pixel.
 * @param {PNG} png Target image.
 * @param {number} x Column.
 * @param {number} y Row.
 * @param {number} tone Grey level 0-255.
 */
function put(png, x, y, tone) {
  png.data.set([tone, tone, tone, 255], (y * png.width + x) * 4);
}

/**
 * Converts a colour to perceived brightness.
 * @param {number} r Red 0-255.
 * @param {number} g Green 0-255.
 * @param {number} b Blue 0-255.
 * @returns {number} Luminance 0-255.
 */
const luminance = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

/**
 * Builds a layer shader that stretches luminance, then snaps it to TONES.
 * @param {number} gain Contrast multiplier.
 * @param {number} bias Brightness offset, -255 to 255.
 * @returns {(r: number, g: number, b: number) => number} Colour-to-tone function.
 */
const shade = (gain, bias) => (r, g, b) => {
  const lum = luminance(r, g, b);
  if (lum < 45) return 0; // keep LPC's dark outlines
  const level = lum * gain + bias;
  return TONES.reduce((best, t) => (Math.abs(t - level) < Math.abs(best - level) ? t : best));
};

const skin = shade(1.3, 0);
const white = shade(1.2, 20);
const hair = shade(1.6, -60);
/** The hanging pigtails are drawn very dark, so they need their own lift. */
const tails = (r, g, b) => (luminance(r, g, b) < 28 ? 0 : TONES[2]);

/**
 * @typedef {object} Layer
 * @property {string} name Layer file name.
 * @property {(r: number, g: number, b: number) => number} tone Shader.
 * @property {number} [dy] Vertical shift in pixels.
 * @property {number} [forward] Draw in the two side views only, moved this far the way the child faces.
 * @property {number} [length] Keep only this many rows below the layer's top edge in each frame.
 */

/**
 * Finds the first row of a cell that has a visible pixel.
 * @param {PNG} src Layer sheet.
 * @param {number} cx Cell left edge.
 * @param {number} cy Cell top edge.
 * @returns {number} Row within the cell.
 */
function topRow(src, cx, cy) {
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      if (src.data[((cy + y) * src.width + cx + x) * 4 + 3] > 127) return y;
    }
  }
  return CELL;
}

/**
 * Stacks layers into a walk sheet and adds a white silhouette outline so the
 * dark LPC outlines stay readable on a dark court.
 * @param {string} name Output file name.
 * @param {Layer[]} layers Layers, back to front.
 */
function character(name, layers) {
  const out = new PNG({ width: CELL * 9, height: CELL * 4 });
  for (const { name: file, tone, dy = 0, forward = 0, length = CELL } of layers) {
    const src = load(file);
    for (let cy = 0; cy < out.height; cy += CELL) {
      const facing = [0, -1, 0, 1][cy / CELL]; // LPC row order: up, left, down, right
      if (forward && !facing) continue;
      for (let cx = 0; cx < out.width; cx += CELL) {
        const top = topRow(src, cx, cy);
        const end = Math.min(CELL - Math.max(dy, 0), top + length);
        for (let y = top; y < end; y++) {
          for (let x = 0; x < CELL; x++) {
            const i = ((cy + y) * src.width + cx + x) * 4;
            if (src.data[i + 3] < 128) continue;
            const hem = length < CELL && y === end - 1;
            put(out, cx + x + forward * facing, cy + y + dy, hem ? 0 : tone(src.data[i], src.data[i + 1], src.data[i + 2]));
          }
        }
      }
    }
  }
  const solid = Uint8Array.from({ length: out.width * out.height }, (_, i) => out.data[i * 4 + 3]);
  for (let y = 1; y < out.height - 1; y++) {
    for (let x = 1; x < out.width - 1; x++) {
      const i = y * out.width + x;
      if (!solid[i] && (solid[i - 1] || solid[i + 1] || solid[i - out.width] || solid[i + out.width])) {
        put(out, x, y, 255);
      }
    }
  }
  save(name, out);
}

/** Paints the 400x300 tennis court: LPC grass, court lines and a net. */
function court() {
  const out = new PNG({ width: 400, height: 300 });
  const grass = load('grass');
  let seed = 7;
  for (let ty = 0; ty < out.height; ty += 32) {
    for (let tx = 0; tx < out.width; tx += 32) {
      seed = (seed * 16807) % 2147483647; // deterministic, so rebuilds are identical
      const tile = (seed % 3) * 32;
      for (let y = 0; y < 32 && ty + y < out.height; y++) {
        for (let x = 0; x < 32 && tx + x < out.width; x++) {
          const i = ((160 + y) * grass.width + tile + x) * 4;
          const lum = luminance(grass.data[i], grass.data[i + 1], grass.data[i + 2]);
          put(out, tx + x, ty + y, lum > 104 ? 52 : lum < 92 ? 10 : 24);
        }
      }
    }
  }
  const rect = (x0, y0, w, h, tone) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(out, x, y, tone);
  };
  const LINE = 120;
  rect(0, 0, 400, 2, LINE);
  rect(0, 298, 400, 2, LINE);
  rect(46, 0, 2, 300, LINE);
  rect(352, 0, 2, 300, LINE);
  rect(120, 0, 2, 300, LINE);
  rect(278, 0, 2, 300, LINE);
  rect(120, 149, 160, 2, LINE);
  rect(196, 0, 8, 300, 0);
  for (let y = 0; y < 300; y++) {
    for (let x = 197; x < 203; x++) if ((x + y) % 3 === 0) put(out, x, y, 150);
  }
  rect(196, 0, 1, 300, 255);
  rect(203, 0, 1, 300, 255);
  save('court', out);
}

/**
 * Bakes a small sprite from rows of characters: "." clear, 0-3 a TONES index.
 * @param {string} name Output file name.
 * @param {string[]} rows Pixel rows.
 */
function pixels(name, rows) {
  const out = new PNG({ width: rows[0].length, height: rows.length });
  rows.forEach((row, y) => [...row].forEach((c, x) => c !== '.' && put(out, x, y, TONES[c])));
  save(name, out);
}

/**
 * Cuts a piece out of the logo artwork, cleans the faint specks off its black
 * background, and shrinks it to fit centred in the output size.
 * @param {string} name Output file name.
 * @param {[number, number, number, number]} box Left, top, width and height to cut.
 * @param {[number, number]} size Output width and height.
 * @param {number} [margin] Black border on every side, as a share of the output size.
 */
function logo(name, [left, top, w, h], [outW, outH], margin = 0) {
  const src = PNG.sync.read(fs.readFileSync(new URL('../brand/picklepong.png', import.meta.url)));
  const out = new PNG({ width: outW, height: outH });
  const scale = Math.max(w / outW, h / outH) / (1 - 2 * margin);
  const padX = (outW * scale - w) / 2;
  const padY = (outH * scale - h) / 2;
  const SAMPLES = 4; // per axis, averaged for smooth edges
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      let sum = 0;
      for (let s = 0; s < SAMPLES * SAMPLES; s++) {
        const sx = Math.floor((x + ((s % SAMPLES) + 0.5) / SAMPLES) * scale - padX);
        const sy = Math.floor((y + (Math.floor(s / SAMPLES) + 0.5) / SAMPLES) * scale - padY);
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        const i = ((top + sy) * src.width + left + sx) * 4;
        const lum = (luminance(src.data[i], src.data[i + 1], src.data[i + 2]) * src.data[i + 3]) / 255;
        sum += Math.max(0, Math.min(255, (lum - 80) * 2));
      }
      put(out, x, y, Math.round(sum / (SAMPLES * SAMPLES)));
    }
  }
  fs.writeFileSync(new URL(`${name}.png`, ASSETS), PNG.sync.write(out, { colorType: 0 }));
}

fs.mkdirSync(ASSETS, { recursive: true });
character('girl', [
  { name: 'bunches_bg', tone: tails, dy: 6 },
  { name: 'body', tone: skin },
  { name: 'skirt', tone: shade(0.7, 0) },
  { name: 'shirt', tone: white },
  { name: 'head', tone: skin },
  { name: 'bunches_fg', tone: hair, dy: 6 },
  { name: 'bunches_bg', tone: tails, dy: 7, forward: 8 }, // near-side pigtail in profile
]);
character('boy', [
  { name: 'body', tone: skin },
  { name: 'pants', tone: shade(0.4, 0), length: 7 },
  { name: 'shirt', tone: shade(0.75, 0) },
  { name: 'head', tone: skin },
  { name: 'hair_boy', tone: hair },
]);
court();
pixels('ball', ['..3333..', '.333323.', '33333233', '33332333', '33323333', '33233332', '.233332.', '..2222..']);
/** A pickleball paddle: edge guard, long grey face, short wrapped handle. */
const PADDLE_TOP = ['....333333....', '..3333333333..', '.333222222333.', '.332222222233.'];
pixels('paddle', [
  ...PADDLE_TOP,
  ...Array(38).fill('33222222222233'),
  ...PADDLE_TOP.toReversed(),
  ...Array.from({ length: 11 }, (_, y) => (y % 3 === 2 ? '....300003....' : '....311113....')),
  '....333333....',
]);
// Each box is x, y, width, height in brand/picklepong.png.
logo('logo', [76, 80, 1560, 600], [780, 300]);
const EMBLEM = [507, 82, 440, 350];
logo('icon', EMBLEM, [128, 128]);
/** Home-screen icons. Phones round the corners off, so these leave a margin around the emblem. */
for (const size of [180, 192, 512]) logo(`icon-${size}`, EMBLEM, [size, size], 0.13);
