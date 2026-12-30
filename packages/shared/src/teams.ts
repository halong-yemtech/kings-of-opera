import { CONFIG } from './config.ts';
import type { Rng } from './rng.ts';
import type { TeamId } from './types.ts';

export const TEAMS = [
  { id: 0 as TeamId, name: 'Team Treble', short: 'Treble', color: '#ff4d6d', deep: '#8f1734' },
  { id: 1 as TeamId, name: 'Team Bass', short: 'Bass', color: '#25b7ff', deep: '#0b4f8a' },
] as const;

/** Allowed [small, large] split for a performer count: 3 -> [1, 2], 8 -> [4, 4]. */
export const teamSplit = (count: number): [number, number] => [Math.floor(count / 2), Math.ceil(count / 2)];

export const teamSizes = (teams: readonly TeamId[]): [number, number] => {
  const ones = teams.filter((t) => t === 1).length;
  return [teams.length - ones, ones];
};

export function teamsAreValid(teams: readonly TeamId[]): boolean {
  const [a, b] = teamSizes(teams);
  const [lo, hi] = teamSplit(teams.length);
  return Math.min(a, b) === lo && Math.max(a, b) === hi;
}

/** Random split into the two allowed sizes. Which team is the smaller one is random too. */
export function shuffleTeams<T extends string>(ids: readonly T[], rng: Rng): Record<T, TeamId> {
  const order = rng.shuffle(ids);
  const [lo] = teamSplit(ids.length);
  const small: TeamId = rng.chance(0.5) ? 0 : 1;
  const out = {} as Record<T, TeamId>;
  order.forEach((id, i) => { out[id] = i < lo ? small : ((1 - small) as TeamId); });
  return out;
}

/** Points multiplier per team. Only the smaller team is ever boosted. */
export function teamMultipliers(sizes: [number, number], enabled: boolean): [number, number] {
  const [a, b] = sizes;
  if (!enabled || a === b || a === 0 || b === 0) return [1, 1];
  const ratio = Math.max(a, b) / Math.min(a, b);
  const m = Math.min(CONFIG.teams.maxMultiplier, 1 + (ratio - 1) * CONFIG.teams.balanceStrength);
  return a < b ? [m, 1] : [1, m];
}
