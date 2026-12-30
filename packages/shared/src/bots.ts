import { CONFIG, TICK_S } from './config.ts';
import { ACTIVE, type Body } from './physics.ts';
import type { Rng } from './rng.ts';
import type { SimPlayer, Simulation, Spot } from './simulation.ts';
import type { BotLevel } from './types.ts';

interface Level {
  reactionMs: readonly [number, number];
  aimError: number;
  slip: number;
  missChance: number;
  mistakeChance: number;
  attackChance: number;
  attackRange: number;
  edgeCaution: number;
  predictMs: number;
  defends: boolean;
  cooperates: boolean;
  /** How far out of its way it goes for a card. */
  cardRange: number;
}

type Plan =
  | { kind: 'light'; spotId: number; ox: number; oy: number }
  | { kind: 'ram'; target: number }
  | { kind: 'card'; id: number }
  | { kind: 'move'; x: number; y: number };

export interface BotMove { go: boolean }
/** Where to run, how close is close enough, and whether to run right through it. */
interface Goal { x: number; y: number; arrive: number; through: boolean }

/**
 * A bot only ever produces the same thing a person does: one button, pressed
 * or not. It has to wait for its own spin like everyone else. It re-plans on a
 * human-like delay and harder levels time their presses better, not faster.
 */
export class BotBrain {
  private plan: Plan = { kind: 'move', x: 0, y: 0 };
  private thinkIn = 0;
  /** Timing error of the next press, in radians. */
  private slip = 0;
  /** Letting this much time go by before looking for another moment to press. */
  private passMs = 0;
  private readonly level: Level;

  constructor(private readonly index: number, level: BotLevel, private readonly rng: Rng) {
    this.level = CONFIG.bots[level];
    this.newSlip();
  }

  think(sim: Simulation, dtMs: number): BotMove {
    const me = sim.players[this.index]!;
    if (me.body.state !== ACTIVE || sim.frozen) { this.thinkIn = 0; return { go: false }; }
    this.passMs -= dtMs;
    this.thinkIn -= dtMs;
    if (this.thinkIn <= 0) {
      this.thinkIn = this.rng.range(this.level.reactionMs[0], this.level.reactionMs[1]);
      this.plan = this.choose(sim, me);
    }
    return { go: this.press(sim, me) };
  }

  private newSlip(): void { this.slip = this.rng.range(-1, 1) * this.level.slip; }

  private choose(sim: Simulation, me: SimPlayer): Plan {
    const L = this.level;
    const R = sim.stageRadius;
    if (this.rng.chance(L.mistakeChance)) {
      const a = this.rng.range(0, Math.PI * 2);
      return { kind: 'move', x: Math.cos(a) * R * 0.6, y: Math.sin(a) * R * 0.6 };
    }

    const spots = sim.spots;
    const card = this.cardFor(sim, me, spots);
    if (card !== null) return { kind: 'card', id: card };
    const shaky = this.rng.chance(L.attackChance) ? this.nearEdge(sim, me) : -1;
    if (shaky >= 0) return { kind: 'ram', target: shaky };
    if (spots.length === 0) return this.waitForLight(sim, me);
    const spot = this.pickSpot(sim, me, spots);
    if (!spot) return this.waitForLight(sim, me);

    const inside = Math.hypot(me.body.x - spot.x, me.body.y - spot.y) < spot.r;
    if (L.defends) {
      const rival = this.rivalFor(sim, me, spot, inside);
      if (rival >= 0) return { kind: 'ram', target: rival };
    }
    const a = this.rng.range(0, Math.PI * 2);
    const miss = Math.min(L.aimError, spot.r * 0.7) * this.rng.next();
    return { kind: 'light', spotId: spot.id, ox: Math.cos(a) * miss, oy: Math.sin(a) * miss };
  }

  /** Between lights the middle of the stage is the shortest trip to anywhere. */
  private waitForLight(sim: Simulation, me: SimPlayer): Plan {
    const spread = sim.stageRadius * (this.level.cooperates ? 0.16 : 0.32);
    const mates = sim.players.filter((p) => p.side === me.side);
    const a = (mates.indexOf(me) / Math.max(1, mates.length)) * Math.PI * 2 + this.rng.range(-0.5, 0.5);
    return { kind: 'move', x: Math.cos(a) * spread, y: Math.sin(a) * spread };
  }

  /** A card worth fetching: close by, and closer than the light. */
  private cardFor(sim: Simulation, me: SimPlayer, spots: Spot[]): number | null {
    const light = Math.min(Infinity, ...spots.map((s) => this.travel(me, s)));
    let best: number | null = null;
    let bestD = Math.min(this.level.cardRange, light * 0.8);
    for (const c of sim.cards) {
      const d = Math.hypot(c.x - me.body.x, c.y - me.body.y);
      if (d < bestD) { bestD = d; best = c.id; }
    }
    return best;
  }

  /** A rival standing between us and the rim, where one good push finishes the job. */
  private nearEdge(sim: Simulation, me: SimPlayer): number {
    let pick = -1;
    let pickD: number = this.level.attackRange;
    sim.players.forEach((p, i) => {
      const t = p.body;
      if (p.side === me.side || t.state !== ACTIVE || t.protectMs > 0) return;
      const r = Math.hypot(t.x, t.y);
      const dx = t.x - me.body.x;
      const dy = t.y - me.body.y;
      const d = Math.hypot(dx, dy);
      if (r < sim.stageRadius * 0.55 || d >= pickD || d < 1) return;
      if ((dx * t.x + dy * t.y) / (d * r) > 0.55) { pickD = d; pick = i; }
    });
    return pick;
  }

  private travel(p: SimPlayer, spot: Spot): number {
    const b = p.body;
    const look = this.level.predictMs / 1000;
    const d = Math.hypot(b.x + b.vx * look - spot.x, b.y + b.vy * look - spot.y);
    return Math.max(0, d - spot.r);
  }

  private pickSpot(sim: Simulation, me: SimPlayer, spots: Spot[]): Spot | null {
    let best: Spot | null = null;
    let bestValue = -Infinity;
    for (const spot of spots) {
      const mine = this.travel(me, spot);
      let value = (spot.kind === 'gold' ? CONFIG.spotlight.goldPoints : CONFIG.spotlight.points) / (mine + 90);
      if (this.level.predictMs > 0) {
        const rival = Math.min(...sim.players
          .filter((p) => p.side !== me.side && p.body.state === ACTIVE)
          .map((p) => this.travel(p, spot)));
        if (rival + 40 < mine) value *= 0.55;
      }
      if (this.level.cooperates && spots.length > 1) {
        const closerMate = sim.players.some((p) =>
          p !== me && p.side === me.side && p.body.state === ACTIVE && this.travel(p, spot) < mine - 5);
        if (closerMate) value *= 0.35;
      }
      if (value > bestValue) { bestValue = value; best = spot; }
    }
    return best;
  }

  /** Someone worth hitting: a rival in our light, or one about to beat us to it. */
  private rivalFor(sim: Simulation, me: SimPlayer, spot: Spot, inside: boolean): number {
    let pick = -1;
    let pickD = Infinity;
    sim.players.forEach((p, i) => {
      if (p.side === me.side || p.body.state !== ACTIVE || p.body.protectMs > 0) return;
      const toMe = Math.hypot(p.body.x - me.body.x, p.body.y - me.body.y);
      const toSpot = Math.hypot(p.body.x - spot.x, p.body.y - spot.y);
      const holdingIt = sim.settings.mode === 'hold' && toSpot < spot.r + 20;
      const beatingUs = this.level.cooperates && toSpot < spot.r + 60 && !inside;
      if (!(holdingIt || beatingUs) || toMe > this.level.attackRange) return;
      if (toMe < pickD) { pickD = toMe; pick = i; }
    });
    // With a team, one attacker is enough: the closest teammate goes in.
    if (pick >= 0 && this.level.cooperates) {
      const t = sim.players[pick]!.body;
      const mateCloser = sim.players.some((p) =>
        p !== me && p.side === me.side && p.body.state === ACTIVE && Math.hypot(p.body.x - t.x, p.body.y - t.y) < pickD - 10);
      if (mateCloser) return -1;
    }
    return pick;
  }

  private goal(sim: Simulation): Goal | null {
    const plan = this.plan;
    if (plan.kind === 'move') return { x: plan.x, y: plan.y, arrive: 60, through: false };
    if (plan.kind === 'light') {
      const spot = sim.spots.find((s) => s.id === plan.spotId);
      // Anywhere well inside counts, so there is no need to fidget.
      if (spot) return { x: spot.x + plan.ox, y: spot.y + plan.oy, arrive: spot.r * 0.55, through: false };
      this.thinkIn = Math.min(this.thinkIn, this.level.reactionMs[0]);
      return null;
    }
    if (plan.kind === 'card') {
      const card = sim.cards.find((c) => c.id === plan.id);
      if (card) return { x: card.x, y: card.y, arrive: 0, through: false };
    } else {
      const t = sim.players[plan.target]!.body;
      const look = Math.min(this.level.predictMs, 220) / 1000;
      if (t.state === ACTIVE) return { x: t.x + t.vx * look, y: t.y + t.vy * look, arrive: 0, through: true };
    }
    this.thinkIn = 0;
    return null;
  }

  /** Whether the button is down this tick. */
  private press(sim: Simulation, me: SimPlayer): boolean {
    const b = me.body;
    // A push ended the last run. Let go, so the next press counts.
    if (b.held && !b.going) return false;
    const goal = this.goal(sim);
    if (!goal) return false;
    const dx = goal.x - b.x;
    const dy = goal.y - b.y;
    const dist = Math.hypot(dx, dy);
    const along = dx * b.fx + dy * b.fy;

    if (b.going) {
      // Distance still covered after letting go.
      const coast = (b.vx * b.vx + b.vy * b.vy) / (2 * CONFIG.player.decel);
      if (this.risky(sim, b, coast + 12, goal.through)) return false;
      if (goal.through) return along > -10;
      // A new plan mid-run usually lies in another direction.
      return along > coast && (dist < 60 || along > dist * 0.75);
    }

    if (b.stunMs > 0 || dist < goal.arrive || this.passMs > 0) return false;
    const off = Math.atan2(dy, dx) + this.slip - Math.atan2(b.fy, b.fx);
    const turn = Math.atan2(Math.sin(off), Math.cos(off));
    if (Math.abs(turn) > CONFIG.player.turnRate * TICK_S * 0.55) return false;
    if (this.rng.chance(this.level.missChance)) { this.passMs = 500; return false; }
    if (this.risky(sim, b, Math.max(70, goal.through ? dist : along), goal.through)) return false;
    this.newSlip();
    return true;
  }

  /** Would moving this far in the current direction end too close to the rim? */
  private risky(sim: Simulation, b: Body, reach: number, brave: boolean): boolean {
    const end = Math.hypot(b.x + b.fx * reach, b.y + b.fy * reach);
    return end > sim.stageRadius - this.level.edgeCaution * (brave ? 0.35 : 0.7) && end > Math.hypot(b.x, b.y);
  }
}
