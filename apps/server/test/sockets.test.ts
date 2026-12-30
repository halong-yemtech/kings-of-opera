import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { SNAP_ACK, SNAP_SCORE, type ClientToServer, type RoomState, type Seated, type ServerToClient, type SimEvent, type Snapshot } from '@spotlight/shared';
import { createApp, type App } from '../src/app.ts';

let app: App;
let url: string;
const open: Socket[] = [];

beforeAll(async () => {
  app = createApp();
  await new Promise<void>((r) => app.http.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(app.http.address() as AddressInfo).port}`;
});
afterAll(async () => { open.forEach((s) => s.disconnect()); await app.close(); });

class Client {
  readonly s: Socket<ServerToClient, ClientToServer>;
  room!: RoomState;
  seat!: Seated;
  snaps: Snapshot[] = [];
  events: SimEvent[] = [];
  closed: string | null = null;
  constructor() {
    this.s = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    open.push(this.s as Socket);
    this.s.on('room:state', (r) => { this.room = r; });
    this.s.on('game:snapshot', (x) => { this.snaps.push(x); });
    this.s.on('game:events', (x) => { this.events.push(...x.ev); });
    this.s.on('room:closed', (x) => { this.closed = x.reason; });
  }
  async call(event: string, data: unknown = {}): Promise<any> {
    return (this.s as Socket).timeout(3000).emitWithAck(event, data);
  }
  /** Send anything at all, the way a tampered client could. */
  raw(event: string, ...data: unknown[]) { (this.s as Socket).emit(event, ...data); }
  async create(nickname = 'Host', avatar = 'rosalba') { const r = await this.call('room:create', { nickname, avatar }); this.seat = r; this.room = r.room; return this; }
  async join(code: string, nickname: string, avatar = 'dex') { const r = await this.call('room:join', { code, nickname, avatar }); if (r.ok) { this.seat = r; this.room = r.room; } return r; }
}
const until = async (what: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!what()) { if (Date.now() > end) throw new Error(`timed out: ${what}`); await new Promise((r) => setTimeout(r, 15)); }
};

describe('over real sockets', () => {
  it('shares one lobby between devices', async () => {
    const a = await new Client().create();
    const b = new Client();
    expect((await b.join(a.room.code.toLowerCase(), 'Guest')).ok).toBe(true);
    await a.call('lobby:settings', { competition: 'team', mode: 'double' });
    await a.call('lobby:shuffle');
    await until(() => b.room.settings.mode === 'double');
    await until(() => JSON.stringify(a.room) === JSON.stringify(b.room));
  });

  it('refuses malformed requests without falling over', async () => {
    const c = new Client();
    for (const [event, data, error] of [
      ['room:join', { code: 'nope' }, 'BAD_CODE'],
      ['room:join', { code: 'ABCDEF', nickname: 'x', avatar: 'dex' }, 'NO_ROOM'],
      ['room:create', null, 'BAD_REQUEST'],
      ['room:create', { nickname: '', avatar: 'dex' }, 'BAD_NICKNAME'],
      ['room:create', { nickname: 'x', avatar: '__proto__' }, 'BAD_REQUEST'],
      ['match:start', {}, 'BAD_SESSION'],
    ] as const) expect(await c.call(event, data)).toEqual({ ok: false, error });
    c.raw('game:input', 'garbage');
    c.raw('room:create');
    expect((await c.create()).room.phase).toBe('lobby');
    expect(await c.call('lobby:settings', { durationSec: 1 })).toEqual({ ok: false, error: 'BAD_REQUEST' });
  });

  it('gives every client the same captures and scores, and ignores forged ones', async () => {
    const a = await new Client().create();
    const b = new Client();
    await b.join(a.room.code, 'Guest');
    await b.call('lobby:ready', { ready: true });
    expect(await b.call('match:start')).toEqual({ ok: false, error: 'NOT_HOST' });
    await a.call('match:start');
    await until(() => a.room.phase === 'playing' && b.room.phase === 'playing');
    b.raw('game:snapshot', { p: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9999]] });
    b.raw('game:events', { ev: [{ e: 'capture', p: 'me', pts: 9999 }] });
    b.raw('game:input', { seq: 1, mx: 1, my: 0, dash: false, score: 9999, x: 0, y: 0 });
    const caps = (c: Client) => c.events.filter((e) => e.e === 'capture');
    await until(() => caps(a).length >= 3 && caps(b).length >= 3, 14_000);
    expect(caps(a).slice(0, 3)).toEqual(caps(b).slice(0, 3));
    const t = Math.min(a.snaps.at(-1)!.t, b.snaps.at(-1)!.t);
    const sa = a.snaps.findLast((s) => s.t <= t && b.snaps.some((x) => x.t === s.t))!;
    expect(b.snaps.find((s) => s.t === sa.t)).toEqual(sa);
    expect(Math.max(...sa.p.map((p) => p[SNAP_SCORE]!))).toBeLessThan(200);
    expect(sa.p.some((p) => p[SNAP_ACK] === 1)).toBe(true);
    // Timers and tick numbers agree because both come from the same server tick.
    expect(sa.left).toBeLessThan(60_000);
  });

  it('carries eight devices in one team match without anyone falling behind', async () => {
    const all = Array.from({ length: 8 }, () => new Client());
    const cast = ['rosalba', 'bombo', 'helga', 'dex', 'riff', 'shanty', 'yara', 'count'];
    await all[0]!.create('P0', cast[0]);
    const { code } = all[0]!.room;
    expect(await all[0]!.call('lobby:settings', { playerCount: 8, competition: 'team', fillBots: false })).toMatchObject({ ok: true });
    for (let i = 1; i < 8; i++) expect((await all[i]!.join(code, `P${i}`, cast[i])).ok).toBe(true);
    const ninth = new Client();
    expect(await ninth.join(code, 'Late', 'bolt')).toEqual({ ok: false, error: 'ROOM_FULL' });
    await Promise.all(all.slice(1).map((c) => c.call('lobby:ready', { ready: true })));
    expect(await all[0]!.call('match:start')).toMatchObject({ ok: true });
    await until(() => all.every((c) => c.room.phase === 'playing'));
    let seq = 0;
    const drive = setInterval(() => {
      seq++;
      // Everyone charges the middle, dashing whenever they can.
      const sim = app.manager.get(code)!.sim!;
      for (const c of all) {
        const b = sim.players.find((p) => p.id === c.seat.session.playerId)!.body;
        const d = Math.hypot(b.x, b.y) || 1;
        c.s.emit('game:input', { seq, mx: -b.x / d, my: -b.y / d, dash: seq % 30 === 0 });
      }
    }, 33);
    const from = all.map((c) => c.snaps.length);
    await new Promise((r) => setTimeout(r, 4000));
    clearInterval(drive);
    all.forEach((c, i) => {
      expect(c.snaps.length - from[i]!).toBeGreaterThan(70);
      for (const s of c.snaps) for (const p of s.p) expect(p.every(Number.isFinite)).toBe(true);
    });
    const shared = all[0]!.snaps.findLast((s) => all.every((c) => c.snaps.some((x) => x.t === s.t)))!;
    for (const c of all) expect(c.snaps.find((s) => s.t === shared.t)).toEqual(shared);
  });

  it('lets a dropped player back into a running match', async () => {
    const a = await new Client().create();
    await a.call('match:start');
    await until(() => a.room.phase === 'playing');
    a.s.disconnect();
    const again = new Client();
    const r = await again.call('room:resume', a.seat.session);
    expect(r).toMatchObject({ ok: true, room: { phase: 'playing' }, setup: { round: 1 } });
    expect(r.snapshot.p).toHaveLength(4);
    await until(() => again.snaps.length > 3);
  });

  it('keeps rooms apart', async () => {
    const [a, b] = await Promise.all([new Client().create('A'), new Client().create('B')]);
    await a.call('match:start');
    await until(() => a.snaps.length > 5);
    expect(b.snaps).toHaveLength(0);
    expect(b.room.phase).toBe('lobby');
    expect(await b.call('lobby:kick', { playerId: a.seat.session.playerId })).toEqual({ ok: false, error: 'BAD_REQUEST' });
  });

  it('only tells this machine its network addresses', async () => {
    const ask = async (headers = {}) => (await fetch(`${url}/api/network`, { headers })).json() as Promise<{ lan: string[] }>;
    expect(Array.isArray((await ask()).lan)).toBe(true);
    expect((await ask({ 'X-Forwarded-For': '203.0.113.9' })).lan).toEqual([]);
  });

  it('limits how fast a client can try room codes', async () => {
    const c = new Client();
    const all = await Promise.all(Array.from({ length: 30 }, () => c.call('room:peek', { code: 'ABCDEF' })));
    expect(all.filter((r) => r.error === 'RATE_LIMITED').length).toBeGreaterThan(10);
  });
});
