import { CONFIG, TICK_MS } from './config.ts';
import {
  ACTIVE, BENCHED, FALLING, collideBodies, createBody, giveCard, isOffStage, knock, stepBody, tuningFor,
  type Body, type MoveTuning,
} from './physics.ts';
import { Rng } from './rng.ts';
import { awardPoints, insideFraction, leaders, resolveCapture, sideKey, type CaptureCandidate } from './scoring.ts';
import { placeCard, placeLight, safeRespawn, spawnPoints, stageRadiusFor, type Point } from './stage.ts';
import { teamMultipliers, teamSizes } from './teams.ts';
import {
  CARD_KINDS, emptyStats, type CardKind, type GameSettings, type PlayerInput, type PlayerStats, type SimEvent, type Snapshot,
  type SpotKind, type TeamId,
} from './types.ts';

export interface SimPlayerInit { id: string; team: TeamId }

export interface SimPlayer {
  id: string;
  team: TeamId;
  side: string;
  body: Body;
  input: PlayerInput;
  score: number;
  stats: PlayerStats;
  /** Who last hit this performer, for crediting falls. */
  hitBy: number;
  hitAgoMs: number;
  /** Left the match for good. */
  gone: boolean;
}

export interface Spot {
  id: number;
  slot: number;
  x: number; y: number; r: number;
  kind: SpotKind;
  /** Continuous time inside, per player index. */
  inside: number[];
  /** Hold the Light: time until it moves. */
  relocateMs: number;
  controller: number;
  contested: boolean;
  contestedMs: number;
  /** Players who have already scored on this light (Hold the Light). */
  scorers: Set<number>;
}

export interface Card { id: number; kind: CardKind; x: number; y: number; lifeMs: number }

interface Slot { spot: Spot | null; waitMs: number; last: Point | null }

const KIND_CODE: Record<SpotKind, number> = { normal: 0, gold: 1, sudden: 2 };
export const KIND_FROM_CODE: readonly SpotKind[] = ['normal', 'gold', 'sudden'];
export const FLAG_FROZEN = 1;

const r1 = (v: number): number => Math.round(v * 10) / 10;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * One round of Spotlight Rush. Knows nothing about sockets, rooms or wall
 * clocks: feed it inputs, call step() once per tick, read events and snapshots.
 */
export class Simulation {
  readonly players: SimPlayer[];
  readonly stageRadius: number;
  readonly tuning: MoveTuning;
  readonly multipliers: [number, number];
  readonly isTeamGame: boolean;
  phase: 'playing' | 'suddenDeath' | 'over' = 'playing';
  tick = 0;
  leftMs: number;
  /** Frozen during the countdown, the sudden-death intro and after the whistle. */
  frozen = true;
  winner: string | null = null;
  bySuddenDeath = false;
  elapsedMs = 0;
  /** Power-up cards waiting to be picked up. */
  cards: Card[] = [];

  private readonly rng: Rng;
  /** Separate, so turning cards off does not change where the lights go. */
  private readonly cardRng: Rng;
  private cardWaitMs: number = CONFIG.cards.firstMs;
  private cardSeq = 0;
  private readonly slots: Slot[];
  private readonly pairCd = new Map<number, number>();
  private readonly holdMs = new Map<string, number>();
  private spotSeq = 0;
  private introMs = 0;
  private suddenMs = 0;
  private events: SimEvent[] = [];

  constructor(readonly settings: GameSettings, init: readonly SimPlayerInit[], seed: number) {
    this.rng = new Rng(seed);
    this.cardRng = new Rng(seed ^ 0x5ca1ab1e);
    this.isTeamGame = settings.competition === 'team';
    this.stageRadius = stageRadiusFor(init.length);
    this.tuning = tuningFor(settings, this.stageRadius);
    this.leftMs = settings.durationSec * 1000;
    this.multipliers = this.isTeamGame
      ? teamMultipliers(teamSizes(init.map((p) => p.team)), settings.teamBalancing)
      : [1, 1];
    this.players = init.map((p) => ({
      id: p.id, team: p.team, side: sideKey(p.id, p.team, this.isTeamGame), body: createBody(),
      input: { seq: 0, go: false }, score: 0, stats: emptyStats(), hitBy: -1, hitAgoMs: Infinity, gone: false,
    }));
    this.slots = Array.from({ length: settings.mode === 'double' ? 2 : 1 }, () => ({ spot: null, waitMs: 0, last: null }));
    this.placeOnMarks(this.players.map((_, i) => i));
  }

  get spots(): Spot[] {
    return this.slots.flatMap((s) => (s.spot ? [s.spot] : []));
  }

  start(): void { this.frozen = false; }

  /** Everyone faces the centre from an evenly spaced ring, teams alternating. */
  private placeOnMarks(indexes: number[]): void {
    const order: number[] = [];
    if (this.isTeamGame) {
      const a = indexes.filter((i) => this.players[i]!.team === 0);
      const b = indexes.filter((i) => this.players[i]!.team === 1);
      while (a.length || b.length) {
        if (a.length) order.push(a.shift()!);
        if (b.length) order.push(b.shift()!);
      }
    } else order.push(...this.rng.shuffle(indexes));
    const marks = spawnPoints(order.length, this.stageRadius);
    order.forEach((pi, n) => {
      const { x, y } = marks[n]!;
      const p = this.players[pi]!;
      p.body = createBody(x, y);
      const d = Math.hypot(x, y) || 1;
      p.body.fx = -x / d;
      p.body.fy = -y / d;
      p.hitBy = -1;
      p.hitAgoMs = Infinity;
    });
  }

  setInput(index: number, input: PlayerInput): void {
    const p = this.players[index];
    if (p) p.input = input;
  }

  /** Take a performer off stage for the rest of the round. Their points stay on the board. */
  removePlayer(index: number): void {
    const p = this.players[index];
    if (!p || p.gone) return;
    p.gone = true;
    p.body = createBody(0, 0);
    p.body.state = BENCHED;
  }

  sideScores(): Map<string, number> {
    const out = new Map<string, number>();
    for (const p of this.players) out.set(p.side, (out.get(p.side) ?? 0) + p.score);
    return out;
  }

  teamScores(): [number, number] {
    const out: [number, number] = [0, 0];
    for (const p of this.players) out[p.team] += p.score;
    return out;
  }

  /** Advance one fixed tick and return what happened during it. */
  step(): SimEvent[] {
    this.events = [];
    if (this.phase === 'over') return this.events;
    if (this.frozen) {
      if (this.phase === 'suddenDeath') {
        this.introMs -= TICK_MS;
        if (this.introMs <= 0) { this.frozen = false; this.spawnSudden(); }
      }
      return this.events;
    }
    this.tick++;
    this.elapsedMs += TICK_MS;

    const before = this.players.map((p) => ({ x: p.body.x, y: p.body.y }));
    this.movePlayers();
    this.resolveCollisions();
    this.checkFalls();
    this.runSpots(before);
    if (this.settings.powerUps && this.phase === 'playing') this.runCards();

    if (this.phase === 'playing') {
      this.leftMs = Math.max(0, this.leftMs - TICK_MS);
      if (this.leftMs <= 0) this.finishRegulation();
    } else if (this.phase === 'suddenDeath') {
      this.suddenMs += TICK_MS;
      if (this.suddenMs >= CONFIG.flow.suddenDeathMaxMs) this.decideOnStats();
    }
    return this.events;
  }

  private movePlayers(): void {
    this.players.forEach((p) => {
      const wasFalling = p.body.state === FALLING;
      stepBody(p.body, p.input, this.tuning, TICK_MS);
      p.hitAgoMs += TICK_MS;
      if (wasFalling && p.body.stateMs <= 0) this.respawn(p);
    });
  }

  private respawn(p: SimPlayer): void {
    const opponents = this.players
      .filter((q) => q !== p && q.side !== p.side && q.body.state === ACTIVE)
      .map((q) => q.body);
    const at = safeRespawn(this.stageRadius, opponents, this.spots, this.rng);
    p.body = createBody(at.x, at.y);
    // Somebody still leaning on the button after a fall has to press again.
    p.body.held = p.input.go ? 1 : 0;
    p.body.protectMs = CONFIG.respawn.protectionMs;
    const d = Math.hypot(at.x, at.y) || 1;
    p.body.fx = -at.x / d;
    p.body.fy = -at.y / d;
    p.hitBy = -1;
    this.events.push({ e: 'respawn', p: p.id, x: r1(at.x), y: r1(at.y) });
  }

  private resolveCollisions(): void {
    for (const [k, v] of this.pairCd) {
      if (v <= TICK_MS) this.pairCd.delete(k);
      else this.pairCd.set(k, v - TICK_MS);
    }
    const n = this.players.length;
    const hits = collideBodies(
      this.players.map((p) => p.body),
      (i, j) => this.players[i]!.side === this.players[j]!.side,
      this.tuning,
      (i, j) => !this.pairCd.has(i * n + j),
    );
    for (const h of hits) {
      this.pairCd.set(Math.min(h.by, h.to) * n + Math.max(h.by, h.to), CONFIG.collision.pairCooldownMs);
      this.players[h.to]!.hitBy = h.by;
      this.players[h.to]!.hitAgoMs = 0;
      if (h.recoil) continue;
      this.players[h.by]!.stats.knockbacks++;
      this.events.push({
        e: 'hit', by: this.players[h.by]!.id, to: this.players[h.to]!.id,
        x: r1(h.x), y: r1(h.y), power: Math.round(h.power), strong: h.strong,
      });
    }
  }

  private checkFalls(): void {
    for (const p of this.players) {
      const b = p.body;
      if (b.state !== ACTIVE || !isOffStage(b, this.stageRadius)) continue;
      b.state = FALLING;
      b.stateMs = CONFIG.respawn.delayMs;
      b.going = b.runMs = b.stunMs = b.singMs = b.protectMs = 0;
      // Effects don't survive the pit.
      b.strengthMs = b.speedMs = b.shieldMs = 0;
      // Always clear the rim, even after a slow stumble.
      const d = Math.hypot(b.x, b.y) || 1;
      const out = (b.vx * b.x + b.vy * b.y) / d;
      if (out < 110) { b.vx += (b.x / d) * (110 - out); b.vy += (b.y / d) * (110 - out); }
      p.stats.falls++;
      const by = p.hitBy >= 0 && p.hitAgoMs <= CONFIG.collision.creditMs ? this.players[p.hitBy]! : null;
      if (by) by.stats.knockoffs++;
      this.events.push({ e: 'fall', p: p.id, by: by?.id ?? null });
    }
  }

  // --- Lights -------------------------------------------------------------

  private canScore(p: SimPlayer): boolean {
    return p.body.state === ACTIVE && p.body.protectMs <= 0;
  }

  private spawnSpot(slotIndex: number): void {
    const slot = this.slots[slotIndex]!;
    const { mode } = this.settings;
    const others = this.spots;
    const gold = mode === 'double' && !others.some((s) => s.kind === 'gold') && this.rng.chance(CONFIG.spotlight.goldChance);
    const r = Math.round(CONFIG.spotlight.baseRadius * CONFIG.tuning.spotlightSize[this.settings.spotlightSize]);
    const sides = new Map<string, Point[]>();
    for (const p of this.players) {
      if (p.body.state !== ACTIVE) continue;
      const list = sides.get(p.side) ?? [];
      list.push(p.body);
      sides.set(p.side, list);
    }
    const at = placeLight({ stageRadius: this.stageRadius, radius: r, rng: this.rng, previous: slot.last, others, sides: [...sides.values()] });
    this.addSpot(slot, slotIndex, at, r, gold ? 'gold' : 'normal');
  }

  private addSpot(slot: Slot, slotIndex: number, at: Point, r: number, kind: SpotKind): void {
    slot.spot = {
      id: ++this.spotSeq, slot: slotIndex, x: r1(at.x), y: r1(at.y), r, kind,
      inside: this.players.map(() => 0),
      // The dark gap is part of the cycle, so moves land exactly every holdRelocateMs.
      relocateMs: CONFIG.spotlight.holdRelocateMs - CONFIG.spotlight.respawnMs,
      controller: -1, contested: false, contestedMs: 0, scorers: new Set(),
    };
    slot.last = { x: at.x, y: at.y };
    this.events.push({ e: 'spot', id: slot.spot.id, x: slot.spot.x, y: slot.spot.y, r, kind });
  }

  private runSpots(before: Point[]): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      if (!slot.spot) {
        if (this.phase === 'suddenDeath') continue;
        slot.waitMs -= TICK_MS;
        if (slot.waitMs <= 1e-6) this.spawnSpot(i);
        continue;
      }
      this.trackInside(slot.spot, before);
      if (this.settings.mode === 'hold' && this.phase === 'playing') this.runHold(slot);
      else this.runCapture(slot);
      if (this.isOver()) return;
    }
  }

  private isOver(): boolean { return this.phase === 'over'; }

  private trackInside(spot: Spot, before: Point[]): void {
    this.players.forEach((p, i) => {
      const b = p.body;
      const f = this.canScore(p) ? insideFraction(before[i]!.x, before[i]!.y, b.x, b.y, spot.x, spot.y, spot.r) : 0;
      if (f === 0) { spot.inside[i] = 0; return; }
      // Entering from outside restarts the clock at the crossing point.
      spot.inside[i] = f < 1 ? f * TICK_MS : spot.inside[i]! + TICK_MS;
      p.stats.spotlightMs += f * TICK_MS;
    });
  }

  private runCapture(slot: Slot): void {
    const spot = slot.spot!;
    const candidates: CaptureCandidate[] = this.players.map((p, index) => ({
      index, progressMs: spot.inside[index]!, distance: Math.hypot(p.body.x - spot.x, p.body.y - spot.y),
    }));
    const who = resolveCapture(candidates, CONFIG.spotlight.captureMs, this.rng.next());
    if (who === null) return;

    const p = this.players[who]!;
    // Sudden death decides the round without changing the tied score.
    const base = spot.kind === 'sudden' ? 0 : spot.kind === 'gold' ? CONFIG.spotlight.goldPoints : CONFIG.spotlight.points;
    const pts = awardPoints(base, this.multipliers[p.team]);
    p.score += pts;
    p.stats.captures++;
    if (spot.kind === 'gold') p.stats.goldCaptures++;
    p.body.singMs = CONFIG.capture.singMs;
    this.events.push({ e: 'capture', id: spot.id, p: p.id, pts, x: r1(p.body.x), y: r1(p.body.y), kind: spot.kind });
    this.shockwave(who);
    slot.spot = null;
    slot.waitMs = CONFIG.spotlight.respawnMs;
    if (spot.kind === 'sudden') this.finish(p.side, true);
  }

  private shockwave(winner: number): void {
    const w = this.players[winner]!;
    const C = CONFIG.capture;
    this.players.forEach((q, i) => {
      if (q.side === w.side || !this.canScore(q)) return;
      const dx = q.body.x - w.body.x;
      const dy = q.body.y - w.body.y;
      const d = Math.hypot(dx, dy);
      if (d > C.shockwaveRadius) return;
      const a = this.rng.range(0, Math.PI * 2);
      const nx = d > 0.5 ? dx / d : Math.cos(a);
      const ny = d > 0.5 ? dy / d : Math.sin(a);
      knock(q.body, nx, ny, C.shockwaveKnock * (1 - 0.6 * (d / C.shockwaveRadius)) * this.tuning.knock);
      // Falls count for the singer, but a shockwave is not a landed hit.
      this.players[i]!.hitBy = winner;
      this.players[i]!.hitAgoMs = 0;
    });
  }

  private runHold(slot: Slot): void {
    const spot = slot.spot!;
    const sides = new Set<string>();
    let lead = -1;
    this.players.forEach((p, i) => {
      if (spot.inside[i]! <= 0) return;
      sides.add(p.side);
      if (lead < 0 || spot.inside[i]! > spot.inside[lead]!) lead = i;
    });
    spot.contested = sides.size > 1;
    spot.controller = sides.size === 1 ? lead : -1;
    if (spot.controller >= 0) {
      // One clock per side, so extra teammates never speed it up.
      const p = this.players[spot.controller]!;
      const total = (this.holdMs.get(p.side) ?? 0) + TICK_MS;
      const step = CONFIG.spotlight.holdAwardMs;
      if (total >= step - 1e-6) {
        const pts = awardPoints((CONFIG.spotlight.holdPointsPerSecond * step) / 1000, this.multipliers[p.team]);
        p.score += pts;
        this.holdMs.set(p.side, total - step);
        if (!spot.scorers.has(spot.controller)) { spot.scorers.add(spot.controller); p.stats.captures++; }
        this.events.push({ e: 'hold', id: spot.id, p: p.id, pts });
      } else this.holdMs.set(p.side, total);
    }
    // Drains rather than resets, so a split-second gap doesn't restart the wait.
    spot.contestedMs = Math.max(0, spot.contestedMs + (spot.contested ? TICK_MS : -TICK_MS));
    if (CONFIG.spotlight.holdStalemateMs > 0 && spot.contestedMs >= CONFIG.spotlight.holdStalemateMs) this.blast(spot);
    spot.relocateMs -= TICK_MS;
    if (spot.relocateMs <= 1e-6) {
      this.events.push({ e: 'spotOff', id: spot.id });
      slot.spot = null;
      slot.waitMs = CONFIG.spotlight.respawnMs;
    }
  }

  /** Microphone feedback: throws every side out of a stalemated light except the one holding its centre. */
  private blast(spot: Spot): void {
    spot.contestedMs = 0;
    const range = (p: SimPlayer): number => Math.hypot(p.body.x - spot.x, p.body.y - spot.y);
    const inside = this.players.filter((_, i) => spot.inside[i]! > 0);
    const keeper = inside.reduce((a, b) => (range(b) < range(a) ? b : a));
    this.players.forEach((p) => {
      if (p.side === keeper.side || !this.canScore(p) || range(p) > spot.r + 50) return;
      const dx = p.body.x - spot.x;
      const dy = p.body.y - spot.y;
      const d = Math.hypot(dx, dy);
      const a = this.rng.range(0, Math.PI * 2);
      knock(p.body, d > 0.5 ? dx / d : Math.cos(a), d > 0.5 ? dy / d : Math.sin(a), CONFIG.spotlight.holdBlastKnock * this.tuning.knock);
    });
    this.events.push({ e: 'blast', id: spot.id, p: keeper.id, x: spot.x, y: spot.y });
  }

  // --- Cards --------------------------------------------------------------

  private runCards(): void {
    const C = CONFIG.cards;
    const reach = C.radius + CONFIG.player.radius;
    this.cards = this.cards.filter((card) => {
      const range = (p: SimPlayer): number => (this.canScore(p) ? Math.hypot(p.body.x - card.x, p.body.y - card.y) : Infinity);
      const p = this.players.reduce((a, b) => (range(b) < range(a) ? b : a));
      if (range(p) <= reach) {
        giveCard(p.body, card.kind);
        this.events.push({ e: 'pickup', id: card.id, p: p.id, x: card.x, y: card.y, kind: card.kind });
        return false;
      }
      card.lifeMs -= TICK_MS;
      if (card.lifeMs > 0) return true;
      this.events.push({ e: 'cardOff', id: card.id });
      return false;
    });

    this.cardWaitMs -= TICK_MS;
    if (this.cardWaitMs > 0) return;
    this.cardWaitMs = this.cardRng.range(C.everyMs[0], C.everyMs[1]);
    if (this.cards.length >= (this.players.length >= 6 ? C.maxLarge : C.maxSmall)) return;
    const at = placeCard({
      stageRadius: this.stageRadius, rng: this.cardRng, lights: this.spots, cards: this.cards,
      performers: this.players.filter((p) => p.body.state === ACTIVE).map((p) => p.body),
    });
    // Different kinds side by side make for a better choice.
    const kind = this.cardRng.pick(CARD_KINDS.filter((k) => this.cards.every((c) => c.kind !== k)));
    const card = { id: ++this.cardSeq, kind, x: r1(at.x), y: r1(at.y), lifeMs: C.lifeMs };
    this.cards.push(card);
    this.events.push({ e: 'card', id: card.id, x: card.x, y: card.y, kind });
  }

  // --- Endings ------------------------------------------------------------

  private finishRegulation(): void {
    const top = leaders(this.sideScores());
    if (top.length === 1) this.finish(top[0]!, false);
    else this.beginSuddenDeath(top);
  }

  /** Only `sides` keep playing. They restart level, around one golden light at centre stage. */
  beginSuddenDeath(sides: readonly string[]): void {
    const present = sides.filter((s) => this.players.some((p) => p.side === s && !p.gone));
    if (present.length < 2) { this.finish(present[0] ?? sides[0]!, true); return; }
    this.phase = 'suddenDeath';
    this.winner = null;
    this.frozen = true;
    this.introMs = CONFIG.flow.suddenDeathIntroMs;
    this.suddenMs = 0;
    for (const s of this.slots) {
      if (s.spot) this.events.push({ e: 'spotOff', id: s.spot.id });
      s.spot = null;
    }
    // A decider is settled on skill alone. New bodies on the marks drop any effects too.
    for (const c of this.cards) this.events.push({ e: 'cardOff', id: c.id });
    this.cards = [];
    const inPlay: number[] = [];
    this.players.forEach((p, i) => {
      if (present.includes(p.side) && !p.gone) inPlay.push(i);
      else { p.body = createBody(0, 0); p.body.state = BENCHED; }
    });
    this.placeOnMarks(inPlay);
    this.events.push({ e: 'sudden', ids: inPlay.map((i) => this.players[i]!.id) });
  }

  private spawnSudden(): void {
    this.addSpot(this.slots[0]!, 0, { x: 0, y: 0 }, CONFIG.spotlight.suddenDeathRadius, 'sudden');
  }

  private decideOnStats(): void {
    const live = this.players.filter((p) => p.body.state !== BENCHED);
    const value = new Map<string, number>();
    for (const p of live) {
      value.set(p.side, (value.get(p.side) ?? 0) + p.stats.captures * 100 + p.stats.knockoffs * 10 + p.stats.knockbacks - p.stats.falls * 5);
    }
    this.finish(this.rng.pick(leaders(value)), true);
  }

  private finish(winner: string, bySudden: boolean): void {
    this.phase = 'over';
    this.winner = winner;
    this.bySuddenDeath = bySudden;
    this.frozen = true;
    this.events.push({ e: 'over', winner, bySudden });
  }

  // --- Output -------------------------------------------------------------

  snapshot(serverTime: number): Snapshot {
    const flags = this.frozen ? FLAG_FROZEN : 0;
    return {
      t: Math.round(serverTime),
      k: this.tick,
      left: Math.round(this.phase === 'suddenDeath' ? this.suddenMs : this.leftMs),
      p: this.players.map(({ body: b, score, input }) => [
        r1(b.x), r1(b.y), r1(b.vx), r1(b.vy), r3(b.fx), r3(b.fy), b.state, Math.round(b.stateMs),
        b.going, b.held, r1(b.runMs), r1(b.stunMs), r1(b.singMs), r1(b.protectMs),
        r1(b.strengthMs), r1(b.speedMs), r1(b.shieldMs), score, input.seq, flags,
      ]),
      s: this.spots.map((s) => {
        const row = [s.id, s.x, s.y, s.r, KIND_CODE[s.kind], Math.round(s.relocateMs), s.controller, s.contested ? 1 : 0];
        s.inside.forEach((ms, i) => { if (ms > 0) row.push(i, r3(Math.min(1, ms / CONFIG.spotlight.captureMs))); });
        return row;
      }),
      c: this.cards.map((c) => [c.id, c.x, c.y, CARD_KINDS.indexOf(c.kind), Math.round(c.lifeMs)]),
      ts: this.teamScores(),
    };
  }
}

/** Rebuild a body from its snapshot tuple. */
export function bodyFromTuple(t: readonly number[]): Body {
  return {
    x: t[0]!, y: t[1]!, vx: t[2]!, vy: t[3]!, fx: t[4]!, fy: t[5]!, state: t[6]!, stateMs: t[7]!,
    going: t[8]!, held: t[9]!, runMs: t[10]!, stunMs: t[11]!, singMs: t[12]!, protectMs: t[13]!,
    strengthMs: t[14]!, speedMs: t[15]!, shieldMs: t[16]!,
  };
}
export const SNAP_SCORE = 17;
export const SNAP_ACK = 18;
export const SNAP_FLAGS = 19;
