import type { PlayerStats, RankRow, TeamId } from './types.ts';

/** 't0' / 't1' in team play, the player's own id otherwise. */
export const sideKey = (playerId: string, team: TeamId, isTeamGame: boolean): string =>
  isTeamGame ? `t${team}` : playerId;

export const awardPoints = (base: number, multiplier: number): number => Math.round(base * multiplier);

/** Every side sharing the top score. More than one means sudden death. */
export function leaders(scores: ReadonlyMap<string, number>): string[] {
  let top = -Infinity;
  let out: string[] = [];
  for (const [side, score] of scores) {
    if (score > top) { top = score; out = [side]; }
    else if (score === top) out.push(side);
  }
  return out;
}

export interface CaptureCandidate { index: number; progressMs: number; distance: number }

/**
 * Decide who takes the light when several performers finish in the same tick.
 * Progress is measured from the exact moment each one crossed the circle, so
 * the longest time inside wins, then whoever stands closest to the centre.
 * A perfect tie goes to `coin`, a number in [0, 1).
 */
export function resolveCapture(all: readonly CaptureCandidate[], neededMs: number, coin: number): number | null {
  const done = all.filter((c) => c.progressMs >= neededMs - 1e-6);
  if (done.length === 0) return null;
  const longest = Math.max(...done.map((c) => c.progressMs));
  const first = done.filter((c) => longest - c.progressMs < 0.01);
  const nearest = Math.min(...first.map((c) => c.distance));
  const tied = first.filter((c) => c.distance - nearest < 0.01);
  return tied[Math.min(tied.length - 1, Math.floor(coin * tied.length))]!.index;
}

/**
 * How much of a step from (x0,y0) to (x1,y1) was spent inside the circle,
 * counted back from the end of the step. 0 if the step ends outside.
 */
export function insideFraction(
  x0: number, y0: number, x1: number, y1: number, cx: number, cy: number, r: number,
): number {
  if (Math.hypot(x1 - cx, y1 - cy) > r) return 0;
  if (Math.hypot(x0 - cx, y0 - cy) <= r) return 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const fx = x0 - cx;
  const fy = y0 - cy;
  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - 4 * a * c;
  if (a === 0 || disc < 0) return 0;
  const enter = (-b - Math.sqrt(disc)) / (2 * a);
  return Math.min(1, Math.max(0, 1 - enter));
}

export const mvpScore = (points: number, s: PlayerStats): number =>
  points + s.knockoffs * 4 + s.knockbacks * 0.5 + s.goldCaptures * 3 - s.falls * 2;

type Rankable = Omit<RankRow, 'rank'>;

/**
 * Order performers and number them. Equal scores share a rank. Performers in
 * `winners` are placed first, which is how a sudden-death win shows up even
 * though it awards no points.
 */
export function rankPlayers(rows: readonly Rankable[], scope: 'round' | 'match', winners: readonly string[], soloWinner: boolean): RankRow[] {
  const won = (r: Rankable): number => (soloWinner && winners.includes(r.playerId) ? 1 : 0);
  const main = (a: Rankable, b: Rankable): number =>
    won(b) - won(a) || (scope === 'match' && soloWinner ? b.roundWins - a.roundWins : 0) || b.points - a.points;
  const sorted = [...rows].sort((a, b) =>
    main(a, b) || b.stats.captures - a.stats.captures || b.stats.knockbacks - a.stats.knockbacks || a.stats.falls - b.stats.falls);
  const out: RankRow[] = [];
  sorted.forEach((row, i) => {
    const prev = sorted[i - 1];
    out.push({ ...row, rank: prev && main(prev, row) === 0 ? out[i - 1]!.rank : i + 1 });
  });
  return out;
}

export function pickMvp(rows: readonly { playerId: string; points: number; stats: PlayerStats }[]): string | null {
  let best: string | null = null;
  let top = -Infinity;
  for (const r of rows) {
    const s = mvpScore(r.points, r.stats);
    if (s > top) { top = s; best = r.playerId; }
  }
  return best;
}
