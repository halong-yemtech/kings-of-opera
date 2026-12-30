import { describe, expect, it } from 'vitest';
import {
  PLAYER_COUNTS, Rng, awardPoints, cleanCode, cleanInput, cleanNickname, cleanSettingsPatch, emptyStats,
  insideFraction, leaders, placeLight, rankPlayers, resolveCapture, safeRespawn, shuffleTeams, spawnPoints,
  stageRadiusFor, teamMultipliers, teamSizes, teamsAreValid, type TeamId,
} from '../src/index.ts';

describe('team assignment', () => {
  it.each([[2, [1, 1]], [3, [1, 2]], [4, [2, 2]], [6, [3, 3]], [8, [4, 4]]])('splits %i performers into %j', (n, want) => {
    const ids = Array.from({ length: n as number }, (_, i) => `p${i}`);
    for (let seed = 0; seed < 50; seed++) {
      const teams = Object.values(shuffleTeams(ids, new Rng(seed))) as TeamId[];
      expect([...teamSizes(teams)].sort()).toEqual(want);
      expect(teamsAreValid(teams)).toBe(true);
    }
  });

  it('actually shuffles', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const seen = new Set(Array.from({ length: 40 }, (_, s) => JSON.stringify(shuffleTeams(ids, new Rng(s)))));
    expect(seen.size).toBeGreaterThan(3);
  });

  it('rejects lopsided teams', () => {
    expect(teamsAreValid([0, 0, 0, 1])).toBe(false);
    expect(teamsAreValid([0, 0, 0])).toBe(false);
  });

  it('boosts only the smaller team, and only when asked', () => {
    expect(teamMultipliers([1, 2], true)).toEqual([1.5, 1]);
    expect(teamMultipliers([2, 1], true)).toEqual([1, 1.5]);
    expect(teamMultipliers([1, 2], false)).toEqual([1, 1]);
    expect(teamMultipliers([4, 4], true)).toEqual([1, 1]);
  });
});

describe('scoring', () => {
  it('rounds multiplied points', () => {
    expect(awardPoints(10, 1.5)).toBe(15);
    expect(awardPoints(25, 1.5)).toBe(38);
  });

  it('finds every tied leader', () => {
    expect(leaders(new Map([['a', 10], ['b', 30], ['c', 30]]))).toEqual(['b', 'c']);
    expect(leaders(new Map([['a', 0], ['b', 0]]))).toEqual(['a', 'b']);
  });

  const row = (playerId: string, points: number, roundWins = 0) =>
    ({ playerId, nickname: playerId, avatar: 'dex', isBot: false, team: 0 as TeamId, points, roundWins, stats: emptyStats() });

  it('shares ranks on equal points and skips the next one', () => {
    const r = rankPlayers([row('a', 10), row('b', 30), row('c', 10), row('d', 0)], 'round', ['b'], true);
    expect(r.map((x) => [x.playerId, x.rank])).toEqual([['b', 1], ['a', 2], ['c', 2], ['d', 4]]);
  });

  it('puts a sudden-death winner above the performer they tied with', () => {
    const r = rankPlayers([row('a', 30), row('b', 30)], 'round', ['b'], true);
    expect(r.map((x) => [x.playerId, x.rank])).toEqual([['b', 1], ['a', 2]]);
  });
});

describe('spotlight capture', () => {
  it('needs the full time inside', () => {
    expect(resolveCapture([{ index: 0, progressMs: 299, distance: 0 }], 300, 0)).toBeNull();
    expect(resolveCapture([{ index: 0, progressMs: 300, distance: 0 }], 300, 0)).toBe(0);
  });

  it('gives a same-tick finish to whoever entered first', () => {
    const all = [{ index: 0, progressMs: 304, distance: 5 }, { index: 1, progressMs: 318, distance: 60 }];
    expect(resolveCapture(all, 300, 0)).toBe(1);
    expect(resolveCapture([...all].reverse(), 300, 0)).toBe(1);
  });

  it('breaks an exact tie by distance, then by coin, never by join order', () => {
    expect(resolveCapture([{ index: 0, progressMs: 310, distance: 40 }, { index: 1, progressMs: 310, distance: 10 }], 300, 0)).toBe(1);
    const even = [{ index: 0, progressMs: 310, distance: 10 }, { index: 1, progressMs: 310, distance: 10 }];
    expect(resolveCapture(even, 300, 0.1)).toBe(0);
    expect(resolveCapture(even, 300, 0.9)).toBe(1);
  });

  it('measures how much of a step was inside the circle', () => {
    expect(insideFraction(0, 0, 5, 0, 0, 0, 10)).toBe(1);
    expect(insideFraction(-20, 0, 0, 0, 0, 0, 10)).toBeCloseTo(0.5);
    expect(insideFraction(0, 0, 20, 0, 0, 0, 10)).toBe(0);
  });
});

describe('stage', () => {
  it('grows with the number of performers', () => {
    const radii = PLAYER_COUNTS.map(stageRadiusFor);
    expect([...radii].sort((a, b) => a - b)).toEqual(radii);
    expect(new Set(radii).size).toBe(radii.length);
  });

  it('keeps lights fully on stage, apart and away from the last one', () => {
    for (let seed = 0; seed < 300; seed++) {
      const rng = new Rng(seed);
      const others = [{ x: 120, y: 0, r: 80 }];
      const p = placeLight({ stageRadius: 385, radius: 80, rng, previous: { x: -100, y: 50 }, others, sides: [[{ x: 0, y: 200 }], [{ x: 0, y: -200 }]] });
      expect(Math.hypot(p.x, p.y) + 80).toBeLessThanOrEqual(385);
      expect(Math.hypot(p.x - 120, p.y)).toBeGreaterThanOrEqual(160);
    }
  });

  it('respawns far from opponents', () => {
    const foes = [{ x: 200, y: 0 }, { x: 180, y: 60 }];
    const p = safeRespawn(385, foes, [], new Rng(1));
    for (const f of foes) expect(Math.hypot(p.x - f.x, p.y - f.y)).toBeGreaterThan(200);
  });

  it('spaces start marks evenly', () => {
    const pts = spawnPoints(8, 500);
    const d = pts.map((p, i) => Math.hypot(p.x - pts[(i + 1) % 8]!.x, p.y - pts[(i + 1) % 8]!.y));
    expect(Math.max(...d) - Math.min(...d)).toBeLessThan(0.001);
  });
});

describe('validation', () => {
  it('cleans nicknames', () => {
    expect(cleanNickname('  Mia \n  Bella ')).toBe('Mia Bella');
    expect(cleanNickname('\u202Eevil\u200b')).toBe('evil');
    expect(cleanNickname('x'.repeat(99))).toHaveLength(14);
    expect(cleanNickname('   ')).toBeNull();
    expect(cleanNickname({})).toBeNull();
  });

  it('cleans room codes', () => {
    expect(cleanCode('abc-def')).toBe('ABCDEF');
    expect(cleanCode('ABC')).toBeNull();
    expect(cleanCode('ABCDE0')).toBeNull();
  });

  it('refuses unknown settings and values', () => {
    expect(cleanSettingsPatch({ mode: 'hold', rounds: 3 })).toEqual({ mode: 'hold', rounds: 3 });
    expect(cleanSettingsPatch({ mode: 'cheat' })).toBeNull();
    expect(cleanSettingsPatch({ score: 999 })).toBeNull();
    expect(cleanSettingsPatch({ constructor: 1 })).toBeNull();
    expect(cleanSettingsPatch({ durationSec: 9999 })).toBeNull();
  });

  it('normalises input and drops anything extra', () => {
    const i = cleanInput({ seq: 1, mx: 100, my: 0, dash: 1, x: 5, score: 9 });
    expect(i).toEqual({ seq: 1, mx: 1, my: 0, dash: false });
    expect(cleanInput({ seq: 1, mx: NaN, my: 0 })).toBeNull();
    expect(cleanInput({ seq: 1, mx: Infinity, my: 0 })).toBeNull();
    expect(cleanInput({ seq: -1, mx: 0, my: 0 })).toBeNull();
    expect(cleanInput(null)).toBeNull();
  });
});
