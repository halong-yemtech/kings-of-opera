/** Headless bot matches: a quick look at pace and balance after changing config.ts. */
import { BotBrain, DEFAULT_SETTINGS, PLAYER_COUNTS, Rng, Simulation, TICK_MS, type BotLevel, type GameMode, type GameSettings, type SimEvent } from '../packages/shared/src/index.ts';

export function playBots(settings: GameSettings, seed: number, levels: BotLevel[]) {
  const n = settings.playerCount;
  const sim = new Simulation(settings, Array.from({ length: n }, (_, i) => ({ id: `p${i}`, team: (i % 2) as 0 | 1 })), seed);
  const brains = sim.players.map((_, i) => new BotBrain(i, levels[i % levels.length]!, new Rng(seed * 31 + i)));
  const events: SimEvent[] = [];
  sim.start();
  let guard = 0;
  while (sim.phase !== 'over' && guard++ < 30 * 400) {
    brains.forEach((b, i) => sim.setInput(i, { seq: sim.tick + 1, ...b.think(sim, TICK_MS) }));
    events.push(...sim.step());
  }
  return { sim, events };
}

if (process.argv[1]?.endsWith('simulate.ts')) {
  const rows: Record<string, unknown>[] = [];
  for (const mode of ['chase', 'hold', 'double'] as GameMode[]) for (const playerCount of PLAYER_COUNTS) {
    const N = 8;
    const sum = { captures: 0, falls: 0, hits: 0, dashes: 0, sudden: 0, top: 0, ms: 0 };
    for (let s = 1; s <= N; s++) {
      const t0 = performance.now();
      const { sim, events } = playBots({ ...DEFAULT_SETTINGS, mode, playerCount }, s, ['normal']);
      sum.ms += (performance.now() - t0) / sim.tick;
      for (const e of events) {
        if (e.e === 'capture') sum.captures++;
        if (e.e === 'fall') sum.falls++;
        if (e.e === 'hit') sum.hits++;
        if (e.e === 'dash') sum.dashes++;
        if (e.e === 'sudden') sum.sudden++;
      }
      sum.top += Math.max(...sim.players.map((p) => p.score));
    }
    rows.push({ mode, playerCount, captures: sum.captures / N, topScore: sum.top / N, hits: sum.hits / N, falls: sum.falls / N, dashes: sum.dashes / N, suddenDeaths: `${sum.sudden}/${N}`, msPerTick: +(sum.ms / N).toFixed(4) });
  }
  console.table(rows);
  const wins: Record<string, number> = { easy: 0, normal: 0, hard: 0 };
  for (let s = 1; s <= 40; s++) {
    const { sim } = playBots({ ...DEFAULT_SETTINGS, playerCount: 3 }, s, ['easy', 'normal', 'hard']);
    wins[(['easy', 'normal', 'hard'] as const)[sim.players.findIndex((p) => p.id === sim.winner)]!]!++;
  }
  console.log('Wins in 40 three-way matches', wins);
}
