import { CONFIG } from './config.ts';
import { ACTIVE } from './physics.ts';
import { clamp, Rng } from './rng.ts';
import type { SimPlayer, Simulation, Spot } from './simulation.ts';
import type { BotLevel } from './types.ts';

interface Level {
  reactionMs: readonly [number, number];
  aimError: number;
  wobble: number;
  mistakeChance: number;
  dashChance: number;
  dashRange: number;
  edgeCaution: number;
  speed: number;
  predictMs: number;
  defends: boolean;
  cooperates: boolean;
}

type Plan =
  | { kind: 'light'; spotId: number; ox: number; oy: number }
  | { kind: 'ram'; target: number }
  | { kind: 'move'; x: number; y: number };

export interface BotMove { mx: number; my: number; dash: boolean }

/**
 * A bot only ever produces the same thing a person does: a stick direction and
 * a dash button. It re-plans on a human-like delay and acts on that plan in
 * between, so harder levels feel sharper rather than faster.
 */
export class BotBrain {
  private plan: Plan = { kind: 'move', x: 0, y: 0 };
  private thinkIn = 0;
  private wobblePhase: number;
  private wantDash = false;
  private readonly level: Level;

  constructor(private readonly index: number, level: BotLevel, private readonly rng: Rng) {
    this.level = CONFIG.bots[level];
    this.wobblePhase = rng.range(0, 10);
  }

  think(sim: Simulation, dtMs: number): BotMove {
    const me = sim.players[this.index]!;
    if (me.body.state !== ACTIVE || sim.frozen) { this.thinkIn = 0; return { mx: 0, my: 0, dash: false }; }
    this.wobblePhase += dtMs / 1000;
    this.thinkIn -= dtMs;
    if (this.thinkIn <= 0) {
      this.thinkIn = this.rng.range(this.level.reactionMs[0], this.level.reactionMs[1]);
      this.plan = this.choose(sim, me);
      this.wantDash = this.rng.chance(this.level.dashChance);
    }
    return this.act(sim, me);
  }

  private choose(sim: Simulation, me: SimPlayer): Plan {
    const L = this.level;
    const R = sim.stageRadius;
    if (this.rng.chance(L.mistakeChance)) {
      const a = this.rng.range(0, Math.PI * 2);
      return { kind: 'move', x: Math.cos(a) * R * 0.6, y: Math.sin(a) * R * 0.6 };
    }

    const spots = sim.spots;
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
    const canDash = sim.settings.dash && me.body.dashCdMs <= 150;
    let pick = -1;
    let pickD = Infinity;
    sim.players.forEach((p, i) => {
      if (p.side === me.side || p.body.state !== ACTIVE || p.body.protectMs > 0) return;
      const toMe = Math.hypot(p.body.x - me.body.x, p.body.y - me.body.y);
      const toSpot = Math.hypot(p.body.x - spot.x, p.body.y - spot.y);
      const holdingIt = sim.settings.mode === 'hold' && toSpot < spot.r + 20;
      const beatingUs = this.level.cooperates && canDash && toSpot < spot.r + 60 && !inside;
      if (!(holdingIt || beatingUs) || toMe > this.level.dashRange) return;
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

  private act(sim: Simulation, me: SimPlayer): BotMove {
    const L = this.level;
    const b = me.body;
    const R = sim.stageRadius;
    let tx = 0;
    let ty = 0;
    let arrive = 30;
    let ramming = false;

    const plan = this.plan;
    if (plan.kind === 'light') {
      const spot = sim.spots.find((s) => s.id === plan.spotId);
      if (spot) { tx = spot.x + plan.ox; ty = spot.y + plan.oy; arrive = sim.settings.mode === 'hold' ? 34 : 8; }
      else this.thinkIn = Math.min(this.thinkIn, L.reactionMs[0]);
    } else if (plan.kind === 'ram') {
      const t = sim.players[plan.target]!.body;
      if (t.state === ACTIVE) {
        const look = Math.min(L.predictMs, 220) / 1000;
        tx = t.x + t.vx * look;
        ty = t.y + t.vy * look;
        arrive = 0;
        ramming = true;
      } else this.thinkIn = 0;
    } else { tx = plan.x; ty = plan.y; }

    let dx = tx - b.x;
    let dy = ty - b.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.01) { dx /= dist; dy /= dist; }
    let push = arrive > 0 ? clamp(dist / (arrive + 18), 0, 1) : 1;
    if (dist < arrive * 0.4) push = 0;

    const sway = Math.sin(this.wobblePhase * 5.1) * L.wobble;
    let mx = (dx * Math.cos(sway) - dy * Math.sin(sway)) * push;
    let my = (dx * Math.sin(sway) + dy * Math.cos(sway)) * push;

    // Steer back in when momentum is carrying us towards the rim.
    const d = Math.hypot(b.x, b.y) || 1;
    const nx = b.x / d;
    const ny = b.y / d;
    const out = b.vx * nx + b.vy * ny;
    const danger = clamp((d + Math.max(0, out) * 0.16 - (R - L.edgeCaution)) / L.edgeCaution, 0, 1);
    if (danger > 0) {
      const outward = mx * nx + my * ny;
      if (outward > 0) { mx -= nx * outward * danger; my -= ny * outward * danger; }
      if (out > 60 || b.stunMs > 0) { mx -= nx * danger; my -= ny * danger; }
    }
    const m = Math.hypot(mx, my);
    if (m > 1) { mx /= m; my /= m; }

    return { mx: mx * L.speed, my: my * L.speed, dash: this.shouldDash(sim, me, dx, dy, dist, ramming) };
  }

  private shouldDash(sim: Simulation, me: SimPlayer, dx: number, dy: number, dist: number, ramming: boolean): boolean {
    const b = me.body;
    if (!this.wantDash || !sim.settings.dash || b.dashCdMs > 0 || b.stunMs > 0) return false;
    // Never dash somewhere that ends past the rim.
    const reach = (CONFIG.dash.speed * CONFIG.dash.durationMs) / 1000 + 45;
    if (Math.hypot(b.x + dx * reach, b.y + dy * reach) > sim.stageRadius - this.level.edgeCaution * 0.5) return false;
    if (ramming) return dist < this.level.dashRange && dist > 40;
    if (this.plan.kind !== 'light') return false;
    return dist > 130 && dist < this.level.dashRange + 120;
  }
}
