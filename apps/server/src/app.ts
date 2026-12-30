import { createServer, type Server as HttpServer } from 'node:http';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import {
  cleanCode, cleanInput, cleanNickname, cleanSettingsPatch, isCharacterId, isRecord,
  type ClientToServer, type ErrorCode, type ServerToClient,
} from '@spotlight/shared';
import { notBuilt, toDevClient } from './landing.ts';
import { Bucket } from './rateLimit.ts';
import type { RoomOutput } from './Room.ts';
import { RoomManager } from './RoomManager.ts';

export interface AppOptions {
  /** Built client to serve. */
  clientDir?: string;
  /** Development: the port Vite was asked to use. Pages are sent there instead of served from here. */
  devClientPort?: number;
  /** Origins allowed to connect from another host. Same-origin always works. */
  corsOrigins?: string[];
  /** Address to put in invitations, for example https://spotlight.example.com */
  publicUrl?: string;
}

interface Seat { code: string; playerId: string }
type GameSocket = Socket<ClientToServer, ServerToClient, Record<string, never>, { seat: Seat | null }>;

/** Addresses other devices on the same network can reach, best guess first. */
export function lanAddresses(): string[] {
  const rank = (ip: string): number => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return Object.entries(networkInterfaces())
    .filter(([name]) => !/^(docker|br-|veth|virbr|vmnet|vboxnet|tun|tap|tailscale|wg)/.test(name))
    .flatMap(([, list]) => list ?? [])
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
    .map((a) => a.address)
    .sort((a, b) => rank(a) - rank(b));
}

export interface App {
  http: HttpServer;
  manager: RoomManager;
  /** Cut one connection without warning, as a dead network would. Used by tests. */
  dropSocket(id: string): void;
  close(): Promise<void>;
}

export function createApp(options: AppOptions = {}): App {
  const web = express();
  web.disable('x-powered-by');
  web.use(compression());
  web.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  const http = createServer(web);
  const io = new Server<ClientToServer, ServerToClient, Record<string, never>, { seat: Seat | null }>(http, {
    cors: options.corsOrigins?.length ? { origin: options.corsOrigins } : undefined,
    // Notice dropped phones quickly so a stand-in can take over.
    pingInterval: 5000,
    pingTimeout: 9000,
    maxHttpBufferSize: 10_000,
  });

  const outputFor = (code: string): RoomOutput => ({
    toRoom: (event, ...args) => { io.to(code).emit(event, ...args); },
    toRoomLossy: (event, ...args) => { io.to(code).volatile.emit(event, ...args); },
    toSocket: (id, event, ...args) => { io.to(id).emit(event, ...args); },
    drop: (id) => {
      const s = io.sockets.sockets.get(id);
      if (!s) return;
      s.data.seat = null;
      void s.leave(code);
    },
  });
  const manager = new RoomManager(outputFor);

  web.get('/healthz', (_req, res) => { res.json({ ok: true, rooms: manager.size, players: io.engine.clientsCount }); });
  web.get('/api/network', (req, res) => {
    // Local addresses are only useful, and only shown, to someone on this machine.
    // Behind a reverse proxy everyone seems to be on this machine, so forwarded requests never count.
    const ip = req.socket.remoteAddress ?? '';
    const forwarded = ['x-forwarded-for', 'x-real-ip', 'forwarded', 'via'].some((h) => h in req.headers);
    const local = !forwarded && (ip === '::1' || ip.endsWith('127.0.0.1'));
    res.json({ publicUrl: options.publicUrl ?? null, lan: local && !options.publicUrl ? lanAddresses() : [] });
  });
  if (options.devClientPort) {
    web.get('/{*any}', toDevClient(options.devClientPort));
  } else if (options.clientDir && existsSync(path.join(options.clientDir, 'index.html'))) {
    const dir = options.clientDir;
    web.use('/assets', express.static(path.join(dir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    web.use(express.static(dir));
    web.get('/{*any}', (_req, res) => { res.sendFile(path.join(dir, 'index.html')); });
  } else {
    web.get('/{*any}', notBuilt);
  }

  io.on('connection', (socket) => wire(socket, manager));
  manager.start();

  return {
    http,
    manager,
    dropSocket: (id) => { io.sockets.sockets.get(id)?.conn.close(true); },
    close: async () => { manager.stop(); await io.close(); },
  };
}

function wire(socket: GameSocket, manager: RoomManager): void {
  socket.data.seat = null;
  const now = Date.now();
  const inputs = new Bucket(45, 60, now);
  const actions = new Bucket(12, 40, now);
  const doors = new Bucket(1.5, 12, now);

  /** Every request goes through here: checked shape, rate limit, one reply, no crash. */
  const handle = (
    event: Exclude<keyof ClientToServer, 'game:input' | 'net:ping'>,
    bucket: Bucket,
    run: (data: Record<string, unknown>) => object | ErrorCode | null,
  ): void => {
    const listener = (data: unknown, ack: unknown): void => {
      const reply = typeof ack === 'function' ? (ack as (r: unknown) => void) : () => {};
      if (!bucket.take(Date.now())) { reply({ ok: false, error: 'RATE_LIMITED' }); return; }
      if (!isRecord(data)) { reply({ ok: false, error: 'BAD_REQUEST' }); return; }
      const result = run(data);
      if (typeof result === 'string') reply({ ok: false, error: result });
      else reply({ ok: true, ...result });
    };
    socket.on(event, listener as never);
  };

  const leaveCurrent = (): void => {
    const seat = socket.data.seat;
    if (seat) manager.get(seat.code)?.leave(seat.playerId);
    socket.data.seat = null;
  };

  const sit = (code: string, playerId: string): void => {
    socket.data.seat = { code, playerId };
    void socket.join(code);
  };

  /** Run an action as the player this socket is seated as. The client never names itself. */
  const seated = (run: (room: NonNullable<ReturnType<RoomManager['get']>>, me: string) => { ok: true } | { ok: false; error: ErrorCode }): ErrorCode | null => {
    const seat = socket.data.seat;
    const room = seat && manager.get(seat.code);
    if (!seat || !room) return 'BAD_SESSION';
    const r = run(room, seat.playerId);
    return r.ok ? null : r.error;
  };

  handle('room:create', doors, (d) => {
    const nickname = cleanNickname(d.nickname);
    if (!nickname) return 'BAD_NICKNAME';
    if (!isCharacterId(d.avatar)) return 'BAD_REQUEST';
    leaveCurrent();
    const room = manager.create();
    if (!room) return 'SERVER_FULL';
    const r = room.join(nickname, d.avatar, socket.id);
    if (!r.ok) return r.error;
    sit(room.code, r.value.playerId);
    return { session: r.value, ...room.view() };
  });

  handle('room:peek', doors, (d) => {
    const code = cleanCode(d.code);
    if (!code) return 'BAD_CODE';
    const room = manager.get(code);
    if (!room) return 'NO_ROOM';
    return { taken: room.takenAvatars(), seatsLeft: room.seatsLeft, inMatch: room.inMatch };
  });

  handle('room:join', doors, (d) => {
    const code = cleanCode(d.code);
    if (!code) return 'BAD_CODE';
    const nickname = cleanNickname(d.nickname);
    if (!nickname) return 'BAD_NICKNAME';
    if (!isCharacterId(d.avatar)) return 'BAD_REQUEST';
    const room = manager.get(code);
    if (!room) return 'NO_ROOM';
    leaveCurrent();
    const r = room.join(nickname, d.avatar, socket.id);
    if (!r.ok) return r.error;
    sit(code, r.value.playerId);
    return { session: r.value, ...room.view() };
  });

  handle('room:resume', doors, (d) => {
    const code = cleanCode(d.code);
    if (!code || typeof d.playerId !== 'string' || typeof d.token !== 'string') return 'BAD_REQUEST';
    const room = manager.get(code);
    if (!room) return 'NO_ROOM';
    const r = room.resume(d.playerId, d.token, socket.id);
    if (!r.ok) return r.error;
    sit(code, d.playerId);
    return { session: r.value, ...room.view() };
  });

  handle('room:leave', actions, () => { leaveCurrent(); return null; });
  handle('lobby:ready', actions, (d) => seated((r, me) => r.setReady(me, d.ready === true)));
  handle('lobby:avatar', actions, (d) => {
    const { avatar } = d;
    return isCharacterId(avatar) ? seated((r, me) => r.setAvatar(me, avatar)) : 'BAD_REQUEST';
  });
  handle('lobby:settings', actions, (d) => {
    const patch = cleanSettingsPatch(d);
    return patch ? seated((r, me) => r.updateSettings(me, patch)) : 'BAD_REQUEST';
  });
  handle('lobby:assign', actions, (d) => {
    const { playerId, team } = d;
    if (typeof playerId !== 'string' || (team !== 0 && team !== 1)) return 'BAD_REQUEST';
    return seated((r, me) => r.assignTeam(me, playerId, team));
  });
  handle('lobby:shuffle', actions, () => seated((r, me) => r.shuffle(me)));
  handle('lobby:kick', actions, (d) => {
    const { playerId } = d;
    return typeof playerId === 'string' ? seated((r, me) => r.kick(me, playerId)) : 'BAD_REQUEST';
  });
  handle('match:start', actions, () => seated((r, me) => r.start(me)));
  handle('match:next', actions, () => seated((r, me) => r.next(me)));
  handle('match:lobby', actions, () => seated((r, me) => r.toLobby(me)));

  socket.on('game:input', (raw: unknown) => {
    const seat = socket.data.seat;
    if (!seat || !inputs.take(Date.now())) return;
    const input = cleanInput(raw);
    if (input) manager.get(seat.code)?.input(seat.playerId, input);
  });

  socket.on('net:ping', (ack: unknown) => {
    if (typeof ack === 'function' && actions.take(Date.now())) (ack as (t: number) => void)(Date.now());
  });

  socket.on('disconnect', () => {
    const seat = socket.data.seat;
    if (seat) manager.get(seat.code)?.disconnect(seat.playerId, socket.id);
  });
}
