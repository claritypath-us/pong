/**
 * PONG rooms: one Durable Object per game code, holding two WebSockets.
 *
 * Each browser judges only its own paddle and reports hits and misses. The room
 * relays them, and owns what both players must agree on: serves and the score.
 */
import { DurableObject } from 'cloudflare:workers';
import { cleanMessage, parseCode } from '../../protocol.js';
import { awardPoint, newScore, opponent } from '../../tennis.js';

/** Messages one player may send per second; the game needs about 25. */
const MAX_PER_SECOND = 80;

/**
 * @typedef {import('../../tennis.js').Side} Side
 * @typedef {{phase: 'idle' | 'playing' | 'over', score: import('../../tennis.js').Score, rally: number}} RoomState
 */

/**
 * Rolls the random parts of a rally, so both screens show the same thing.
 * @returns {{angle: number, roll: number}} Serve angle (up to 45 degrees) and trash talk roll.
 */
const dice = () => ({ angle: (Math.random() * 0.5 - 0.25) * Math.PI, roll: Math.random() });

/** One game between a host (left) and a guest (right). */
export class Room extends DurableObject {
  /**
   * Restores the score, since idle rooms are evicted from memory.
   * @param {DurableObjectState} ctx Durable Object context.
   * @param {object} env Bindings.
   */
  constructor(ctx, env) {
    super(ctx, env);
    /** @type {RoomState} */
    this.state = { phase: 'idle', score: newScore(), rally: 0 };
    /** @type {Map<WebSocket, {second: number, count: number}>} */
    this.rates = new Map();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      this.state = (await ctx.storage.get('state')) ?? this.state;
    });
  }

  /**
   * Finds a connected player.
   * @param {Side} side Side to look up.
   * @returns {WebSocket | undefined} Their open socket.
   */
  player(side) {
    return this.ctx.getWebSockets(side).find((ws) => ws.readyState === WebSocket.OPEN);
  }

  /**
   * Sends a message to one player, if connected.
   * @param {Side} side Recipient.
   * @param {object} message Message.
   */
  send(side, message) {
    this.player(side)?.send(JSON.stringify(message));
  }

  /**
   * Sends a message to both players.
   * @param {object} message Message.
   */
  broadcast(message) {
    this.send('left', message);
    this.send('right', message);
  }

  /**
   * Changes and saves the room state.
   * @param {Partial<RoomState>} change Fields to replace.
   */
  async update(change) {
    this.state = { ...this.state, ...change };
    await this.ctx.storage.put('state', this.state);
  }

  /**
   * Seats a player, or explains why not and hangs up.
   * @param {Request} request WebSocket upgrade with ?role=host or ?role=guest.
   * @returns {Promise<Response>} Upgrade response.
   */
  async fetch(request) {
    const side = new URL(request.url).searchParams.get('role') === 'host' ? 'left' : 'right';
    const { 0: client, 1: server } = new WebSocketPair();
    const refusal = side === 'left'
      ? (this.player('left') || this.player('right')) && 'taken'
      : !this.player('left') ? 'no-game' : this.player('right') && 'full';
    if (refusal) {
      server.accept();
      server.send(JSON.stringify({ t: 'refused', reason: refusal }));
      server.close(1000, refusal);
      return new Response(null, { status: 101, webSocket: client });
    }
    this.ctx.acceptWebSocket(server, [side]);
    await this.update({ phase: 'idle', score: newScore() });
    server.send(JSON.stringify({ t: 'joined', side }));
    if (side === 'right') this.broadcast({ t: 'peer', here: true });
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Counts messages and spots a flood.
   * @param {WebSocket} ws Sender.
   * @returns {boolean} True if the sender is over the limit.
   */
  flooding(ws) {
    const second = Math.floor(Date.now() / 1000);
    const rate = this.rates.get(ws);
    if (rate?.second !== second) {
      this.rates.set(ws, { second, count: 1 });
      return false;
    }
    rate.count += 1;
    return rate.count > MAX_PER_SECOND;
  }

  /**
   * Handles one player message.
   * @param {WebSocket} ws Sender.
   * @param {string | ArrayBuffer} raw Data.
   */
  async webSocketMessage(ws, raw) {
    if (this.flooding(ws)) {
      ws.close(1008, 'too many messages');
      return;
    }
    const message = cleanMessage(raw);
    if (!message) return;
    /** @type {[Side]} */
    const [side] = this.ctx.getTags(ws);
    const other = opponent(side);
    const { phase, rally, score } = this.state;

    if (message.t === 'name' || message.t === 'paddle') {
      this.send(other, message);
    } else if (message.t === 'start') {
      if (phase === 'playing' || !this.player(other)) return;
      await this.update({ phase: 'playing', score: newScore(), rally: rally + 1 });
      this.broadcast({ t: 'start', rally: rally + 1, dir: Math.random() < 0.5 ? 1 : -1, ...dice() });
    } else if (phase === 'playing' && message.rally === rally) {
      if (message.t !== 'miss') {
        this.send(other, message);
        return;
      }
      const won = awardPoint(score, other);
      await this.update({ phase: won === 'match' ? 'over' : 'playing', score, rally: rally + 1 });
      this.broadcast({ t: 'point', winner: other, won, score, rally: rally + 1, ...dice() });
    }
  }

  /**
   * Tells the other player when someone leaves. The game ends with its host.
   * @param {WebSocket} ws Socket that closed.
   */
  async webSocketClose(ws) {
    this.rates.delete(ws);
    /** @type {[Side]} */
    const [side] = this.ctx.getTags(ws);
    if (this.player(side)) return; // already replaced by a new connection
    this.send(opponent(side), { t: 'peer', here: false });
    if (side === 'left') {
      this.player('right')?.close(1000, 'host left');
      await this.ctx.storage.deleteAll();
    } else {
      await this.update({ phase: 'idle', score: newScore() });
    }
  }

  /**
   * Treats a broken connection as leaving.
   * @param {WebSocket} ws Socket that failed.
   */
  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}

export default {
  /**
   * Routes wss://.../CODE?role=host|guest to that code's room.
   * @param {Request} request Incoming request.
   * @param {{ROOMS: DurableObjectNamespace, LIMITER: RateLimit, ALLOWED_ORIGINS: string}} env Bindings.
   * @returns {Promise<Response>} Upgrade, or a plain error.
   */
  async fetch(request, env) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('PONG rooms. Play at https://claritypath.us/pong/', { status: 426 });
    }
    if (!env.ALLOWED_ORIGINS.split(',').includes(request.headers.get('Origin'))) {
      return new Response('Origin not allowed', { status: 403 });
    }
    const code = parseCode(new URL(request.url).pathname.slice(1));
    if (!code) return new Response('Bad game code', { status: 404 });
    const { success } = await env.LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'local' });
    if (!success) return new Response('Too many attempts', { status: 429 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  },
};
