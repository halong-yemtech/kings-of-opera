import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SNAP_ACK, Simulation, TICK_MS, type PlayerInput, type RoundSetup } from '@spotlight/shared';
import { NetView } from '../src/game/view.ts';

/** Runs a server and one device against each other over a pretend network with the given one-way delay. */
function connect(oneWayMs: number, jitterMs = 0, lose = 0) {
  const settings = { ...DEFAULT_SETTINGS, playerCount: 2 as const, powerUps: false };
  const players = ['me', 'rival'].map((id) => ({ id, nickname: id, avatar: 'dex', isBot: false, team: 0 as const }));
  const sim = new Simulation(settings, players, 7);
  sim.start();
  const setup: RoundSetup = { round: 1, stageRadius: sim.stageRadius, settings, players, teamMultipliers: [1, 1] };
  let go = false;
  let now = 0;
  const wire: { at: number; run: () => void }[] = [];
  let n = 0;
  // Repeatable "random" delays, delivered in order like a real socket.
  let lastAt = { up: 0, down: 0 };
  const post = (way: 'up' | 'down', run: () => void): void => {
    n++;
    const at = Math.max(lastAt[way], now + oneWayMs + ((n * 37) % 100) / 100 * jitterMs);
    lastAt = { ...lastAt, [way]: at };
    wire.push({ at, run });
  };
  const queue: PlayerInput[] = [];
  const view = new NetView(setup, 'me', {
    send: (i) => post('up', () => queue.push(i)),
    go: () => go, started: () => true,
  });
  let tickAt = 0;
  let ticks = 0;
  /** Largest move between two frames beyond what the performer's own speed explains. */
  let worstJump = 0;
  const run = (ms: number, eachFrame?: (x: number, now: number) => void): void => {
    const end = now + ms;
    while (now < end) {
      now += 1000 / 60;
      wire.sort((a, b) => a.at - b.at);
      while (wire[0] && wire[0].at <= now) wire.shift()!.run();
      while (tickAt <= now) {
        tickAt += TICK_MS;
        ticks++;
        const next = queue.shift();
        if (next) sim.setInput(0, next);
        sim.step();
        const snap = structuredClone(sim.snapshot(tickAt));
        if (!lose || ticks % lose) post('down', () => view.onSnapshot(snap, now));
      }
      const first = view.frame(now, 0);
      const second = view.frame(now, 1000 / 60);
      const before = first.actors[0];
      const after = second.actors[0];
      if (before && after) {
        worstJump = Math.max(worstJump, Math.hypot(after.x - before.x, after.y - before.y));
        eachFrame?.(after.x, now);
      }
    }
  };
  return {
    sim, view, run,
    hold: (down: boolean) => { go = down; },
    /** Put both performers somewhere and point ours. */
    place: (x: number, y: number, fx = 1, fy = 0) => {
      Object.assign(sim.players[0]!.body, { x, y, vx: 0, vy: 0, fx, fy });
      Object.assign(sim.players[1]!.body, { x: 0, y: 240, vx: 0, vy: 0 });
    },
    clock: () => now,
    jump: () => worstJump,
    resetJump: () => { worstJump = 0; },
  };
}

describe('the local performer', () => {
  it.each([[20, 0, 0], [75, 0, 0], [75, 40, 0], [150, 60, 7]])('answers at once and settles where the server says (%i ms each way, %i ms jitter, every %i-th snapshot lost)', (delay, jitter, lose) => {
    const g = connect(delay, jitter, lose);
    g.place(0, 0);
    g.run(1500);
    const start = g.view.frame(g.clock(), 0).actors[0]!;
    let moved = Infinity;
    g.hold(true);
    const pressed = g.clock();
    for (let n = 0; n < 30; n++) {
      g.run(16);
      const a = g.view.frame(g.clock(), 0).actors[0]!;
      if (Math.hypot(a.x - start.x, a.y - start.y) > 1) moved = Math.min(moved, g.clock() - pressed);
    }
    expect(moved).toBeLessThan(120);
    g.hold(false);
    // Leaves both performers at rest and turning.
    g.run(1500);
    const seen = g.view.frame(g.clock(), 0).actors[0]!;
    const truth = g.sim.players[0]!.body;
    expect(Math.hypot(truth.x, truth.y)).toBeGreaterThan(60);
    expect(Math.hypot(seen.x - truth.x, seen.y - truth.y)).toBeLessThan(2);
  });

  it('runs on screen in the same direction as on the server', () => {
    const g = connect(90, 25);
    g.place(0, 0);
    for (let n = 0; n < 5; n++) {
      g.run(1000 + n * 170);
      const from = { ...g.sim.players[0]!.body };
      g.hold(true);
      g.run(40);
      const aim = g.view.frame(g.clock(), 0).actors[0]!;
      g.run(200);
      g.hold(false);
      g.run(700);
      const to = g.sim.players[0]!.body;
      const went = Math.atan2(to.y - from.y, to.x - from.x);
      const off = Math.atan2(Math.sin(went - Math.atan2(aim.fy, aim.fx)), Math.cos(went - Math.atan2(aim.fy, aim.fx)));
      // One tick of turning is a tenth of a radian.
      expect(Math.abs(off)).toBeLessThan(0.12);
      g.place(0, 0, to.fx, to.fy);
    }
  });

  it('never jumps while running and turning in clear space', () => {
    const g = connect(80, 25);
    g.place(0, 0);
    g.run(1000);
    g.resetJump();
    for (let i = 0; i < 8; i++) { g.hold(i % 2 === 0); g.run(i % 2 ? 1050 : 250); }
    // Top speed covers 5.5 units per frame.
    expect(g.jump()).toBeLessThan(9);
  });

  it('acknowledges inputs so nothing is replayed forever', () => {
    const g = connect(60);
    g.run(3000);
    expect(g.sim.snapshot(0).p[0]![SNAP_ACK]).toBeGreaterThan(60);
    expect((g.view as unknown as { pending: unknown[] }).pending.length).toBeLessThan(12);
  });
});
