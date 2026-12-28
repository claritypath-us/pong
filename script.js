/**
 * PONG: Phaser scene, input and scoreboard. Scoring rules live in tennis.js.
 */
import { fillNames, parseBanter, pickLine } from './banter.js';
import { awardPoint, callScore, newScore, opponent, pointLabel } from './tennis.js';

/** @typedef {import('./tennis.js').Side} Side */

const Phaser = window.Phaser;

// --- Logical court (Phaser scales it to fit the screen) ---
const COURT = { w: 800, h: 600 };
const PADDLE = { w: 12, h: 100, margin: 72, speed: 480 }; // px/sec; margin leaves room for the child
const BALL = { r: 8, speed: 340, maxSpeed: 700, spin: 0.35 };
const PIXEL = 2; // screen size of one art pixel
const SERVE_DELAY = 1800; // ms between points, long enough to read the call
const BUBBLE_TIME = 3500; // ms; outlasts the serve, which heads away from the talker
/** @type {Side[]} */
const SIDES = ['left', 'right'];

// Child placement relative to the paddle, and LPC walk-sheet layout (9 frames per row).
const CHILD = { x: 42, dy: -16, moveThreshold: 0.5 };
const ROW = { left: 9, front: 18, right: 27 };

// --- DOM ---
const courtEl = document.getElementById('court');
const hud = document.getElementById('hud');
const overlay = document.getElementById('overlay');
const bubble = document.getElementById('bubble');
const touchControls = document.getElementById('touchControls');
const isTouch = window.matchMedia('(pointer: coarse)').matches;

// --- State ---
/** @type {'loading' | 'idle' | 'serving' | 'playing' | 'over'} */
let phase = 'loading';
let score = newScore();
/** Player names; click one on the scoreboard to change it. */
const names = { left: 'GIRL', right: 'BOY' };
/** True while a name is being typed; the rally waits. */
let editing = false;
/** @type {import('./banter.js').Banter} */
let banter = { point: [], game: [], match: [] };
let lastLine;
let bubbleTimer = 0;
/** @type {Side} */
let talker = 'left';
let serveDir = 1;
let serveTimer = 0;
const paddles = {
  left: { y: (COURT.h - PADDLE.h) / 2, target: null },
  right: { y: (COURT.h - PADDLE.h) / 2, target: null },
};
const ball = { x: COURT.w / 2, y: COURT.h / 2, dx: 0, dy: 0 };
const keys = new Set();
const held = { leftUp: false, leftDown: false, rightUp: false, rightDown: false };
const drags = new Map(); // pointerId -> paddle side

/** Draws the court, paddles, ball and children, and runs the game loop. */
class CourtScene extends Phaser.Scene {
  /** Queues the baked LPC art. */
  preload() {
    for (const name of ['court', 'ball', 'paddle']) this.load.image(name, `assets/${name}.png`);
    for (const name of ['girl', 'boy']) {
      this.load.spritesheet(name, `assets/${name}.png`, { frameWidth: 64, frameHeight: 64 });
    }
  }

  /** Creates sprites and animations, then opens the title screen. */
  create() {
    this.add.image(0, 0, 'court').setOrigin(0).setScale(PIXEL);
    for (const name of ['girl', 'boy']) {
      const row = name === 'girl' ? ROW.right : ROW.left;
      this.anims.create({
        key: `${name}-walk`,
        frames: this.anims.generateFrameNumbers(name, { start: row + 1, end: row + 8 }),
        frameRate: 14,
        repeat: -1,
      });
    }
    this.kids = {
      left: this.add.sprite(CHILD.x, 0, 'girl', ROW.right).setScale(PIXEL),
      right: this.add.sprite(COURT.w - CHILD.x, 0, 'boy', ROW.left).setScale(PIXEL),
    };
    this.paddleSprites = {
      left: this.add.image(PADDLE.margin, 0, 'paddle').setOrigin(0).setScale(PIXEL),
      right: this.add.image(COURT.w - PADDLE.margin - PADDLE.w, 0, 'paddle').setOrigin(0).setScale(PIXEL),
    };
    this.ballSprite = this.add.image(ball.x, ball.y, 'ball').setScale(PIXEL);
    this.lastY = { left: paddles.left.y, right: paddles.right.y };
    /** Sideways lunge and jump height per child, driven by tweens. */
    this.pose = { left: { lunge: 0, hop: 0 }, right: { lunge: 0, hop: 0 } };

    phase = 'idle';
    this.scale.on('resize', fitHud);
    fitHud();
    showHelp();
  }

  /**
   * Advances the game by one frame.
   * @param {number} _time Clock, unused.
   * @param {number} delta Milliseconds since the last frame.
   */
  update(_time, delta) {
    const ms = Math.min(delta, 1000 / 30);
    const event = step(ms / 1000);
    if (event?.hit) this.swing(event.hit);
    if (event?.point) this.celebrate(event.point);

    for (const side of SIDES) this.drawSide(side);
    placeBubble();
    this.ballSprite.setPosition(ball.x, ball.y);
    this.ballSprite.rotation += ball.dx * ms * 0.00002;
  }

  /**
   * Positions one paddle and picks the child's frame.
   * @param {Side} side Side to draw.
   */
  drawSide(side) {
    const name = side === 'left' ? 'girl' : 'boy';
    const forward = side === 'left' ? 1 : -1;
    const child = this.kids[side];
    const pose = this.pose[side];
    const y = paddles[side].y;
    const moving = Math.abs(y - this.lastY[side]) > CHILD.moveThreshold;
    this.lastY[side] = y;

    this.paddleSprites[side].y = y;
    child.x = (side === 'left' ? CHILD.x : COURT.w - CHILD.x) + pose.lunge * forward;
    child.y = y + PADDLE.h / 2 + CHILD.dy - pose.hop;

    if (moving) {
      child.play(`${name}-walk`, true);
    } else {
      child.stop();
      // Face the player between matches, the opponent during one.
      const resting = phase === 'idle' || phase === 'over';
      child.setFrame(resting ? ROW.front : side === 'left' ? ROW.right : ROW.left);
    }
  }

  /**
   * Lunges a child into the paddle on contact.
   * @param {Side} side Side that hit the ball.
   */
  swing(side) {
    const pose = this.pose[side];
    this.tweens.killTweensOf(pose);
    pose.hop = 0;
    pose.lunge = 0;
    this.tweens.add({ targets: pose, lunge: 10, duration: 70, yoyo: true });
  }

  /**
   * Makes a child jump for joy.
   * @param {Side} side Side that won the point.
   */
  celebrate(side) {
    const pose = this.pose[side];
    this.tweens.killTweensOf(pose);
    pose.lunge = 0;
    pose.hop = 0;
    this.tweens.add({
      targets: pose,
      hop: 18,
      duration: 150,
      ease: 'Quad.easeOut',
      yoyo: true,
      repeat: phase === 'over' ? 7 : 1,
    });
  }
}

// --- Scoreboard and messages ---

/** Writes the current score into the header. */
function updateScore() {
  for (const side of SIDES) {
    const suffix = side === 'left' ? 'Left' : 'Right';
    document.getElementById(`points${suffix}`).textContent = pointLabel(score, side);
    document.getElementById(`games${suffix}`).textContent = String(score.games[side]);
  }
}

/**
 * Shows a message over the court.
 * @param {string} text Message.
 */
function showOverlay(text) {
  overlay.textContent = text;
  overlay.classList.remove('hidden');
}

/** Hides the message. */
function hideOverlay() {
  overlay.classList.add('hidden');
}

/** Shows the title-screen instructions with the current names. */
function showHelp() {
  showOverlay(isTouch
    ? 'Drag left/right half to move that paddle. Tap to start.'
    : `W/S = ${names.left}, \u2191/\u2193 = ${names.right}. Space to start.`);
}

/** Lays the message layer exactly over the scaled court. */
function fitHud() {
  const court = courtEl.querySelector('canvas').getBoundingClientRect();
  const stage = hud.parentElement.getBoundingClientRect();
  hud.style.left = `${court.left - stage.left}px`;
  hud.style.top = `${court.top - stage.top}px`;
  hud.style.width = `${court.width}px`;
  hud.style.height = `${court.height}px`;
}

// --- Trash talk ---

/** Loads trashtalk.yaml. The game still works, silently, if it is broken. */
async function loadBanter() {
  try {
    const response = await fetch('trashtalk.yaml', { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    banter = parseBanter(await response.text());
  } catch (error) {
    console.error('No trash talk: trashtalk.yaml could not be used.', error);
  }
}

/**
 * Has the winner say a line.
 * @param {Side} winner Side that won.
 * @param {import('./banter.js').Occasion} occasion What was won.
 */
function trashTalk(winner, occasion) {
  const line = pickLine(banter[occasion], lastLine);
  if (line === undefined) return;
  lastLine = line;
  talker = winner;
  bubble.textContent = fillNames(line, names[winner], names[opponent(winner)]);
  bubble.classList.toggle('right', winner === 'right');
  bubble.classList.remove('hidden');
  placeBubble();
  clearTimeout(bubbleTimer);
  if (occasion !== 'match') bubbleTimer = setTimeout(hideBubble, BUBBLE_TIME);
}

/** Hides the speech bubble. */
function hideBubble() {
  clearTimeout(bubbleTimer);
  bubble.classList.add('hidden');
}

/** Keeps the bubble level with the talker, clear of the score call at the top. */
function placeBubble() {
  const y = ((paddles[talker].y + PADDLE.h / 2) / COURT.h) * 100;
  bubble.style.top = `${Math.max(36, Math.min(84, y))}%`;
}

// --- Game flow ---

/**
 * Centres the ball and queues the next serve.
 * @param {number} dir 1 to serve right, -1 to serve left.
 */
function queueServe(dir) {
  ball.x = COURT.w / 2;
  ball.y = COURT.h / 2;
  ball.dx = 0;
  ball.dy = 0;
  serveDir = dir;
  serveTimer = SERVE_DELAY / 1000;
  phase = 'serving';
}

/** Launches the ball at up to 45 degrees. */
function serve() {
  const angle = (Math.random() * 0.5 - 0.25) * Math.PI;
  ball.dx = Math.cos(angle) * BALL.speed * serveDir;
  ball.dy = Math.sin(angle) * BALL.speed;
  phase = 'playing';
  hideOverlay();
}

/** Starts a match from the title or game-over screen. */
function start() {
  if (phase !== 'idle' && phase !== 'over') return;
  score = newScore();
  hideBubble();
  updateScore();
  for (const side of SIDES) paddles[side].y = (COURT.h - PADDLE.h) / 2;
  queueServe(Math.random() < 0.5 ? 1 : -1);
  showOverlay('Love all');
}

/**
 * Scores a rally and announces the result.
 * @param {Side} winner Side that won the rally.
 */
function point(winner) {
  const won = awardPoint(score, winner);
  updateScore();
  const games = `${score.games.left} \u2013 ${score.games.right}`;
  // The ball travels toward the player who conceded the point.
  queueServe(winner === 'left' ? 1 : -1);
  if (won === 'match') {
    phase = 'over';
    showOverlay(`Game, set, match: ${names[winner]}! ${games}. ${isTouch ? 'Tap' : 'Press Space'} to play again`);
  } else if (won === 'game') {
    showOverlay(`Game ${names[winner]}! Games ${games}`);
  } else {
    showOverlay(callScore(score, names));
  }
  trashTalk(winner, won);
}

// --- Physics ---

/**
 * Keeps a paddle inside the court.
 * @param {{y: number}} p Paddle.
 */
function clampPaddle(p) {
  p.y = Math.max(0, Math.min(COURT.h - PADDLE.h, p.y));
}

/**
 * Moves a paddle from touch, buttons or keys.
 * @param {Side} side Paddle to move.
 * @param {boolean} up Up is held.
 * @param {boolean} down Down is held.
 * @param {number} dt Seconds.
 */
function movePaddle(side, up, down, dt) {
  const p = paddles[side];
  if (p.target !== null) {
    p.y = p.target - PADDLE.h / 2; // snap to the finger
  } else {
    p.y += (Number(down) - Number(up)) * PADDLE.speed * dt;
  }
  clampPaddle(p);
}

/**
 * Bounces the ball if it crossed the front of a paddle this frame.
 * @param {Side} side Paddle to test.
 * @param {number} prevX Ball centre before this frame's move.
 * @returns {boolean} True on a hit.
 */
function hitPaddle(side, prevX) {
  const p = paddles[side];
  const dir = side === 'left' ? 1 : -1;
  const edgeX = side === 'left' ? PADDLE.margin + PADDLE.w : COURT.w - PADDLE.margin - PADDLE.w;
  const contactX = edgeX + dir * BALL.r;
  if (ball.dx * dir >= 0) return false;
  // Only a crossing counts: there is now room behind the paddle, and a ball there is already past.
  if ((prevX - contactX) * dir < 0 || (ball.x - contactX) * dir > 0) return false;
  // Extend the paddle span by the ball radius so glancing hits count.
  if (ball.y < p.y - BALL.r || ball.y > p.y + PADDLE.h + BALL.r) return false;

  const speed = Math.min(Math.hypot(ball.dx, ball.dy) * 1.04, BALL.maxSpeed);
  const rel = (ball.y - (p.y + PADDLE.h / 2)) / (PADDLE.h / 2); // -1..1
  const angle = rel * (Math.PI / 4) * BALL.spin * 2;
  ball.dx = Math.cos(angle) * speed * dir;
  ball.dy = Math.sin(angle) * speed;
  ball.x = contactX;
  return true;
}

/**
 * Advances the simulation.
 * @param {number} dt Seconds.
 * @returns {{hit?: Side, point?: Side} | null} What happened, for animation.
 */
function step(dt) {
  if (editing) return null;
  movePaddle('left', keys.has('w') || held.leftUp, keys.has('s') || held.leftDown, dt);
  movePaddle('right', keys.has('ArrowUp') || held.rightUp, keys.has('ArrowDown') || held.rightDown, dt);

  if (phase === 'serving') {
    serveTimer -= dt;
    if (serveTimer <= 0) serve();
    return null;
  }
  if (phase !== 'playing') return null;

  const prevX = ball.x;
  ball.x += ball.dx * dt;
  ball.y += ball.dy * dt;

  // Walls: bounce and clamp back inside the court.
  if (ball.y - BALL.r < 0) {
    ball.y = BALL.r;
    ball.dy = Math.abs(ball.dy);
  } else if (ball.y + BALL.r > COURT.h) {
    ball.y = COURT.h - BALL.r;
    ball.dy = -Math.abs(ball.dy);
  }

  for (const side of SIDES) {
    if (hitPaddle(side, prevX)) return { hit: side };
  }
  const loser = ball.x + BALL.r < 0 ? 'left' : ball.x - BALL.r > COURT.w ? 'right' : null;
  if (!loser) return null;
  const winner = opponent(loser);
  point(winner);
  return { point: winner };
}

// --- Input: keyboard ---

/**
 * Normalises letter case so Caps Lock does not matter.
 * @param {KeyboardEvent} e Key event.
 * @returns {string} Key name.
 */
const keyName = (e) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);

window.addEventListener('keydown', (e) => {
  if (editing) return; // typing a name, not playing
  if ([' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
  if (e.key === ' ') start();
  else keys.add(keyName(e));
});
window.addEventListener('keyup', (e) => keys.delete(keyName(e)));
window.addEventListener('blur', () => keys.clear());

// --- Input: touch drag on each half of the court ---

/**
 * Converts a pointer position to court coordinates.
 * @param {PointerEvent} e Pointer event.
 * @returns {{x: number, y: number}} Position in court units.
 */
function courtPosition(e) {
  const rect = courtEl.querySelector('canvas').getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / Math.max(rect.width, 1)) * COURT.w,
    y: ((e.clientY - rect.top) / Math.max(rect.height, 1)) * COURT.h,
  };
}

/**
 * Releases a paddle when its finger lifts.
 * @param {PointerEvent} e Pointer event.
 */
function endDrag(e) {
  const side = drags.get(e.pointerId);
  if (side === undefined) return;
  paddles[side].target = null;
  drags.delete(e.pointerId);
}

courtEl.addEventListener('pointerdown', (e) => {
  if (phase === 'loading') return;
  if (editing) {
    document.activeElement.blur(); // tapping away saves the name
    return;
  }
  e.preventDefault();
  start();
  courtEl.setPointerCapture(e.pointerId);
  const { x, y } = courtPosition(e);
  const side = x < COURT.w / 2 ? 'left' : 'right';
  drags.set(e.pointerId, side);
  paddles[side].target = y;
});
courtEl.addEventListener('pointermove', (e) => {
  const side = drags.get(e.pointerId);
  if (side !== undefined) paddles[side].target = courtPosition(e).y;
});
courtEl.addEventListener('pointerup', endDrag);
courtEl.addEventListener('pointercancel', endDrag);

// --- Input: click a name to change it ---

/**
 * Wires one scoreboard name to its text box. Enter or leaving the box saves,
 * Escape cancels, and a blank name keeps the old one.
 * @param {Side} side Player side.
 */
function setUpNameEditor(side) {
  const suffix = side === 'left' ? 'Left' : 'Right';
  const button = document.getElementById(`name${suffix}`);
  const input = document.getElementById(`input${suffix}`);

  button.addEventListener('click', () => {
    editing = true;
    keys.clear();
    input.value = names[side];
    button.hidden = true;
    input.hidden = false;
    input.focus();
    input.select();
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape') input.value = '';
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      input.blur();
    }
  });
  input.addEventListener('blur', () => {
    names[side] = input.value.trim() || names[side];
    button.textContent = names[side];
    input.hidden = true;
    button.hidden = false;
    editing = false;
    if (phase === 'idle') showHelp();
  });
}
SIDES.forEach(setUpNameEditor);

// --- Input: on-screen buttons (hold to move) ---
touchControls.querySelectorAll('.pad-btn').forEach((btn) => {
  const key = btn.dataset.paddle + (btn.dataset.dir === '-1' ? 'Up' : 'Down');
  const release = () => { held[key] = false; };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    held[key] = true;
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(type, release);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});
document.body.classList.toggle('touch', isTouch);

// --- Boot ---
updateScore();
loadBanter();
new Phaser.Game({
  type: Phaser.AUTO,
  parent: courtEl,
  width: COURT.w,
  height: COURT.h,
  backgroundColor: '#000000',
  pixelArt: true,
  banner: false,
  audio: { noAudio: true },
  input: { keyboard: false, mouse: false, touch: false }, // handled above, shared with the buttons
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: CourtScene,
});
