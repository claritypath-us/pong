/**
 * PICKLEPONG: Phaser scene, input and scoreboard. Scoring rules live in
 * scoring.js, the online connection in online.js, music and effects in sound.js.
 */
import { fillNames, noBanter, parseBanter, pickLine } from './banter.js';
import { dialogOpen, online, send, sendPaddle, setUpOnline } from './online.js';
import { KIDS } from './protocol.js';
import { awardPoint, callScore, newScore, opponent, pointLabel } from './scoring.js';
import { isOn, playSound, toggle, unlockSound } from './sound.js';

/** @typedef {import('./scoring.js').Side} Side */
/** @typedef {import('./protocol.js').Kid} Kid */

const Phaser = window.Phaser;

// --- Logical court (Phaser scales it to fit the screen) ---
const COURT = { w: 800, h: 600 };
const PADDLE = { w: 28, h: 116, margin: 62, speed: 480 }; // px/sec; margin leaves room for the child
const BALL = { r: 8, speed: 340, maxSpeed: 700, spin: 0.35 };
const VERSION = new URL(import.meta.url).search; // "?v=..." from index.html, passed on to the art
const PIXEL = 2; // screen size of one art pixel
const SERVE_DELAY = 2.4; // seconds between points, long enough for both players to talk
const FIRST_SERVE_DELAY = 0.4; // seconds, so the tap that starts a match does not also serve
const SERVE_AIM = Math.PI / 5; // steepest serve, from a paddle moving at full speed
const REPLY_DELAY = 1200; // ms before the loser answers back
/** @type {Side[]} */
const SIDES = ['left', 'right'];

// Child placement relative to the paddle, and LPC walk-sheet layout (9 frames per row).
const CHILD = { x: 42, dy: -16, moveThreshold: 0.5 };
const ROW = { left: 9, front: 18, right: 27 };

// --- DOM ---
const courtEl = document.getElementById('court');
const hud = document.getElementById('hud');
const overlay = document.getElementById('overlay');
const bubbles = { left: document.getElementById('bubbleLeft'), right: document.getElementById('bubbleRight') };
const splash = document.getElementById('splash');
const splashButton = document.getElementById('splashButton');
const serveButton = document.getElementById('serveButton');
const soundButton = document.getElementById('soundButton');
const musicButton = document.getElementById('musicButton');
const touchControls = document.getElementById('touchControls');
const isTouch = window.matchMedia('(pointer: coarse)').matches;

// --- State ---
/** @type {'loading' | 'idle' | 'serving' | 'playing' | 'waiting' | 'over'} */
let phase = 'loading';
let score = newScore();
/** Who plays each side; click the picture on the scoreboard to change it. @type {Record<Side, Kid>} */
const kids = { left: 'girl', right: 'boy' };
/** Player names as chosen; click one on the scoreboard to change it. Show them with nameOf. */
const names = { left: 'GIRL', right: 'BOY' };
/** True while a name is being typed; the rally waits. */
let editing = false;
/** @type {import('./banter.js').Banter} */
let banter = noBanter();
/** The last taunt and reply, so neither is repeated straight away. */
let lastTaunt;
let lastReply;
let replyTimer = 0;
/** Who holds the ball. @type {Side} */
let server = 'left';
let serveTimer = 0;
/** Online only: the server's rally number, and where the opponent's paddle is heading. */
let rally = 0;
let remoteY = 0;
/** Online only: the defender let the ball by; and how long we have waited to hear. */
let ballPassed = false;
let waitTime = 0;
/** Hits and points waiting for the scene to animate and sound. */
const events = [];
const paddles = {
  left: { y: (COURT.h - PADDLE.h) / 2, target: null, speed: 0 },
  right: { y: (COURT.h - PADDLE.h) / 2, target: null, speed: 0 },
};
const ball = { x: COURT.w / 2, y: COURT.h / 2, dx: 0, dy: 0 };
const keys = new Set();
const held = { leftUp: false, leftDown: false, rightUp: false, rightDown: false };
const drags = new Map(); // pointerId -> paddle side

/** Draws the court, paddles, ball and children, and runs the game loop. */
class CourtScene extends Phaser.Scene {
  /** Queues the baked LPC art. */
  preload() {
    for (const name of ['court', 'ball', 'paddle']) this.load.image(name, `assets/${name}.png${VERSION}`);
    for (const name of KIDS) {
      this.load.spritesheet(name, `assets/${name}.png${VERSION}`, { frameWidth: 64, frameHeight: 64 });
    }
  }

  /** Creates sprites and animations, then opens the title screen. */
  create() {
    this.add.image(0, 0, 'court').setOrigin(0).setScale(PIXEL);
    for (const name of KIDS) {
      for (const side of SIDES) {
        const row = side === 'left' ? ROW.right : ROW.left; // facing the net
        this.anims.create({
          key: `${name}-walk-${side}`,
          frames: this.anims.generateFrameNumbers(name, { start: row + 1, end: row + 8 }),
          frameRate: 14,
          repeat: -1,
        });
      }
    }
    this.kidSprites = {
      left: this.add.sprite(CHILD.x, 0, kids.left, ROW.right).setScale(PIXEL),
      right: this.add.sprite(COURT.w - CHILD.x, 0, kids.right, ROW.left).setScale(PIXEL),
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
    splashButton.textContent = isTouch ? 'Tap to play' : 'Press any key';
    splashButton.disabled = false;
  }

  /**
   * Advances the game by one frame.
   * @param {number} _time Clock, unused.
   * @param {number} delta Milliseconds since the last frame.
   */
  update(_time, delta) {
    const ms = Math.min(delta, 1000 / 30);
    step(ms / 1000);
    for (const event of events.splice(0)) {
      if (event.hit) {
        this.swing(event.hit);
        playSound('hit');
      } else {
        this.celebrate(event.point);
        playSound(phase === 'over' ? 'match' : 'point');
      }
    }

    for (const side of SIDES) this.drawSide(side);
    placeBubbles();
    this.ballSprite.setPosition(ball.x, ball.y);
    this.ballSprite.rotation += ball.dx * ms * 0.00002;
  }

  /**
   * Positions one paddle and picks the child's frame.
   * @param {Side} side Side to draw.
   */
  drawSide(side) {
    const forward = side === 'left' ? 1 : -1;
    const child = this.kidSprites[side];
    const pose = this.pose[side];
    const y = paddles[side].y;
    const moving = Math.abs(y - this.lastY[side]) > CHILD.moveThreshold;
    this.lastY[side] = y;

    this.paddleSprites[side].y = y;
    child.x = (side === 'left' ? CHILD.x : COURT.w - CHILD.x) + pose.lunge * forward;
    child.y = y + PADDLE.h / 2 + CHILD.dy - pose.hop;

    if (moving) {
      child.play(`${kids[side]}-walk-${side}`, true);
    } else {
      child.stop();
      // Face the player between matches, the opponent during one.
      const resting = phase === 'idle' || phase === 'over';
      child.setTexture(kids[side], resting ? ROW.front : side === 'left' ? ROW.right : ROW.left);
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
  if (online.side) {
    const go = isTouch ? 'Tap' : 'Press Space';
    const how = isTouch ? 'Drag' : 'Use W/S or \u2191/\u2193';
    showOverlay(online.peerHere
      ? `Playing ${nameOf(opponent(online.side))}. ${how} to move. ${go} to start.`
      : `Waiting for the other player. Game code: ${online.code}`);
    return;
  }
  showOverlay(isTouch
    ? 'Drag left/right half to move that paddle. Tap a picture up top to switch girl/boy. Tap here to start.'
    : `W/S = ${nameOf('left')}, \u2191/\u2193 = ${nameOf('right')}. Click a picture up top to switch girl/boy. Space to start.`);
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
 * Has the winner say a line and the loser answer back.
 * @param {Side} winner Side that won.
 * @param {'point' | 'match'} won What was won.
 * @param {number} roll Random number, 0 to 1; shared online so both see the same lines.
 */
function trashTalk(winner, won, roll) {
  const loser = opponent(winner);
  lastTaunt = pickLine(banter[won], lastTaunt, () => roll);
  lastReply = pickLine(banter[`${won}_reply`], lastReply, () => (roll * 997) % 1);
  const taunt = lastTaunt;
  const reply = lastReply;
  hideBubbles();
  if (taunt !== undefined) say(winner, fillNames(taunt, nameOf(winner), nameOf(loser)));
  if (reply !== undefined) {
    replyTimer = setTimeout(() => say(loser, fillNames(reply, nameOf(winner), nameOf(loser))), REPLY_DELAY);
  }
}

/**
 * Opens a speech bubble; it stays until the next serve.
 * @param {Side} side Who is talking.
 * @param {string} line What they say.
 */
function say(side, line) {
  bubbles[side].textContent = line;
  bubbles[side].classList.remove('hidden');
  placeBubbles();
  playSound('talk');
}

/** Hides both speech bubbles and cancels a pending reply. */
function hideBubbles() {
  clearTimeout(replyTimer);
  for (const side of SIDES) bubbles[side].classList.add('hidden');
}

/** Keeps each bubble level with its talker, clear of the score call and the serve button. */
function placeBubbles() {
  for (const side of SIDES) {
    const y = ((paddles[side].y + PADDLE.h / 2) / COURT.h) * 100;
    bubbles[side].style.top = `${Math.max(40, Math.min(64, y))}%`;
  }
}

// --- Game flow ---

/**
 * Hands the ball to a player, who may serve once the delay is over.
 * @param {Side} side Server.
 * @param {number} delay Seconds.
 */
function queueServe(side, delay) {
  server = side;
  ball.dx = 0;
  ball.dy = 0;
  ballPassed = false;
  waitTime = 0;
  serveTimer = delay;
  serveButton.classList.add('hidden');
  phase = 'serving';
  holdBall();
}

/** Keeps the ball on the server's paddle. */
function holdBall() {
  ball.x = contactX(server);
  ball.y = paddles[server].y + PADDLE.h / 2;
}

/**
 * Tells whether the player at this device may serve now.
 * @returns {boolean} True if a serve would count.
 */
function canServe() {
  return phase === 'serving' && serveTimer <= 0 && (!online.side || online.side === server);
}

/** Asks for the serve, on the call and with the button. */
function promptServe() {
  const mine = canServe();
  const who = online.side && mine ? 'Your serve' : `${nameOf(server)} to serve`;
  const how = isTouch ? 'tap SERVE' : 'press Space';
  showOverlay(`${callScore(score)}. ${who}${mine ? `: ${how}` : ''}`);
  serveButton.classList.toggle('right', server === 'right');
  serveButton.classList.toggle('hidden', !mine);
}

/** Serves, if it is this device's turn. A moving paddle aims the ball the way it is going. */
function serve() {
  if (!canServe()) return;
  const aim = Math.max(-1, Math.min(1, paddles[server].speed / PADDLE.speed));
  const angle = aim * SERVE_AIM + (Math.random() - 0.5) * 0.2;
  ball.dx = Math.cos(angle) * BALL.speed * (server === 'left' ? 1 : -1);
  ball.dy = Math.sin(angle) * BALL.speed;
  // To the other browser a serve is simply the first hit of the rally.
  if (online.side) send({ t: 'hit', rally, x: ball.x, y: ball.y, dx: ball.dx, dy: ball.dy });
  events.push({ hit: server });
  beginRally();
}

/** Clears the court of messages once the ball is in play. */
function beginRally() {
  phase = 'playing';
  serveButton.classList.add('hidden');
  hideOverlay();
  hideBubbles();
}

/** Starts a match from the title or game-over screen, or asks the server to. */
function start() {
  if (phase !== 'idle' && phase !== 'over') return;
  if (online.side) send({ t: 'start' });
  else beginMatch(Math.random() < 0.5 ? 'left' : 'right');
}

/**
 * Resets everything and queues the first serve.
 * @param {Side} first Side that serves first.
 */
function beginMatch(first) {
  score = newScore();
  lastTaunt = undefined; // keeps both screens picking the same lines online
  lastReply = undefined;
  hideBubbles();
  updateScore();
  centrePaddles();
  queueServe(first, FIRST_SERVE_DELAY);
  showOverlay(callScore(score));
}

/**
 * Announces a scored rally and hands the winner the next serve.
 * @param {Side} winner Side that won the rally.
 * @param {'point' | 'match'} won What it won them.
 * @param {number} roll Trash talk roll, 0 to 1.
 */
function finishRally(winner, won, roll) {
  updateScore();
  queueServe(winner, SERVE_DELAY);
  if (won === 'match') {
    phase = 'over';
    showOverlay(`${nameOf(winner)} wins! ${callScore(score)}. ${isTouch ? 'Tap' : 'Press Space'} to play again`);
  } else {
    showOverlay(callScore(score));
  }
  trashTalk(winner, won, roll);
  events.push({ point: winner });
}

// --- Online play ---

/** Tells the other browser our name and whether we are a girl or a boy. */
function introduce() {
  send({ t: 'name', name: names[online.side], kid: kids[online.side] });
}

/** Enters a room: back to the title screen, with our name on its way. */
function onJoined() {
  toTitle();
  introduce();
}

/**
 * Leaves a room.
 * @param {boolean} dropped True if the host or the connection went away.
 */
function onLeft(dropped) {
  toTitle();
  if (dropped) showOverlay('Disconnected from the online game. Now playing on this device.');
}

/** Puts both paddles in the middle. */
function centrePaddles() {
  remoteY = (COURT.h - PADDLE.h) / 2;
  for (const side of SIDES) paddles[side].y = remoteY;
}

/** Stops play and shows the title screen. */
function toTitle() {
  centrePaddles();
  queueServe('left', 0);
  phase = 'idle';
  score = newScore();
  updateScore();
  hideBubbles();
  events.length = 0;
  showHelp();
}

/**
 * Applies a message from the room.
 * @param {object} message Room message, already checked by the server.
 */
function onMessage(message) {
  const other = opponent(online.side);
  switch (message.t) {
    case 'peer':
      toTitle();
      if (message.here) introduce();
      else showOverlay(`${nameOf(other)} left. Game code: ${online.code}`);
      break;
    case 'name':
      setPlayer(other, message.name, message.kid);
      break;
    case 'paddle':
      remoteY = message.y;
      break;
    case 'start':
      rally = message.rally;
      beginMatch(message.server);
      break;
    case 'hit':
      Object.assign(ball, { x: message.x, y: message.y, dx: message.dx, dy: message.dy });
      ballPassed = false;
      waitTime = 0;
      beginRally(); // the first hit is the serve
      events.push({ hit: other });
      break;
    case 'pass':
      ballPassed = true;
      break;
    case 'point':
      rally = message.rally;
      score = message.score;
      finishRally(message.winner, message.won, message.roll);
      break;
  }
}

/**
 * Judges the ball online. Each browser decides only for its own paddle, so
 * your own hits never lag; at the far paddle the ball waits for the verdict.
 * @param {number} prevX Ball centre before this frame's move.
 * @param {number} prevY The same, vertically.
 * @param {number} dt Seconds.
 */
function judgeOnline(prevX, prevY, dt) {
  const mine = online.side;
  if (hitPaddle(mine, prevX)) {
    send({ t: 'hit', rally, x: ball.x, y: ball.y, dx: ball.dx, dy: ball.dy });
    events.push({ hit: mine });
    return;
  }
  const defender = ball.dx < 0 ? 'left' : 'right';
  const dir = defender === 'left' ? 1 : -1;
  if ((ball.x - contactX(defender)) * dir < 0 && !ballPassed) {
    if (defender === mine) {
      ballPassed = true;
      send({ t: 'pass', rally });
    } else {
      ball.x = contactX(defender);
      ball.y = prevY;
      waitTime += dt;
      if (waitTime > 3) showOverlay(`Waiting for ${nameOf(defender)}\u2026`);
    }
  }
  if (ball.x + BALL.r < 0 || ball.x - BALL.r > COURT.w) {
    if (defender === mine) send({ t: 'miss', rally });
    phase = 'waiting'; // for the server to award the point
  }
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
  const before = p.y;
  if (p.target !== null) {
    p.y = p.target - PADDLE.h / 2; // snap to the finger
  } else {
    p.y += (Number(down) - Number(up)) * PADDLE.speed * dt;
  }
  clampPaddle(p);
  // Smoothed, because finger positions arrive in uneven steps.
  if (dt > 0) p.speed += ((p.y - before) / dt - p.speed) * 0.4;
}

/**
 * Finds where the ball's centre is when it touches the front of a paddle.
 * @param {Side} side Paddle.
 * @returns {number} Horizontal position.
 */
function contactX(side) {
  const reach = PADDLE.margin + PADDLE.w + BALL.r;
  return side === 'left' ? reach : COURT.w - reach;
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
  const front = contactX(side);
  if (ball.dx * dir >= 0) return false;
  // Only a crossing counts: there is now room behind the paddle, and a ball there is already past.
  if ((prevX - front) * dir < 0 || (ball.x - front) * dir > 0) return false;
  // Extend the paddle span by the ball radius so glancing hits count.
  if (ball.y < p.y - BALL.r || ball.y > p.y + PADDLE.h + BALL.r) return false;

  const speed = Math.min(Math.hypot(ball.dx, ball.dy) * 1.04, BALL.maxSpeed);
  const rel = (ball.y - (p.y + PADDLE.h / 2)) / (PADDLE.h / 2); // -1..1
  const angle = rel * (Math.PI / 4) * BALL.spin * 2;
  ball.dx = Math.cos(angle) * speed * dir;
  ball.dy = Math.sin(angle) * speed;
  ball.x = front;
  return true;
}

/**
 * Advances the simulation.
 * @param {number} dt Seconds.
 */
function step(dt) {
  if (online.side) {
    // The rally cannot pause for one player, so keep going while they type.
    const p = paddles[online.side];
    movePaddle(online.side, keys.has('w') || keys.has('ArrowUp') || held.leftUp || held.rightUp,
      keys.has('s') || keys.has('ArrowDown') || held.leftDown || held.rightDown, dt);
    sendPaddle(p.y);
    const far = paddles[opponent(online.side)];
    far.y += (remoteY - far.y) * (1 - Math.exp(-dt * 20)); // glide between updates
    clampPaddle(far);
  } else {
    if (editing || dialogOpen()) return;
    movePaddle('left', keys.has('w') || held.leftUp, keys.has('s') || held.leftDown, dt);
    movePaddle('right', keys.has('ArrowUp') || held.rightUp, keys.has('ArrowDown') || held.rightDown, dt);
  }

  if (phase === 'serving' && serveTimer > 0) {
    serveTimer -= dt;
    if (serveTimer <= 0) promptServe();
  }
  if (phase === 'idle' || phase === 'serving' || phase === 'over') holdBall();
  if (phase !== 'playing') return;

  const prevX = ball.x;
  const prevY = ball.y;
  ball.x += ball.dx * dt;
  ball.y += ball.dy * dt;

  // Walls: bounce and clamp back inside the court.
  if (ball.y - BALL.r < 0) {
    ball.y = BALL.r;
    ball.dy = Math.abs(ball.dy);
    playSound('wall');
  } else if (ball.y + BALL.r > COURT.h) {
    ball.y = COURT.h - BALL.r;
    ball.dy = -Math.abs(ball.dy);
    playSound('wall');
  }

  if (online.side) {
    judgeOnline(prevX, prevY, dt);
    return;
  }
  for (const side of SIDES) {
    if (hitPaddle(side, prevX)) {
      events.push({ hit: side });
      return;
    }
  }
  const loser = ball.x + BALL.r < 0 ? 'left' : ball.x - BALL.r > COURT.w ? 'right' : null;
  if (!loser) return;
  const winner = opponent(loser);
  finishRally(winner, awardPoint(score, winner), Math.random());
}

// --- Splash screen ---

/** Leaves the splash screen. Waiting for this means a guest is never dropped into a game unseen. */
function enterGame() {
  if (splash.hidden || splashButton.disabled) return;
  splash.hidden = true;
  setUpOnline({ onJoined, onMessage, onLeft });
}
splash.addEventListener('click', enterGame);

// --- Sound ---

/** Labels both sound buttons. The music one is unavailable while everything is muted. */
function showSwitches() {
  soundButton.textContent = `Sound ${isOn('sound') ? 'on' : 'off'}`;
  musicButton.textContent = `Music ${isOn('sound') && isOn('music') ? 'on' : 'off'}`;
  musicButton.disabled = !isOn('sound');
}

/**
 * Flips one sound switch and relabels the buttons.
 * @param {import('./sound.js').Switch} name Which switch.
 */
function flip(name) {
  toggle(name);
  showSwitches();
}

for (const [button, name] of [[soundButton, 'sound'], [musicButton, 'music']]) {
  button.addEventListener('click', () => {
    flip(name);
    button.blur(); // so Space serves instead of pressing it again
  });
}
// Any of these may be the first gesture, or the one after a phone call silences us.
for (const type of ['click', 'pointerup', 'keydown']) window.addEventListener(type, unlockSound);

// --- Input: keyboard ---

/**
 * Normalises letter case so Caps Lock does not matter.
 * @param {KeyboardEvent} e Key event.
 * @returns {string} Key name.
 */
const keyName = (e) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; // a browser shortcut
  if (!splash.hidden) {
    e.preventDefault();
    if (!e.repeat) enterGame();
    return;
  }
  if (editing || dialogOpen()) return; // typing, not playing
  if ([' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
  if (e.key === ' ') {
    if (e.repeat) return;
    if (phase === 'serving') serve();
    else start();
  } else if (keyName(e) === 'm') {
    if (!e.repeat) flip('sound');
  } else {
    keys.add(keyName(e));
  }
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
  const side = online.side ?? (x < COURT.w / 2 ? 'left' : 'right');
  drags.set(e.pointerId, side);
  paddles[side].target = y;
});
courtEl.addEventListener('pointermove', (e) => {
  const side = drags.get(e.pointerId);
  if (side !== undefined) paddles[side].target = courtPosition(e).y;
});
courtEl.addEventListener('pointerup', endDrag);
courtEl.addEventListener('pointercancel', endDrag);

// --- Input: serve button ---
serveButton.addEventListener('pointerdown', (e) => {
  e.preventDefault(); // keep keyboard focus on the game
  serve();
});

// --- Input: click a name or picture to change it ---

/**
 * Gives the name to show for a player, numbered if both players have the same one.
 * @param {Side} side Player side.
 * @returns {string} For example "GIRL", or "GIRL 2" when two girls play.
 */
function nameOf(side) {
  if (names.left !== names.right) return names[side];
  return `${names[side]} ${side === 'left' ? 1 : 2}`;
}

/** Writes both names and pictures into the header. */
function showPlayers() {
  for (const side of SIDES) {
    const suffix = side === 'left' ? 'Left' : 'Right';
    document.getElementById(`name${suffix}`).textContent = nameOf(side);
    const picture = document.getElementById(`kid${suffix}`);
    picture.style.backgroundImage = `url("assets/${kids[side]}.png${VERSION}")`;
    picture.title = `Click to switch to a ${otherKid(kids[side])}`;
    picture.setAttribute('aria-label', `${nameOf(side)} is a ${kids[side]}. Switch to a ${otherKid(kids[side])}`);
  }
}

/**
 * Gives the other choice of child.
 * @param {Kid} kid Current choice.
 * @returns {Kid} The one it would switch to.
 */
function otherKid(kid) {
  return kid === 'girl' ? 'boy' : 'girl';
}

/**
 * Changes a player's name and child on the scoreboard.
 * @param {Side} side Player side.
 * @param {string} name New name.
 * @param {Kid} [kid] Girl or boy; unchanged if left out.
 */
function setPlayer(side, name, kid = kids[side]) {
  names[side] = name;
  kids[side] = kid;
  showPlayers();
  if (phase === 'idle') showHelp();
  else if (phase === 'serving' && serveTimer <= 0) promptServe();
}

/**
 * Wires one scoreboard picture to switch between girl and boy. A name that was
 * never changed follows along.
 * @param {Side} side Player side.
 */
function setUpKidPicker(side) {
  const button = document.getElementById(side === 'left' ? 'kidLeft' : 'kidRight');
  button.addEventListener('click', () => {
    button.blur(); // so Space serves instead of pressing it again
    if (online.side && online.side !== side) return; // theirs to change
    const kid = otherKid(kids[side]);
    const unnamed = names[side] === kids[side].toUpperCase();
    setPlayer(side, unnamed ? kid.toUpperCase() : names[side], kid);
    if (online.side === side) introduce();
  });
}
SIDES.forEach(setUpKidPicker);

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
    if (online.side && online.side !== side) return; // theirs to change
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
    input.hidden = true;
    button.hidden = false;
    editing = false;
    const typed = input.value.trim();
    if (!typed || typed === names[side]) return;
    setPlayer(side, typed);
    if (online.side === side) introduce();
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
showPlayers();
showSwitches();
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
