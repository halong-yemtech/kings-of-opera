import { describe, expect, it } from 'vitest';
import { CONFIG, DEFAULT_SETTINGS, SNAP_ACK, Simulation, TICK_MS, type PlayerInput, type RoundSetup, type SimEvent } from '@spotlight/shared';
import { NetView } from '../src/game/view.ts';

/** Runs a server and one device against each other over a pretend network with the given one-way delay. */
function connect(oneWayMs: number, jitterMs = 0, lose = 0) {
  const settings = { ...DEFAULT_SETTINGS, playerCount: 2 as const };
  const players = ['me', 'rival'].map((id) => ({ id, nickname: id, avatar: 'dex', isBot: false, team: 0 as const }));
  const sim = new Simulation(settings, players, 7);
  sim.start();
  const setup: RoundSetup = { round: 1, stageRadius: sim.stageRadius, settings, players, teamMultipliers: [1, 1] };
  let stick = { x: 0, y: 0 };
  let dash = false;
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
    stick: () => stick, dashWaiting: () => dash, dashUsed: () => { dash = false; }, started: () => true,
  });
  let tickAt = 0;
  let ticks = 0;
  /** Largest move between two frames beyond what the performer's own speed explains. */
  let worstJump = 0;
  let serverDashes = 0;
  let shownDashes = 0;
  const mine = (e: SimEvent): boolean => e.e === 'dash' && e.p === 'me';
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
        serverDashes += sim.step().filter(mine).length;
        const snap = structuredClone(sim.snapshot(tickAt));
        if (!lose || ticks % lose) post('down', () => view.onSnapshot(snap, now));
      }
      const first = view.frame(now, 0);
      const second = view.frame(now, 1000 / 60);
      shownDashes += [...first.events, ...second.events].filter(mine).length;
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
    hold: (x: number, y: number) => { stick = { x, y }; },
    dash: () => { dash = true; },
    clock: () => now,
    dashes: () => ({ server: serverDashes, shown: shownDashes }),
    jump: () => worstJump,
    resetJump: () => { worstJump = 0; },
  };
}

describe('the local performer', () => {
  it.each([[20, 0, 0], [75, 0, 0], [75, 40, 0], [150, 60, 7]])('answers at once and settles where the server says (%i ms each way, %i ms jitter, every %i-th snapshot lost)', (delay, jitter, lose) => {
    const g = connect(delay, jitter, lose);
    Object.assign(g.sim.players[0]!.body, { x: -100, y: 0, vx: 0, vy: 0 });
    Object.assign(g.sim.players[1]!.body, { x: 0, y: 220, vx: 0, vy: 0 });
    g.run(1500);
    const start = g.view.frame(g.clock(), 0).actors[0]!.x;
    g.hold(1, 0);
    let moved = Infinity;
    const pressed = g.clock();
    g.run(500, (x, now) => { if (x - start > 1) moved = Math.min(moved, now - pressed); });
    expect(moved).toBeLessThan(120);
    g.hold(0, 0);
    g.run(1500);
    const seen = g.view.frame(g.clock(), 0).actors[0]!;
    const truth = g.sim.players[0]!.body;
    expect(truth.x).toBeGreaterThan(-40);
    expect(Math.hypot(seen.x - truth.x, seen.y - truth.y)).toBeLessThan(2);
  });

  it('never jumps while running and turning in clear space', () => {
    const g = connect(80, 25);
    Object.assign(g.sim.players[0]!.body, { x: -100, y: 0 });
    Object.assign(g.sim.players[1]!.body, { x: 0, y: 240 });
    g.run(1000);
    g.resetJump();
    for (let i = 0; i < 6; i++) { g.hold(i % 2 ? -1 : 1, 0); g.run(350); }
    // Top speed covers about 5 units per frame.
    expect(g.jump()).toBeLessThan(9);
  });

  it('shows a dash straight away, once, and the server agrees', () => {
    const g = connect(100);
    Object.assign(g.sim.players[0]!.body, { x: -180, y: 0 });
    Object.assign(g.sim.players[1]!.body, { x: 0, y: 240 });
    g.run(1000);
    g.hold(1, 0);
    g.dash();
    g.run(60);
    expect(g.view.frame(g.clock(), 0).actors[0]!.dashCdMs).toBeGreaterThan(CONFIG.dash.cooldownMs - 200);
    g.run(400);
    expect(g.sim.players[0]!.body.dashCdMs).toBeGreaterThan(0);
    expect(g.dashes()).toEqual({ server: 1, shown: 1 });
  });

  it('acknowledges inputs so nothing is replayed forever', () => {
    const g = connect(60);
    g.run(3000);
    expect(g.sim.snapshot(0).p[0]![SNAP_ACK]).toBeGreaterThan(60);
    expect((g.view as unknown as { pending: unknown[] }).pending.length).toBeLessThan(12);
  });
});
