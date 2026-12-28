/**
 * Online play: the connection to the room server and the "Play online" dialog.
 * Knows nothing about the ball or Phaser; script.js supplies the handlers.
 */
import { newCode, parseCode } from './protocol.js';

/** @typedef {import('./scoring.js').Side} Side */

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
const SERVER = isLocal ? 'ws://127.0.0.1:8787' : 'wss://pong-rooms.info-claritypath.workers.dev';
const PADDLE_INTERVAL = 50; // ms between paddle updates
const PING_INTERVAL = 30000; // ms; keeps quiet connections from being dropped

const REFUSALS = {
  'no-game': 'No game with that code. Ask for a new link.',
  full: 'That game already has two players.',
};

const dialog = document.getElementById('onlineDialog');
const choose = document.getElementById('onlineChoose');
const waiting = document.getElementById('onlineWaiting');
const codeInput = document.getElementById('codeInput');
const codeEl = document.getElementById('gameCode');
const errorEl = document.getElementById('onlineError');
const shareButton = document.getElementById('shareLink');
const onlineButton = document.getElementById('onlineButton');

/** @type {WebSocket | null} */
let socket = null;
let pingTimer = 0;
let lastPaddle = { y: -1, at: 0 };

/** Live connection details; side is null when playing on one device. */
export const online = {
  /** @type {Side | null} */
  side: null,
  peerHere: false,
  code: '',
};

/**
 * Tells whether the dialog has the keyboard.
 * @returns {boolean} True while it is open.
 */
export const dialogOpen = () => dialog.open;

/**
 * Sends a message to the room.
 * @param {import('./protocol.js').PlayerMessage} message Message.
 */
export function send(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

/**
 * Reports the local paddle, skipping repeats and limiting the rate.
 * @param {number} y Paddle top.
 */
export function sendPaddle(y) {
  const now = performance.now();
  if (y === lastPaddle.y || now - lastPaddle.at < PADDLE_INTERVAL) return;
  lastPaddle = { y, at: now };
  send({ t: 'paddle', y: Math.round(y * 10) / 10 });
}

/**
 * Shows the dialog on one of its two pages.
 * @param {'choose' | 'waiting'} page Page to show.
 * @param {string} [error] Problem to report.
 */
function openDialog(page, error = '') {
  choose.hidden = page !== 'choose';
  waiting.hidden = page !== 'waiting';
  errorEl.textContent = error;
  if (!dialog.open) dialog.showModal();
}

/** Forgets the connection and its page state. */
function reset() {
  clearInterval(pingTimer);
  socket = null;
  online.side = null;
  online.peerHere = false;
  onlineButton.textContent = 'Play online';
  document.body.classList.remove('online-left', 'online-right');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}

/**
 * Connects the dialog and the game.
 * @param {object} handlers Game callbacks.
 * @param {() => void} handlers.onJoined Seated in a room.
 * @param {(message: object) => void} handlers.onMessage Any later room message.
 * @param {(wasPlaying: boolean) => void} handlers.onLeft Back to one device; wasPlaying if a game was cut short by the connection or the host.
 */
export function setUpOnline({ onJoined, onMessage, onLeft }) {
  /**
   * Hangs up and returns to one-device play.
   * @param {boolean} dropped True if the player did not choose this.
   */
  const leave = (dropped) => {
    const old = socket;
    const wasOnline = online.side !== null;
    reset();
    old?.close();
    if (wasOnline) onLeft(dropped);
  };

  /**
   * Opens a room connection.
   * @param {'host' | 'guest'} role Create or join.
   * @param {string} roomCode Game code.
   */
  const connect = (role, roomCode) => {
    leave(false);
    online.code = roomCode;
    const ws = new WebSocket(`${SERVER}/${roomCode}?role=${role}`);
    let refused = false;
    socket = ws;
    lastPaddle = { y: -1, at: 0 };
    errorEl.textContent = 'Connecting\u2026';
    pingTimer = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), PING_INTERVAL);

    ws.addEventListener('message', (e) => {
      if (socket !== ws || e.data === 'pong') return;
      const message = JSON.parse(e.data);
      if (message.t === 'refused') {
        refused = true;
        reset();
        if (message.reason === 'taken') connect('host', newCode());
        else openDialog('choose', REFUSALS[message.reason]);
        return;
      }
      if (message.t === 'joined') {
        online.side = message.side;
        onlineButton.textContent = 'Leave game';
        document.body.classList.add(`online-${message.side}`);
        codeEl.textContent = roomCode;
        errorEl.textContent = '';
        if (role === 'host') openDialog('waiting');
        else history.replaceState(null, '', `#${roomCode}`); // so a refresh rejoins
        onJoined();
        return;
      }
      if (message.t === 'peer') {
        online.peerHere = message.here;
        if (message.here) dialog.close();
        lastPaddle = { y: -1, at: 0 }; // so a newcomer learns where the paddle is
      }
      onMessage(message);
    });
    ws.addEventListener('close', () => {
      if (socket !== ws || refused) return;
      const neverJoined = online.side === null;
      leave(true);
      if (neverJoined) openDialog('choose', 'Could not reach the game server. Try again.');
    });
  };

  /** Joins the game named in the page address, if any. */
  const joinFromLink = () => {
    const linked = parseCode(location.hash);
    if (linked) connect('guest', linked);
  };

  onlineButton.addEventListener('click', () => {
    if (online.side !== null) leave(false);
    else openDialog('choose');
    onlineButton.blur();
  });
  document.getElementById('createGame').addEventListener('click', () => connect('host', newCode()));
  document.getElementById('joinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const typed = parseCode(codeInput.value);
    if (!typed) {
      errorEl.textContent = 'Codes are 5 letters, like KTBXW.';
      return;
    }
    dialog.close();
    connect('guest', typed);
  });
  document.getElementById('closeOnline').addEventListener('click', () => dialog.close());

  shareButton.addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}#${online.code}`;
    const label = shareButton.textContent;
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'PICKLEPONG', text: 'Play me at PICKLEPONG!', url });
      } else {
        await navigator.clipboard.writeText(url);
        shareButton.textContent = 'Link copied!';
        setTimeout(() => { shareButton.textContent = label; }, 1500);
      }
    } catch (error) {
      if (error.name !== 'AbortError') window.prompt('Copy this link:', url);
    }
  });

  window.addEventListener('hashchange', joinFromLink);
  joinFromLink();
}
