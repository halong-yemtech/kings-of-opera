import {
  ERROR_TEXT, type ClientToServer, type CloseReason, type ErrorCode, type PlayerInput, type Seated, type ServerToClient, type Session,
} from '@spotlight/shared';
import { io, type Socket } from 'socket.io-client';
import { audio } from '../audio/AudioEngine.ts';
import { stageHost } from '../game/StageHost.ts';
import { app, useApp } from '../state/store.ts';
import { ServerClock } from './clock.ts';

/** Kept in the address so a refresh stays in debug mode. Invite links never carry it. */
const debugFlag = new URLSearchParams(location.search).has('debug') ? '&debug' : '';

/** The one link to the server: requests, seat recovery and passing game traffic to the stage. */
export const clock = new ServerClock();
const TAB_KEY = 'spotlight.session';
const LAST_KEY = 'spotlight.last';

const socket: Socket<ServerToClient, ClientToServer> = io(import.meta.env.VITE_SERVER_URL || undefined, {
  transports: ['websocket', 'polling'],
  // Restrictive networks that block WebSockets still get to play over polling.
  tryAllTransports: true,
  reconnectionDelay: 400,
  reconnectionDelayMax: 3000,
  autoConnect: false,
});

type Requests = Exclude<keyof ClientToServer, 'game:input' | 'net:ping'>;
type Outcome<T> = ({ ok: true } & T) | { ok: false; error: ErrorCode | 'OFFLINE' };

export async function request<T = object>(event: Requests, data: unknown = {}, quiet = false): Promise<Outcome<T>> {
  let reply: Outcome<T>;
  try {
    reply = await (socket as Socket).timeout(15_000).emitWithAck(event, data) as Outcome<T>;
  } catch { reply = { ok: false, error: 'OFFLINE' }; }
  if (!reply.ok && !quiet) {
    app().toast(reply.error === 'OFFLINE' ? 'Can\u2019t reach the server. Check your connection.' : ERROR_TEXT[reply.error], 'bad');
  }
  return reply;
}

// --- Seat bookkeeping -------------------------------------------------------

const read = (store: Storage, key: string): (Session & { at?: number }) | null => {
  try { return JSON.parse(store.getItem(key) ?? 'null'); } catch { return null; }
};
function remember(s: Session): void {
  try {
    // Per tab, so two tabs can be two players. The copy survives a closed phone browser.
    sessionStorage.setItem(TAB_KEY, JSON.stringify(s));
    localStorage.setItem(LAST_KEY, JSON.stringify({ ...s, at: Date.now() }));
  } catch { /* Without storage a refresh simply means joining again. */ }
}
function forget(): void {
  try {
    const last = read(localStorage, LAST_KEY);
    if (last?.token === app().session?.token) localStorage.removeItem(LAST_KEY);
    sessionStorage.removeItem(TAB_KEY);
  } catch { /* Nothing was stored. */ }
}
/** A seat this device held recently, offered on the title screen. */
export function lastSeat(): Session | null {
  const s = read(localStorage, LAST_KEY);
  return s?.at && Date.now() - s.at < 15 * 60_000 && !read(sessionStorage, TAB_KEY) ? s : null;
}
export function forgetLastSeat(): void { try { localStorage.removeItem(LAST_KEY); } catch { /* Fine. */ } }

function enter(seat: Seated): void {
  remember(seat.session);
  useApp.setState({ session: seat.session, room: seat.room, setup: seat.setup, screen: 'room', resuming: false });
  history.replaceState(null, '', `?room=${seat.session.code}${debugFlag}`);
  // Any phase can be waiting: a refreshed page lands mid-round, a long dropout may end back in the lobby.
  if (seat.setup) stageHost.startRound(seat.setup, seat.session.playerId, seat.snapshot);
  else stageHost.attract();
  stageHost.roomChanged(seat.room);
  audio.setRoomEffects(seat.room.settings.soundEffects);
}

function exit(): void {
  forget();
  history.replaceState(null, '', location.pathname);
  useApp.setState({ session: null, room: null, setup: null, screen: 'home', resuming: false });
  stageHost.attract();
}

export async function createRoom(nickname: string, avatar: string): Promise<boolean> {
  const r = await request<Seated>('room:create', { nickname, avatar });
  if (r.ok) enter(r);
  return r.ok;
}
export async function joinRoom(code: string, nickname: string, avatar: string): Promise<boolean> {
  const r = await request<Seated>('room:join', { code, nickname, avatar });
  if (r.ok) enter(r);
  return r.ok;
}
export async function resume(s: Session): Promise<boolean> {
  useApp.setState({ resuming: true });
  const r = await request<Seated>('room:resume', { code: s.code, playerId: s.playerId, token: s.token }, true);
  if (r.ok) { enter(r); return true; }
  if (r.error === 'OFFLINE') return false;
  exit();
  forgetLastSeat();
  app().toast(ERROR_TEXT[r.error], 'bad');
  return false;
}
export async function leaveRoom(): Promise<void> {
  void request('room:leave', {}, true);
  exit();
}
export const sendInput = (input: PlayerInput): void => { if (socket.connected) socket.emit('game:input', input); };

// --- Server events ----------------------------------------------------------

const CLOSED: Record<CloseReason, string | null> = {
  kicked: 'The host removed you from the room.',
  replaced: 'You opened this seat somewhere else.',
  expired: 'That room closed because nobody was using it.',
  left: null,
};

async function ping(): Promise<void> {
  if (!socket.connected) return;
  const t0 = Date.now();
  try {
    const server = await socket.timeout(4000).emitWithAck('net:ping');
    clock.add(t0, server, Date.now());
    useApp.setState({ ping: Math.round(clock.rtt!) });
  } catch { /* The next one will do. */ }
}

export function connect(): void {
  socket.on('connect', () => {
    useApp.setState({ link: 'online' });
    void ping();
    for (const ms of [250, 600, 1100]) setTimeout(() => void ping(), ms);
    const seat = app().session ?? read(sessionStorage, TAB_KEY);
    if (seat) void resume(seat);
  });
  socket.on('disconnect', () => useApp.setState({ link: 'offline' }));
  socket.on('connect_error', () => useApp.setState({ link: 'offline' }));

  socket.on('room:state', (room) => {
    const before = app().room;
    useApp.setState({ room });
    if (room.phase === 'lobby' && before && before.phase !== 'lobby') {
      useApp.setState({ setup: null });
      stageHost.attract();
    }
    stageHost.roomChanged(room);
    audio.setRoomEffects(room.settings.soundEffects);
  });
  socket.on('room:closed', ({ reason }) => {
    if (reason === 'left') return;
    exit();
    if (CLOSED[reason]) app().toast(CLOSED[reason], 'bad');
  });
  socket.on('room:notice', ({ text }) => app().toast(text));
  socket.on('game:setup', (setup) => {
    useApp.setState({ setup });
    stageHost.startRound(setup, app().session?.playerId ?? null, null);
  });
  socket.on('game:snapshot', (s) => stageHost.snapshot(s));
  socket.on('game:events', (e) => stageHost.events(e.t, e.ev));

  setInterval(() => void ping(), 3000);
  // Phones suspend sockets in the background: hurry back when the page is shown again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !socket.connected) socket.connect();
  });
  socket.connect();
}

/** The link to share. On this machine's own address, swaps in one that phones can reach. */
export async function inviteLink(code: string): Promise<string> {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  let origin = location.origin;
  try {
    const net = await (await fetch(`${import.meta.env.VITE_SERVER_URL || ''}/api/network`)).json() as { publicUrl: string | null; lan: string[] };
    if (net.publicUrl) origin = net.publicUrl;
    else if (local && net.lan[0]) origin = `${location.protocol}//${net.lan[0]}${location.port ? `:${location.port}` : ''}`;
  } catch { /* Keep the address we are on. */ }
  return `${origin}/?room=${code}`;
}
