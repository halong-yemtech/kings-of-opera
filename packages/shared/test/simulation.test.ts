import { describe, expect, it } from 'vitest';
import {
  BotBrain, CARD_KINDS, CONFIG, DEFAULT_SETTINGS, FALLING, MatchTracker, PLAYER_COUNTS, Rng, Simulation, TICK_MS,
  type GameMode, type GameSettings, type SimEvent, type TeamId,
} from '../src/index.ts';

const make = (patch: Partial<GameSettings>, teams?: TeamId[], seed = 1) => {
  const settings = { ...DEFAULT_SETTINGS, ...patch };
  const n = teams?.length ?? settings.playerCount;
  const sim = new Simulation(settings, Array.from({ length: n }, (_, i) => ({ id: `p${i}`, team: teams?.[i] ?? ((i % 2) as TeamId) })), seed);
  sim.start();
  return sim;
};
const run = (sim: Simulation, ms: number): SimEvent[] => {
  const ev: SimEvent[] = [];
  for (let t = 0; t < ms - 0.001; t += TICK_MS) ev.push(...sim.step());
  return ev;
};
const only = <K extends SimEvent['e']>(ev: SimEvent[], e: K) => ev.filter((x): x is Extract<SimEvent, { e: K }> => x.e === e);
/** Park everyone where they cannot interfere. */
const park = (sim: Simulation) => sim.players.forEach((p, i) => { Object.assign(p.body, { x: -210 + i * 60, y: 200, vx: 0, vy: 0 }); });
const put = (sim: Simulation, i: number, x: number, y: number) => Object.assign(sim.players[i]!.body, { x, y, vx: 0, vy: 0 });
const face = (sim: Simulation, i: number, fx: number, fy: number) => Object.assign(sim.players[i]!.body, { fx, fy });

describe('Spotlight Chase', () => {
  it('awards 10 points once, starts the song, and relights 0.8 s later somewhere else', () => {
    const sim = make({ mode: 'chase' });
    park(sim);
    sim.step();
    const spot = sim.spots[0]!;
    put(sim, 0, spot.x, spot.y);
    const ev = run(sim, 300);
    expect(only(ev, 'capture')).toEqual([expect.objectContaining({ p: 'p0', pts: 10, id: spot.id })]);
    expect(sim.players[0]!.score).toBe(10);
    expect(sim.players[0]!.body.singMs).toBeGreaterThan(0);
    expect(sim.spots).toHaveLength(0);

    expect(only(run(sim, 760), 'spot')).toHaveLength(0);
    const next = only(run(sim, 80), 'spot');
    expect(next).toHaveLength(1);
    expect(Math.hypot(next[0]!.x - spot.x, next[0]!.y - spot.y)).toBeGreaterThan(80);
    expect(sim.players[0]!.score).toBe(10);
  });

  it('restarts the 300 ms clock when a performer steps out', () => {
    const sim = make({ mode: 'chase' });
    park(sim);
    sim.step();
    const spot = sim.spots[0]!;
    put(sim, 0, spot.x, spot.y);
    run(sim, 200);
    put(sim, 0, spot.x + spot.r + 60, spot.y);
    run(sim, 40);
    put(sim, 0, spot.x, spot.y);
    expect(only(run(sim, 200), 'capture')).toHaveLength(0);
    expect(only(run(sim, 140), 'capture')).toHaveLength(1);
  });

  it('pushes nearby opponents away but not teammates', () => {
    const sim = make({ mode: 'chase', competition: 'team', playerCount: 4 }, [0, 0, 1, 1]);
    park(sim);
    sim.step();
    const spot = sim.spots[0]!;
    put(sim, 0, spot.x, spot.y);
    put(sim, 1, spot.x + 100, spot.y);
    put(sim, 2, spot.x - 100, spot.y);
    run(sim, 300);
    expect(sim.players[2]!.body.vx).toBeLessThan(-100);
    expect(sim.players[1]!.body.vx).toBe(0);
  });
});

describe('Hold the Light', () => {
  it('pays 2 points a second, no faster with two teammates', () => {
    for (const helpers of [1, 2]) {
      const sim = make({ mode: 'hold', competition: 'team', playerCount: 4 }, [0, 0, 1, 1]);
      park(sim);
      sim.step();
      const spot = sim.spots[0]!;
      for (let i = 0; i < helpers; i++) put(sim, i, spot.x + i * 56 - 28, spot.y);
      run(sim, 3100);
      expect(sim.teamScores()).toEqual([6, 0]);
    }
  });

  it('pauses while opponents share the light', () => {
    const sim = make({ mode: 'hold', playerCount: 2 });
    sim.step();
    const spot = sim.spots[0]!;
    for (let t = 0; t < 30; t++) { put(sim, 0, spot.x - 30, spot.y); put(sim, 1, spot.x + 30, spot.y); sim.step(); }
    expect(spot.contested).toBe(true);
    expect(sim.players.map((p) => p.score)).toEqual([0, 0]);
  });

  it('breaks a stalemate in favour of whoever holds the centre', () => {
    const sim = make({ mode: 'hold', playerCount: 2 });
    sim.step();
    const spot = sim.spots[0]!;
    const ev: SimEvent[] = [];
    for (let t = 0; t < 40; t++) {
      put(sim, 0, spot.x, spot.y);
      if (!only(ev, 'blast').length) put(sim, 1, spot.x + 56, spot.y);
      ev.push(...sim.step());
    }
    expect(only(ev, 'blast')).toEqual([expect.objectContaining({ p: 'p0' })]);
    expect(Math.hypot(sim.players[1]!.body.x - spot.x, sim.players[1]!.body.y - spot.y)).toBeGreaterThan(spot.r);
  });

  it('moves the light every 8 seconds', () => {
    const sim = make({ mode: 'hold', playerCount: 2 });
    const at: number[] = [];
    for (let i = 0; i < 30 * 25; i++) if (only(sim.step(), 'spot').length) at.push(sim.elapsedMs);
    expect(at.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < at.length; i++) expect(Math.abs(at[i]! - at[i - 1]! - 8000)).toBeLessThanOrEqual(TICK_MS + 0.01);
  });
});

describe('Double Spotlight', () => {
  it('runs two independent lights', () => {
    const sim = make({ mode: 'double', playerCount: 6 });
    park(sim);
    sim.step();
    const [a, b] = sim.spots;
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThan(a!.r + b!.r);
    put(sim, 0, a!.x, a!.y);
    run(sim, 300);
    expect(sim.spots.map((s) => s.id)).toEqual([b!.id]);
  });

  it('sometimes offers gold worth 25, never two at once', () => {
    let gold = 0;
    let total = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const sim = make({ mode: 'double', playerCount: 6 }, undefined, seed);
      const brains = sim.players.map((_, i) => new BotBrain(i, 'normal', new Rng(i + seed)));
      for (let t = 0; t < 1500; t++) {
        brains.forEach((b, i) => sim.setInput(i, { seq: t + 1, ...b.think(sim, TICK_MS) }));
        for (const c of only(sim.step(), 'capture')) { total++; if (c.kind === 'gold') { gold++; expect(c.pts).toBe(25); } else expect(c.pts).toBe(10); }
        expect(sim.spots.filter((s) => s.kind === 'gold').length).toBeLessThanOrEqual(1);
      }
    }
    expect(gold).toBeGreaterThan(0);
    expect(gold).toBeLessThan(total / 3);
  });
});

describe('falling', () => {
  it('removes, respawns after 1.5 s, protects for 1 s and blocks scoring meanwhile', () => {
    const sim = make({ playerCount: 2 });
    sim.step();
    put(sim, 0, sim.stageRadius + 20, 0);
    expect(only(sim.step(), 'fall')).toHaveLength(1);
    expect(sim.players[0]!.body.state).toBe(FALLING);
    expect(only(run(sim, 1450), 'respawn')).toHaveLength(0);
    expect(only(run(sim, 80), 'respawn')).toHaveLength(1);
    const p = sim.players[0]!;
    expect(p.body.protectMs).toBeGreaterThan(900);
    const spot = sim.spots[0]!;
    put(sim, 0, spot.x, spot.y);
    expect(only(run(sim, 800), 'capture')).toHaveLength(0);
    expect(only(run(sim, 700), 'capture')).toHaveLength(1);
    expect(p.stats.falls).toBe(1);
  });

  it('credits whoever knocked them off', () => {
    const sim = make({ playerCount: 2 });
    sim.step();
    const R = sim.stageRadius;
    // On the far side from the light, which would throw p1 off by itself.
    const side = sim.spots[0]!.x > 0 ? -1 : 1;
    put(sim, 1, side * (R - 60), 0);
    put(sim, 0, side * (R - 220), 0);
    face(sim, 0, side, 0);
    sim.setInput(0, { seq: 1, go: true });
    const ev = run(sim, 700);
    expect(only(ev, 'hit')[0]).toMatchObject({ by: 'p0', to: 'p1' });
    expect(only(ev, 'fall')).toContainEqual({ e: 'fall', p: 'p1', by: 'p0' });
    expect(sim.players[0]!.stats).toMatchObject({ knockbacks: 1, knockoffs: 1 });
  });

  it('cannot happen by simply running into the edge for a moment', () => {
    const sim = make({ playerCount: 2 });
    sim.step();
    put(sim, 0, sim.stageRadius - 120, 0);
    face(sim, 0, 1, 0);
    sim.setInput(0, { seq: 1, go: true });
    expect(only(run(sim, 700), 'fall')).toHaveLength(0);
  });
});

describe('power-up cards', () => {
  const nextCard = (sim: Simulation) => {
    for (let i = 0; i < 30 * 12 && !sim.cards.length; i++) { park(sim); sim.step(); }
    return sim.cards[0]!;
  };

  it('keep appearing on stage, in every kind and never too many', () => {
    const kinds = new Set<string>();
    for (const playerCount of [2, 8] as const) {
      const sim = make({ playerCount, durationSec: 180 });
      const most = playerCount === 8 ? CONFIG.cards.maxLarge : CONFIG.cards.maxSmall;
      let seen = 0;
      while (sim.elapsedMs < 120_000) {
        park(sim);
        for (const c of only(sim.step(), 'card')) { seen++; kinds.add(c.kind); expect(Math.hypot(c.x, c.y)).toBeLessThan(sim.stageRadius - CONFIG.cards.radius); }
        expect(sim.cards.length).toBeLessThanOrEqual(most);
      }
      expect(seen).toBeGreaterThan(10);
    }
    expect([...kinds].sort()).toEqual([...CARD_KINDS].sort());
  });

  it('go to whoever touches them and wear off after the set time', () => {
    const sim = make({ playerCount: 2 });
    const card = nextCard(sim);
    put(sim, 0, card.x, card.y);
    expect(only(sim.step(), 'pickup')).toEqual([expect.objectContaining({ p: 'p0', id: card.id, kind: card.kind })]);
    expect(sim.cards).toHaveLength(0);
    const left = () => sim.players[0]!.body[`${card.kind}Ms`];
    expect(left()).toBe(CONFIG.cards.effectMs);
    expect(sim.players[1]!.body[`${card.kind}Ms`]).toBe(0);
    for (let t = 0; t < CONFIG.cards.effectMs - 200; t += TICK_MS) { park(sim); sim.step(); }
    expect(left()).toBeGreaterThan(0);
    for (let t = 0; t < 300; t += TICK_MS) { park(sim); sim.step(); }
    expect(left()).toBe(0);
  });

  it('disappear if nobody wants them', () => {
    const sim = make({ playerCount: 2 });
    const { id } = nextCard(sim);
    const gone: number[] = [];
    for (let t = 0; t < CONFIG.cards.lifeMs + 100; t += TICK_MS) { park(sim); gone.push(...only(sim.step(), 'cardOff').map((e) => e.id)); }
    expect(gone).toContain(id);
  });

  it('lose their effect in a fall', () => {
    const sim = make({ playerCount: 2 });
    sim.step();
    Object.assign(sim.players[0]!.body, { strengthMs: 6000, speedMs: 6000, shieldMs: 6000 });
    put(sim, 0, sim.stageRadius + 20, 0);
    run(sim, 1700);
    expect(sim.players[0]!.body).toMatchObject({ state: 0, strengthMs: 0, speedMs: 0, shieldMs: 0 });
  });

  it('stay away when the host turned them off, and in sudden death', () => {
    const without = make({ playerCount: 2, powerUps: false });
    expect(only(run(without, 20_000), 'card')).toHaveLength(0);
    const sim = make({ playerCount: 2 });
    nextCard(sim);
    sim.beginSuddenDeath(['p0', 'p1']);
    expect(sim.cards).toHaveLength(0);
    expect(only(run(sim, 10_000), 'card')).toHaveLength(0);
  });
});

describe('sudden death', () => {
  it('starts on a tie with only the tied sides, level around a golden light', () => {
    const sim = make({ playerCount: 3, durationSec: 30 });
    park(sim);
    sim.players[0]!.score = 20;
    sim.players[1]!.score = 20;
    sim.players[2]!.score = 10;
    const ev = run(sim, 30_100);
    expect(only(ev, 'sudden')).toEqual([{ e: 'sudden', ids: ['p0', 'p1'] }]);
    expect(sim.phase).toBe('suddenDeath');
    const [a, b] = sim.players.map((p) => Math.hypot(p.body.x, p.body.y));
    expect(a).toBeCloseTo(b!);
    run(sim, CONFIG.flow.suddenDeathIntroMs);
    expect(sim.spots[0]).toMatchObject({ kind: 'sudden', x: 0, y: 0 });
    put(sim, 1, 0, 0);
    run(sim, 400);
    expect(sim).toMatchObject({ phase: 'over', winner: 'p1', bySuddenDeath: true });
    expect(sim.players.map((p) => p.score)).toEqual([20, 20, 10]);
  });

  it('always ends, even if nobody moves', () => {
    const sim = make({ playerCount: 2, durationSec: 30 });
    park(sim);
    sim.spots.length = 0;
    for (let i = 0; i < 30 * 120 && sim.phase !== 'over'; i++) { sim.players.forEach((_, k) => sim.phase === 'playing' && put(sim, k, -300 + k * 600, 0)); sim.step(); }
    expect(sim.phase).toBe('over');
  });
});

describe('uneven teams', () => {
  it('multiplies the solo performer\u2019s points when balancing is on', () => {
    for (const [teamBalancing, want] of [[true, 15], [false, 10]] as const) {
      const sim = make({ competition: 'team', playerCount: 3, teamBalancing }, [0, 1, 1]);
      park(sim);
      sim.step();
      put(sim, 0, sim.spots[0]!.x, sim.spots[0]!.y);
      run(sim, 300);
      expect(sim.teamScores()).toEqual([want, 0]);
    }
  });
});

describe('every format', () => {
  const cases = (['chase', 'hold', 'double'] as GameMode[]).flatMap((mode) =>
    PLAYER_COUNTS.flatMap((playerCount) => (['individual', 'team'] as const).map((competition) => ({ mode, playerCount, competition }))));
  it.each(cases)('$mode, $playerCount performers, $competition: finishes with a clear winner', (c) => {
    const sim = make({ ...c, durationSec: 30 });
    const brains = sim.players.map((_, i) => new BotBrain(i, 'hard', new Rng(i + 1)));
    for (let t = 0; t < 30 * 100 && sim.phase !== 'over'; t++) {
      brains.forEach((b, i) => sim.setInput(i, { seq: t + 1, ...b.think(sim, TICK_MS) }));
      sim.step();
    }
    expect(sim.phase).toBe('over');
    const scores = sim.sideScores();
    expect(scores.get(sim.winner!)).toBe(Math.max(...scores.values()));
    if (c.competition === 'team') expect(sim.teamScores()[0] + sim.teamScores()[1]).toBe(sim.players.reduce((n, p) => n + p.score, 0));
  });
});

describe('bots', () => {
  it('get better with difficulty', () => {
    const wins = [0, 0];
    for (let seed = 1; seed <= 14; seed++) {
      const sim = make({ playerCount: 2, durationSec: 30 }, undefined, seed);
      const brains = [new BotBrain(0, 'easy', new Rng(seed)), new BotBrain(1, 'hard', new Rng(seed + 99))];
      while (sim.phase !== 'over') { brains.forEach((b, i) => sim.setInput(i, { seq: 1, ...b.think(sim, TICK_MS) })); sim.step(); }
      wins[Number(sim.winner!.slice(1))]!++;
    }
    expect(wins[1]).toBeGreaterThan(wins[0]! * 3);
  });
});

describe('best of several rounds', () => {
  const finish = (m: MatchTracker, scores: number[]) => {
    m.round++;
    const sim = new Simulation(m.settings, m.players, 1);
    scores.forEach((s, i) => { sim.players[i]!.score = s; });
    sim.winner = `p${scores.indexOf(Math.max(...scores))}`;
    return m.recordRound(sim);
  };
  const tracker = (rounds: 1 | 3 | 5, n: number) => new MatchTracker({ ...DEFAULT_SETTINGS, rounds },
    Array.from({ length: n }, (_, i) => ({ id: `p${i}`, nickname: `P${i}`, avatar: 'dex', isBot: false, team: 0 as TeamId })));

  it('stops as soon as someone has a majority', () => {
    const m = tracker(3, 2);
    finish(m, [20, 10]);
    expect(m.standing()).toBeNull();
    finish(m, [20, 10]);
    expect(m.standing()).toEqual(['p0']);
  });

  it('uses total points when round wins are split, then calls a decider', () => {
    const m = tracker(3, 3);
    finish(m, [30, 0, 0]);
    finish(m, [0, 40, 0]);
    finish(m, [0, 0, 20]);
    expect(m.standing()).toEqual(['p1']);
    const n = tracker(3, 3);
    finish(n, [30, 0, 0]);
    finish(n, [0, 30, 0]);
    finish(n, [0, 0, 20]);
    expect(n.standing()).toEqual(['p0', 'p1']);
  });

  it('adds up totals for the final card', () => {
    const m = tracker(3, 2);
    finish(m, [20, 10]);
    finish(m, [30, 10]);
    const card = m.finalCard('p0', false, [1, 1]);
    expect(card.ranking.map((r) => [r.playerId, r.points, r.roundWins])).toEqual([['p0', 50, 2], ['p1', 20, 0]]);
    expect(card.mvpId).toBe('p0');
  });
});
