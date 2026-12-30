import type { GameSettings, PlayerInput, RoomState, RoundSetup, SimEvent, Snapshot, TeamId } from './types.ts';

/** What a client keeps so it can reclaim its seat after losing the connection. */
export interface Session { code: string; playerId: string; token: string }

export type ErrorCode =
  | 'BAD_REQUEST' | 'BAD_NICKNAME' | 'BAD_CODE' | 'NO_ROOM' | 'ROOM_FULL' | 'SERVER_FULL' | 'BAD_SESSION'
  | 'NOT_HOST' | 'WRONG_PHASE' | 'NOT_READY' | 'AVATAR_TAKEN' | 'TOO_MANY_PLAYERS' | 'RATE_LIMITED';

export const ERROR_TEXT: Record<ErrorCode, string> = {
  BAD_REQUEST: 'That didn\u2019t work. Try again.',
  BAD_NICKNAME: 'Enter a stage name first.',
  BAD_CODE: 'Room codes are six letters and numbers.',
  NO_ROOM: 'No room with that code. Check it with your host.',
  ROOM_FULL: 'That room is full.',
  SERVER_FULL: 'Every stage is booked right now. Try again in a minute.',
  BAD_SESSION: 'Your seat in that room is gone.',
  NOT_HOST: 'Only the host can do that.',
  WRONG_PHASE: 'You can\u2019t do that right now.',
  NOT_READY: 'Not everyone is ready yet.',
  AVATAR_TAKEN: 'Someone already has that performer.',
  TOO_MANY_PLAYERS: 'More people are in the room than that. Remove someone first.',
  RATE_LIMITED: 'Slow down a little.',
};

export type Reply<T = object> = ({ ok: true } & T) | { ok: false; error: ErrorCode };
export type Ack<T = object> = (reply: Reply<T>) => void;

/** `setup` and `snapshot` are present when a match is already on stage. */
export interface Seated { session: Session; room: RoomState; setup: RoundSetup | null; snapshot: Snapshot | null }

export type CloseReason = 'kicked' | 'replaced' | 'expired' | 'left';

export interface ClientToServer {
  'room:create': (p: { nickname: string; avatar: string }, ack: Ack<Seated>) => void;
  'room:peek': (p: { code: string }, ack: Ack<{ taken: string[]; seatsLeft: number; inMatch: boolean }>) => void;
  'room:join': (p: { code: string; nickname: string; avatar: string }, ack: Ack<Seated>) => void;
  'room:resume': (p: Session, ack: Ack<Seated>) => void;
  'room:leave': (p: object, ack: Ack) => void;
  'lobby:ready': (p: { ready: boolean }, ack: Ack) => void;
  'lobby:avatar': (p: { avatar: string }, ack: Ack) => void;
  'lobby:settings': (p: Partial<GameSettings>, ack: Ack) => void;
  'lobby:assign': (p: { playerId: string; team: TeamId }, ack: Ack) => void;
  'lobby:shuffle': (p: object, ack: Ack) => void;
  'lobby:kick': (p: { playerId: string }, ack: Ack) => void;
  'match:start': (p: object, ack: Ack) => void;
  'match:next': (p: object, ack: Ack) => void;
  'match:lobby': (p: object, ack: Ack) => void;
  'game:input': (p: PlayerInput) => void;
  'net:ping': (ack: (serverTime: number) => void) => void;
}

export interface ServerToClient {
  'room:state': (s: RoomState) => void;
  'room:closed': (p: { reason: CloseReason }) => void;
  'room:notice': (p: { text: string }) => void;
  'game:setup': (s: RoundSetup) => void;
  'game:snapshot': (s: Snapshot) => void;
  /** Reliable and ordered, unlike snapshots. `t` is the server time they happened. */
  'game:events': (p: { t: number; ev: SimEvent[] }) => void;
}
