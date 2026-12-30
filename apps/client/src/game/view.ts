import {
  ACTIVE, BENCHED, BotBrain, CHARACTERS, CONFIG, DEFAULT_SETTINGS, FLAG_FROZEN, KIND_FROM_CODE, Rng, SNAP_ACK, SNAP_FLAGS,
  SNAP_SCORE, Simulation, TICK_MS, bodyFromTuple, clamp, collideBodies, lerp, randomSeed, stepBody, tuningFor,
  type Body, type MoveTuning, type PlayerInput, type RoundSetup, type SimEvent, type Snapshot, type SpotKind,
} from '@spotlight/shared';

export interface LightFrame {
  id: number; x: number; y: number; r: number; kind: SpotKind;
  relocateMs: number; controller: number; contested: boolean;
  /** [player index, 0..1] for everyone currently capturing. */
  progress: [number, number][];
}
/** Everything the stage needs to draw one frame. */
export interface Frame {
  actors: Body[];
  scores: number[];
  teamScores: [number, number];
  lights: LightFrame[];
  events: SimEvent[];
  leftMs: number;
  frozen: boolean;
}
export interface GameView {
  readonly setup: RoundSetup;
  /** Index of this device's performer, or -1 when watching. */
  readonly local: number;
  frame(now: number, dtMs: number): Frame;
}

export interface Link {
  send(input: PlayerInput): void;
  stick(): { x: number; y: number };
  dashWaiting(): boolean;
  dashUsed(): void;
  /** True once play has begun on the server clock, even if the first live snapshot is still in flight. */
  started(): boolean;
}

/** These matter the moment they arrive. Other events wait so they line up with interpolated motion. */
const URGENT = new Set<SimEvent['e']>(['spot', 'spotOff', 'capture', 'hold', 'blast', 'sudden', 'over']);
const involves = (e: SimEvent, id: string): boolean =>
  ('p' in e && e.p === id) || (e.e === 'hit' && (e.by === id || e.to === id));

/**
 * The online view of a round. This device's performer is predicted with the
 * same physics the server runs, then corrected. Everyone else is drawn a
 * moment in the past, between two known positions.
 */
export class NetView implements GameView {
  readonly local: number;
  private readonly tuning: MoveTuning;
  private snaps: Snapshot[] = [];
  /** Snapshot timeline minus local clock, following the fastest deliveries. */
  private offset: number | null = null;
  private delay: number = CONFIG.net.interpDelayMs;
  private jitter = 0;

  private seq = 0;
  private pending: PlayerInput[] = [];
  private acc = 0;
  /** World as predicted for the local tick: [me at `local`, others pushed along their last velocity]. */
  private world: Body[] = [];
  private lastStick = { x: 0, y: 0 };
  /** What is left of the last correction, eased out instead of snapping. */
  private errX = 0;
  private errY = 0;

  /** True after the first moving snapshot. From then on the server alone says when play stops. */
  private seenLive = false;

  private queue: { t: number; e: SimEvent }[] = [];
  private ready: SimEvent[] = [];

  constructor(readonly setup: RoundSetup, private readonly localId: string | null, private readonly link: Link) {
    this.local = setup.players.findIndex((p) => p.id === localId);
    this.tuning = tuningFor(setup.settings, setup.stageRadius);
  }

  private frozen(s: Snapshot): boolean { return ((s.p[0]?.[SNAP_FLAGS] ?? 0) & FLAG_FROZEN) !== 0; }

  onSnapshot(s: Snapshot, now = performance.now()): void {
    const last = this.snaps.at(-1);
    if (last && s.t <= last.t) return;
    const arrived = s.t - now;
    if (this.offset === null || Math.abs(arrived - this.offset) > 1500) this.offset = arrived;
    else this.offset += (arrived - this.offset) * (arrived > this.offset ? 0.4 : 0.008);
    this.jitter = Math.max(this.offset - arrived, this.jitter * 0.97);
    const want = clamp(TICK_MS * 1.6 + this.jitter * 1.3, CONFIG.net.interpDelayMs, CONFIG.net.interpDelayMaxMs);
    this.delay += (want - this.delay) * 0.08;
    if (!this.frozen(s)) this.seenLive = true;
    this.snaps.push(s);
    if (this.snaps.length > 45) this.snaps.shift();
    this.reconcile(s);
  }

  onEvents(t: number, events: readonly SimEvent[]): void {
    for (const e of events) {
      if (URGENT.has(e.e) || (this.localId && involves(e, this.localId))) {
        // Our own dash was already shown when the button was pressed.
        if (!(e.e === 'dash' && e.p === this.localId && this.pending.length > 0)) this.ready.push(e);
      } else this.queue.push({ t, e });
    }
  }

  /** Rewind to the server's truth, then replay the inputs it has not seen yet. */
  private reconcile(s: Snapshot): void {
    const old = this.world[this.local];
    const before = old ? { x: old.x, y: old.y } : null;
    this.world = s.p.map(bodyFromTuple);
    if (this.local < 0) return;
    const ack = s.p[this.local]![SNAP_ACK]!;
    this.pending = this.pending.filter((i) => i.seq > ack).slice(-20);
    if (this.world[this.local]!.state !== ACTIVE) this.pending = [];
    for (const input of this.pending) this.advance(input);
    const me = this.world[this.local]!;
    if (!before) return;
    const dx = before.x - me.x;
    const dy = before.y - me.y;
    if (Math.hypot(dx, dy) > 130) { this.errX = 0; this.errY = 0; } else { this.errX += dx; this.errY += dy; }
  }

  private advance(input: PlayerInput): boolean {
    const me = this.world[this.local]!;
    const dashed = stepBody(me, input, this.tuning, TICK_MS);
    this.world.forEach((b, i) => {
      if (i !== this.local && b.state === ACTIVE) { b.x += (b.vx * TICK_MS) / 1000; b.y += (b.vy * TICK_MS) / 1000; }
    });
    const teams = this.setup.settings.competition === 'team';
    collideBodies(this.world, (i, j) => (i !== this.local && j !== this.local) || (teams && this.setup.players[i]!.team === this.setup.players[j]!.team), this.tuning, () => true);
    return dashed;
  }

  private canAct(): boolean {
    const s = this.snaps.at(-1);
    return this.local >= 0 && !!s && (!this.frozen(s) || (!this.seenLive && this.link.started()));
  }

  private predict(dtMs: number): void {
    if (!this.canAct()) { this.acc = 0; this.pending = []; return; }
    this.acc = Math.min(this.acc + dtMs, TICK_MS * 5);
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      const me = this.world[this.local]!;
      this.lastStick = this.link.stick();
      const canDash = this.tuning.dash && me.state === ACTIVE && me.dashCdMs <= 0 && me.stunMs <= 0;
      const dash = canDash && this.link.dashWaiting();
      if (dash) this.link.dashUsed();
      const input: PlayerInput = { seq: ++this.seq, mx: this.lastStick.x, my: this.lastStick.y, dash };
      this.link.send(input);
      this.pending.push(input);
      if (this.advance(input)) this.ready.push({ e: 'dash', p: this.localId! });
    }
  }

  frame(now: number, dtMs: number): Frame {
    this.predict(dtMs);
    const latest = this.snaps.at(-1);
    const at = now + (this.offset ?? 0) - this.delay;
    while (this.queue.length && this.queue[0]!.t <= at) this.ready.push(this.queue.shift()!.e);
    const events = this.ready;
    this.ready = [];
    if (!latest) return { actors: [], scores: [], teamScores: [0, 0], lights: [], events, leftMs: this.setup.settings.durationSec * 1000, frozen: true };

    const actors = this.interpolate(at);
    if (this.local >= 0 && this.world[this.local]) {
      // Draw between ticks by stepping a copy, so the stick never feels late.
      const me = { ...this.world[this.local]! };
      if (this.canAct() && me.state === ACTIVE) stepBody(me, { mx: this.lastStick.x, my: this.lastStick.y, dash: false }, this.tuning, this.acc);
      const ease = Math.exp(-dtMs / 85);
      this.errX *= ease;
      this.errY *= ease;
      me.x += this.errX;
      me.y += this.errY;
      actors[this.local] = me;
    }
    const running = !this.frozen(latest);
    const since = running ? clamp(now + (this.offset ?? 0) - latest.t, 0, 250) : 0;
    return {
      actors, events,
      scores: latest.p.map((p) => p[SNAP_SCORE]!),
      teamScores: latest.ts,
      lights: latest.s.map(lightFromTuple),
      leftMs: Math.max(0, latest.left - since),
      frozen: !running,
    };
  }

  private interpolate(at: number): Body[] {
    const list = this.snaps;
    const latest = list.at(-1)!;
    let i = list.length - 1;
    while (i > 0 && list[i]!.t > at) i--;
    const a = list[i]!;
    const b = list[i + 1];
    if (!b) {
      // Ran out of news: coast briefly, then wait.
      const ahead = this.frozen(latest) ? 0 : clamp(at - latest.t, 0, 100) / 1000;
      return latest.p.map((t) => {
        const o = bodyFromTuple(t);
        o.x += o.vx * ahead;
        o.y += o.vy * ahead;
        return o;
      });
    }
    const k = clamp((at - a.t) / (b.t - a.t), 0, 1);
    return a.p.map((ta, n) => {
      const p = bodyFromTuple(ta);
      const q = bodyFromTuple(b.p[n]!);
      if (Math.hypot(q.x - p.x, q.y - p.y) > 140 || (p.state !== q.state && q.state !== 1)) return k > 0.5 ? q : p;
      return {
        ...q, x: lerp(p.x, q.x, k), y: lerp(p.y, q.y, k), vx: lerp(p.vx, q.vx, k), vy: lerp(p.vy, q.vy, k),
        fx: lerp(p.fx, q.fx, k), fy: lerp(p.fy, q.fy, k), stateMs: q.state ? lerp(p.state ? p.stateMs : q.stateMs, q.stateMs, k) : 0,
      };
    });
  }
}

function lightFromTuple(t: readonly number[]): LightFrame {
  const progress: [number, number][] = [];
  for (let i = 8; i + 1 < t.length; i += 2) progress.push([t[i]!, t[i + 1]!]);
  return {
    id: t[0]!, x: t[1]!, y: t[2]!, r: t[3]!, kind: KIND_FROM_CODE[t[4]!]!, relocateMs: t[5]!,
    controller: t[6]!, contested: t[7] === 1, progress,
  };
}

/** Bots putting on a show behind the menus. Runs entirely on this device. */
export class AttractView implements GameView {
  readonly local = -1;
  readonly setup: RoundSetup;
  private sim: Simulation;
  private readonly brains: BotBrain[];
  private acc = 0;
  private prev: Body[];

  constructor(count = 6) {
    const rng = new Rng(randomSeed());
    const cast = rng.shuffle(CHARACTERS).slice(0, count);
    const settings = { ...DEFAULT_SETTINGS, mode: 'double' as const, playerCount: 6 as const, durationSec: 180 as const };
    const players = cast.map((c) => ({ id: c.id, nickname: '', avatar: c.id, isBot: true, team: 0 as const }));
    this.sim = new Simulation(settings, players, randomSeed());
    this.sim.start();
    this.brains = players.map((_, i) => new BotBrain(i, i % 2 ? 'normal' : 'hard', new Rng(randomSeed())));
    this.setup = { round: 1, stageRadius: this.sim.stageRadius, settings, players, teamMultipliers: [1, 1] };
    this.prev = this.sim.players.map((p) => ({ ...p.body }));
  }

  frame(_now: number, dtMs: number): Frame {
    const events: SimEvent[] = [];
    this.acc = Math.min(this.acc + dtMs, TICK_MS * 4);
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      this.prev = this.sim.players.map((p) => ({ ...p.body }));
      this.brains.forEach((b, i) => this.sim.setInput(i, { seq: 1, ...b.think(this.sim, TICK_MS) }));
      events.push(...this.sim.step());
      // The show never ends.
      this.sim.leftMs = 180_000;
    }
    const k = this.acc / TICK_MS;
    const snap = this.sim.snapshot(0);
    return {
      actors: this.sim.players.map(({ body: b }, i) => {
        const p = this.prev[i]!;
        if (b.state === BENCHED || Math.hypot(b.x - p.x, b.y - p.y) > 140) return { ...b };
        return { ...b, x: lerp(p.x, b.x, k), y: lerp(p.y, b.y, k) };
      }),
      scores: this.sim.players.map((p) => p.score), teamScores: [0, 0], lights: snap.s.map(lightFromTuple), events, leftMs: 180_000, frozen: false,
    };
  }
}
