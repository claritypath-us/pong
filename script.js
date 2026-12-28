'use strict';

// --- DOM ---
const canvas = document.getElementById('pongCanvas');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const overlay = document.getElementById('overlay');
const touchControls = document.getElementById('touchControls');

// --- Logical court (rendering is scaled to fit the screen) ---
const COURT = { w: 800, h: 600 };
const PADDLE = { w: 12, h: 100, margin: 16, speed: 480 }; // px/sec
const BALL = { r: 8, speed: 340, maxSpeed: 700, spin: 0.35 };
const WIN_SCORE = 7;

// --- State ---
let scale = 1;
let phase = 'idle'; // idle | playing | over
const score = { left: 0, right: 0 };
const paddles = {
  left:  { y: (COURT.h - PADDLE.h) / 2, target: null },
  right: { y: (COURT.h - PADDLE.h) / 2, target: null },
};
const ball = { x: COURT.w / 2, y: COURT.h / 2, dx: 0, dy: 0 };
const keys = new Set();
const held = { leftUp: false, leftDown: false, rightUp: false, rightDown: false };
const drags = new Map(); // pointerId -> paddle side

// --- Sizing: fit the stage, crisp on high-DPI ---
function resize() {
  const stage = document.getElementById('stage');
  const dpr = window.devicePixelRatio || 1;
  const availW = stage.clientWidth;
  const availH = stage.clientHeight;
  scale = Math.min(availW / COURT.w, availH / COURT.h);
  const cssW = Math.max(1, Math.floor(COURT.w * scale));
  const cssH = Math.max(1, Math.floor(COURT.h * scale));
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', resize);

// --- Game flow ---
function serve(dir) {
  ball.x = COURT.w / 2;
  ball.y = COURT.h / 2;
  const angle = (Math.random() * 0.5 - 0.25) * Math.PI; // -45deg..45deg
  ball.dx = Math.cos(angle) * BALL.speed * dir;
  ball.dy = Math.sin(angle) * BALL.speed;
}

function resetMatch(firstDir) {
  score.left = 0;
  score.right = 0;
  updateScore();
  paddles.left.y = (COURT.h - PADDLE.h) / 2;
  paddles.right.y = (COURT.h - PADDLE.h) / 2;
  serve(firstDir || (Math.random() < 0.5 ? 1 : -1));
}

function updateScore() {
  scoreEl.textContent = score.left + ' \u2013 ' + score.right;
}

function showOverlay(text) {
  overlay.textContent = text;
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay.classList.add('hidden');
}

function start() {
  if (phase === 'over' || phase === 'idle') {
    resetMatch();
    phase = 'playing';
    hideOverlay();
  }
}

function point(winner) {
  score[winner] += 1;
  updateScore();
  if (score[winner] >= WIN_SCORE) {
    phase = 'over';
    showOverlay((winner === 'left' ? 'Left' : 'Right') + ' wins! Tap to play again');
  } else {
    // Ball travels toward the player who conceded the point.
    serve(winner === 'left' ? 1 : -1);
  }
}

// --- Physics ---
function clampPaddle(p) {
  const target = Math.max(0, Math.min(COURT.h - PADDLE.h, p.y));
  p.y = target;
}

function hitPaddle(side) {
  const p = paddles[side];
  const edgeX = side === 'left' ? PADDLE.margin + PADDLE.w : COURT.w - PADDLE.margin - PADDLE.w;
  const withinX = side === 'left'
    ? ball.x - BALL.r <= edgeX && ball.dx < 0
    : ball.x + BALL.r >= edgeX && ball.dx > 0;
  if (!withinX) return false;
  // Extend the paddle span by the ball radius so glancing hits count.
  if (ball.y < p.y - BALL.r || ball.y > p.y + PADDLE.h + BALL.r) return false;

  const speed = Math.min(Math.hypot(ball.dx, ball.dy) * 1.04, BALL.maxSpeed);
  const rel = ((ball.y - (p.y + PADDLE.h / 2)) / (PADDLE.h / 2)); // -1..1
  const angle = rel * (Math.PI / 4) * BALL.spin * 2; // up to ~45deg at the edges
  const dir = side === 'left' ? 1 : -1;
  ball.dx = Math.cos(angle) * speed * dir;
  ball.dy = Math.sin(angle) * speed;
  // Push the ball out of the paddle so it can't re-trigger.
  ball.x = side === 'left' ? edgeX + BALL.r : edgeX - BALL.r;
  return true;
}

function update(dt) {
  // Keyboard / on-screen buttons
  const move = (side, up, down) => {
    const p = paddles[side];
    if (p.target !== null) return; // touch drag wins
    if (up) p.y -= PADDLE.speed * dt;
    if (down) p.y += PADDLE.speed * dt;
    clampPaddle(p);
  };
  move('left', keys.has('w') || held.leftUp, keys.has('s') || held.leftDown);
  move('right', keys.has('ArrowUp') || held.rightUp, keys.has('ArrowDown') || held.rightDown);
  // Drag targets snap the paddle to the finger.
  for (const side of ['left', 'right']) {
    const p = paddles[side];
    if (p.target !== null) {
      p.y = p.target - PADDLE.h / 2;
      clampPaddle(p);
    }
  }

  if (phase !== 'playing') return;

  ball.x += ball.dx * dt;
  ball.y += ball.dy * dt;

  // Walls: bounce and clamp back inside the court.
  if (ball.y - BALL.r < 0) { ball.y = BALL.r; ball.dy = Math.abs(ball.dy); }
  else if (ball.y + BALL.r > COURT.h) { ball.y = COURT.h - BALL.r; ball.dy = -Math.abs(ball.dy); }

  hitPaddle('left');
  hitPaddle('right');

  if (ball.x + BALL.r < 0) point('right');
  else if (ball.x - BALL.r > COURT.w) point('left');
}

// --- Rendering ---
function draw() {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, COURT.w, COURT.h);

  // Center line
  ctx.fillStyle = '#fff';
  for (let y = 10; y < COURT.h; y += 40) {
    ctx.fillRect(COURT.w / 2 - 2, y, 4, 20);
  }

  // Paddles
  ctx.fillRect(PADDLE.margin, paddles.left.y, PADDLE.w, PADDLE.h);
  ctx.fillRect(COURT.w - PADDLE.margin - PADDLE.w, paddles.right.y, PADDLE.w, PADDLE.h);

  // Ball
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, BALL.r, 0, Math.PI * 2);
  ctx.fill();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

// --- Input: keyboard ---
window.addEventListener('keydown', (e) => {
  if ([' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
  if (e.key === ' ') { start(); return; }
  keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
});

// --- Input: touch drag on each half of the court ---
function sideFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  return (e.clientX - rect.left) < rect.width / 2 ? 'left' : 'right';
}
function targetFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  return (e.clientY - rect.top) / Math.max(rect.height, 1) * COURT.h;
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  start();
  canvas.setPointerCapture(e.pointerId);
  const side = sideFromEvent(e);
  drags.set(e.pointerId, side);
  paddles[side].target = targetFromEvent(e);
});
canvas.addEventListener('pointermove', (e) => {
  const side = drags.get(e.pointerId);
  if (side !== undefined) {
    e.preventDefault();
    paddles[side].target = targetFromEvent(e);
  }
});
function endDrag(e) {
  const side = drags.get(e.pointerId);
  if (side !== undefined) {
    paddles[side].target = null;
    drags.delete(e.pointerId);
  }
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// --- Input: on-screen buttons (hold to move) ---
touchControls.querySelectorAll('.pad-btn').forEach((btn) => {
  const key = btn.dataset.paddle + (btn.dataset.dir === '-1' ? 'Up' : 'Down');
  const on = (e) => { e.preventDefault(); held[key] = true; };
  const off = () => { held[key] = false; };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});
if (window.matchMedia('(pointer: coarse)').matches) {
  touchControls.classList.add('active');
}

// --- Boot ---
resize();
resetMatch();
phase = 'idle';
showOverlay(
  window.matchMedia('(pointer: coarse)').matches
    ? 'Drag left/right half to move that paddle. Tap to start.'
    : 'W/S = left paddle, \u2191/\u2193 = right paddle. Space to start.'
);
requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
