import { leaders, pickMvp, rankPlayers } from './scoring.ts';
import type { Simulation } from './simulation.ts';
import { emptyStats, type GameSettings, type PlayerStats, type RankRow, type ResultsCard, type TeamId, type TeamRow } from './types.ts';

export interface MatchPlayer { id: string; nickname: string; avatar: string; isBot: boolean; team: TeamId }

const addStats = (a: PlayerStats, b: PlayerStats): PlayerStats => ({
  captures: a.captures + b.captures,
  goldCaptures: a.goldCaptures + b.goldCaptures,
  spotlightMs: a.spotlightMs + b.spotlightMs,
  knockbacks: a.knockbacks + b.knockbacks,
  knockoffs: a.knockoffs + b.knockoffs,
  falls: a.falls + b.falls,
});

/** Carries scores, statistics and round wins from one round to the next. */
export class MatchTracker {
  round = 0;
  durationMs = 0;
  readonly roundWins = new Map<string, number>();
  private readonly totals = new Map<string, { points: number; stats: PlayerStats }>();

  constructor(readonly settings: GameSettings, readonly players: readonly MatchPlayer[]) {
    for (const p of players) {
      this.totals.set(p.id, { points: 0, stats: emptyStats() });
      this.roundWins.set(this.sideOf(p), 0);
    }
  }

  sideOf(p: { id: string; team: TeamId }): string {
    return this.settings.competition === 'team' ? `t${p.team}` : p.id;
  }

  get roundsToWin(): number { return Math.ceil(this.settings.rounds / 2); }

  totalPoints(side: string): number {
    return this.players.reduce((n, p) => n + (this.sideOf(p) === side ? this.totals.get(p.id)!.points : 0), 0);
  }

  /** Bank a finished round and return its results card. */
  recordRound(sim: Simulation): ResultsCard {
    const winner = sim.winner!;
    this.durationMs += sim.elapsedMs;
    this.roundWins.set(winner, (this.roundWins.get(winner) ?? 0) + 1);
    for (const p of sim.players) {
      const t = this.totals.get(p.id)!;
      t.points += p.score;
      t.stats = addStats(t.stats, p.stats);
    }
    const byId = new Map(sim.players.map((p) => [p.id, { points: p.score, stats: p.stats }]));
    return this.card('round', winner, sim.bySuddenDeath, byId, sim.elapsedMs, sim.multipliers);
  }

  /**
   * The sides still able to claim the match. One entry means the match is
   * decided, several mean a tie-break, null means play another round.
   */
  standing(): string[] | null {
    const best = Math.max(...this.roundWins.values());
    if (best < this.roundsToWin && this.round < this.settings.rounds) return null;
    const top = leaders(this.roundWins);
    if (top.length === 1) return top;
    // Three-way splits happen in free-for-all: total points separate them.
    return leaders(new Map(top.map((s) => [s, this.totalPoints(s)])));
  }

  finalCard(winner: string, bySuddenDeath: boolean, multipliers: [number, number]): ResultsCard {
    return this.card('match', winner, bySuddenDeath, this.totals, this.durationMs, multipliers);
  }

  private card(
    scope: 'round' | 'match', winner: string, bySuddenDeath: boolean,
    data: ReadonlyMap<string, { points: number; stats: PlayerStats }>, durationMs: number, multipliers: [number, number],
  ): ResultsCard {
    const isTeam = this.settings.competition === 'team';
    const winnerIds = this.players.filter((p) => this.sideOf(p) === winner).map((p) => p.id);
    const rows: Omit<RankRow, 'rank'>[] = this.players.map((p) => ({
      playerId: p.id, nickname: p.nickname, avatar: p.avatar, isBot: p.isBot, team: p.team,
      points: data.get(p.id)!.points, stats: { ...data.get(p.id)!.stats }, roundWins: this.roundWins.get(this.sideOf(p)) ?? 0,
    }));
    const teams: TeamRow[] | null = isTeam
      ? ([0, 1] as const).map((team) => ({
          team,
          points: rows.filter((r) => r.team === team).reduce((n, r) => n + r.points, 0),
          roundWins: this.roundWins.get(`t${team}`) ?? 0,
          size: rows.filter((r) => r.team === team).length,
          multiplier: multipliers[team],
        }))
      : null;
    return {
      scope, round: this.round, winner, winnerIds, bySuddenDeath, teams, durationMs,
      ranking: rankPlayers(rows, scope, winnerIds, !isTeam),
      mvpId: pickMvp(rows),
    };
  }
}
