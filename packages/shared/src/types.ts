export type GameMode = 'chase' | 'hold' | 'double';
export type Competition = 'individual' | 'team';
export type BotLevel = 'easy' | 'normal' | 'hard';
export type TeamId = 0 | 1;
export type PlayerCount = 2 | 3 | 4 | 6 | 8;

export interface GameSettings {
  playerCount: PlayerCount;
  competition: Competition;
  mode: GameMode;
  durationSec: 30 | 60 | 90 | 120 | 180;
  rounds: 1 | 3 | 5;
  fillBots: boolean;
  botLevel: BotLevel;
  soundEffects: boolean;
  spotlightSize: 'small' | 'medium' | 'large';
  speed: 'relaxed' | 'normal' | 'turbo';
  knockback: 'gentle' | 'normal' | 'wild';
  /** Whether power-up cards appear during a round. */
  powerUps: boolean;
  /** Score multiplier for the smaller of two uneven teams. */
  teamBalancing: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  playerCount: 4,
  competition: 'individual',
  mode: 'chase',
  durationSec: 60,
  rounds: 1,
  fillBots: true,
  botLevel: 'normal',
  soundEffects: true,
  spotlightSize: 'medium',
  speed: 'normal',
  knockback: 'normal',
  powerUps: true,
  teamBalancing: true,
};

export type RoomPhase =
  | 'lobby'
  | 'countdown'
  | 'playing'
  | 'suddenDeath'
  | 'curtain'
  | 'roundResults'
  | 'matchResults';

export interface RoomMember {
  id: string;
  nickname: string;
  avatar: string;
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  team: TeamId;
  /** False for someone who joined while a match was running. */
  inMatch: boolean;
}

export interface PlayerStats {
  captures: number;
  goldCaptures: number;
  spotlightMs: number;
  knockbacks: number;
  knockoffs: number;
  falls: number;
}

export interface RankRow {
  playerId: string;
  nickname: string;
  avatar: string;
  isBot: boolean;
  team: TeamId;
  rank: number;
  points: number;
  roundWins: number;
  stats: PlayerStats;
}

export interface TeamRow {
  team: TeamId;
  points: number;
  roundWins: number;
  size: number;
  multiplier: number;
}

export interface ResultsCard {
  /** 'round' shows one round's numbers, 'match' shows totals. */
  scope: 'round' | 'match';
  round: number;
  /** The winning side: a player id or 't0' / 't1'. */
  winner: string;
  winnerIds: string[];
  bySuddenDeath: boolean;
  ranking: RankRow[];
  teams: TeamRow[] | null;
  mvpId: string | null;
  durationMs: number;
}

export interface RoomState {
  code: string;
  phase: RoomPhase;
  settings: GameSettings;
  members: RoomMember[];
  round: number;
  /** Server clock time at which the current timed phase ends, or null. */
  phaseEndsAt: number | null;
  /** Side key -> rounds won. */
  roundWins: Record<string, number>;
  results: ResultsCard | null;
  /** Why the host cannot start yet, or null when everything is set. */
  startBlocker: string | null;
}

/** Everything a client needs to set up its view of a round. */
export interface RoundSetup {
  round: number;
  stageRadius: number;
  settings: GameSettings;
  /** Snapshot player tuples use this order. */
  players: { id: string; nickname: string; avatar: string; isBot: boolean; team: TeamId }[];
  teamMultipliers: [number, number];
}

export type SpotKind = 'normal' | 'gold' | 'sudden';

export type CardKind = 'strength' | 'speed' | 'shield';
/** Snapshots refer to a kind by its place in this list. */
export const CARD_KINDS: readonly CardKind[] = ['strength', 'speed', 'shield'];

export interface PlayerInput {
  seq: number;
  /** The one button. A new press starts a run in the direction faced, holding it keeps running. */
  go: boolean;
}

export type SimEvent =
  | { e: 'spot'; id: number; x: number; y: number; r: number; kind: SpotKind }
  | { e: 'spotOff'; id: number }
  | { e: 'capture'; id: number; p: string; pts: number; x: number; y: number; kind: SpotKind }
  | { e: 'hold'; id: number; p: string; pts: number }
  | { e: 'blast'; id: number; p: string; x: number; y: number }
  | { e: 'hit'; by: string; to: string; x: number; y: number; power: number; strong: boolean }
  | { e: 'card'; id: number; x: number; y: number; kind: CardKind }
  | { e: 'cardOff'; id: number }
  | { e: 'pickup'; id: number; p: string; x: number; y: number; kind: CardKind }
  | { e: 'fall'; p: string; by: string | null }
  | { e: 'respawn'; p: string; x: number; y: number }
  | { e: 'sudden'; ids: string[] }
  | { e: 'over'; winner: string; bySudden: boolean };

/**
 * Per-player snapshot tuple, kept flat because it is sent 30 times a second:
 * [x, y, vx, vy, faceX, faceY, state, stateMs, going(0|1), held(0|1), runMs,
 *  stunMs, singMs, protectMs, strengthMs, speedMs, shieldMs, score, ackSeq, flags]
 */
export type PlayerTuple = number[];
/** [id, x, y, r, kind(0|1|2), relocateMs, controllerIndex, contested(0|1), ...[playerIndex, progress0to1]] */
export type SpotTuple = number[];
/** [id, x, y, kind(index in CARD_KINDS), lifeMs] */
export type CardTuple = number[];

export interface Snapshot {
  /** Server clock (ms) this state belongs to. */
  t: number;
  k: number;
  /** Time left in the round (ms). In sudden death, time elapsed. */
  left: number;
  p: PlayerTuple[];
  s: SpotTuple[];
  c: CardTuple[];
  /** Team scores. */
  ts: [number, number];
}

export const emptyStats = (): PlayerStats => ({
  captures: 0, goldCaptures: 0, spotlightMs: 0, knockbacks: 0, knockoffs: 0, falls: 0,
});
