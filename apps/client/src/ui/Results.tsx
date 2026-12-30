import { useEffect, useState, type CSSProperties } from 'react';
import { TEAMS, getCharacter, type ResultsCard, type RoomState } from '@spotlight/shared';
import { clock, leaveRoom, request } from '../net/connection.ts';
import { app, useApp, useMe } from '../state/store.ts';
import { Button, Icon, Portrait, TeamBadge } from './bits.tsx';

const headline = (c: ResultsCard): string =>
  c.teams ? TEAMS[Number(c.winner.slice(1)) as 0 | 1].name : c.ranking.find((r) => r.playerId === c.winner)?.nickname ?? '';
const length = (ms: number): string => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function Results() {
  const { room, session } = useApp();
  const me = useMe();
  const card = room?.results;
  if (!room || !card) return null;
  const final = card.scope === 'match';
  const best = card.ranking.find((r) => r.playerId === card.mvpId);
  const { rounds } = room.settings;
  return (
    <main className={`results ${final ? 'final' : ''}`}>
      <section className="results-card paper" aria-label={final ? 'Final results' : `Round ${card.round} results`}>
        <header>
          <small>{final ? 'Final bow' : `Round ${card.round} of ${rounds}`}</small>
          <h2>{headline(card)} {card.teams || card.winnerIds[0] !== session?.playerId ? 'wins' : 'wins. That\u2019s you'}!</h2>
          {card.bySuddenDeath && <p className="note">Settled in sudden death</p>}
        </header>
        {card.teams && (
          <div className="team-totals">
            {card.teams.map((t) => (
              <div key={t.team} className={`plate-${t.team} ${card.winner === `t${t.team}` ? 'won' : ''}`}>
                <TeamBadge team={t.team} /><span>{TEAMS[t.team].short}{t.multiplier > 1 && ` \u00d7${t.multiplier}`}</span><strong>{t.points}</strong>
                {rounds > 1 && <i className="pips">{'\u2605'.repeat(t.roundWins)}{'\u2606'.repeat(Math.max(0, Math.ceil(rounds / 2) - t.roundWins))}</i>}
              </div>
            ))}
          </div>
        )}
        <div className="table-wrap">
          <table>
            <thead><tr><th scope="col"><span className="sr">Rank</span></th><th scope="col">Performer</th><th scope="col">Points</th>{rounds > 1 && !card.teams && <th scope="col">Rounds</th>}<th scope="col">Lights</th><th scope="col">In light</th><th scope="col">Knocks</th><th scope="col">Falls</th></tr></thead>
            <tbody>
              {card.ranking.map((r) => (
                <tr key={r.playerId} className={`${r.playerId === session?.playerId ? 'mine' : ''} ${card.winnerIds.includes(r.playerId) ? 'won' : ''}`}>
                  <td className="rank">{r.rank}</td>
                  <th scope="row"><div className="who"><i className="chip" style={{ '--c': getCharacter(r.avatar).color } as CSSProperties}><Portrait id={r.avatar} bust /></i>{card.teams && <TeamBadge team={r.team} />}<span>{r.nickname}</span></div></th>
                  <td className="pts">{r.points}</td>
                  {rounds > 1 && !card.teams && <td>{r.roundWins}</td>}
                  <td>{r.stats.captures}</td><td>{(r.stats.spotlightMs / 1000).toFixed(1)}s</td><td>{r.stats.knockbacks}</td><td>{r.stats.falls}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="results-foot">
          {best && (
            <p className="mvp"><i className="chip" style={{ '--c': getCharacter(best.avatar).color } as CSSProperties}><Portrait id={best.avatar} bust eyes="happy" mouth="wide" /></i>
              <span><b>Most valuable performer</b>{best.nickname}</span></p>
          )}
          <p className="lasted"><b>{final ? 'Match length' : 'Round length'}</b>{length(card.durationMs)}</p>
        </div>
        {final ? <FinalActions room={room} host={me?.isHost ?? false} /> : <NextRound endsAt={room.phaseEndsAt} host={me?.isHost ?? false} />}
      </section>
    </main>
  );
}

function NextRound({ endsAt, host }: { endsAt: number | null; host: boolean }) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const tick = (): void => setLeft(Math.max(0, Math.ceil(((endsAt ?? 0) - clock.now()) / 1000)));
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [endsAt]);
  return <div className="results-actions"><p role="status">Continuing in {left}</p>{host && <Button look="gold" onClick={() => void request('match:next')}>Continue now</Button>}</div>;
}

function FinalActions({ room, host }: { room: RoomState; host: boolean }) {
  const team = room.settings.competition === 'team';
  const toLobby = (tab: 'cast' | 'setup'): void => { app().set({ lobbyTab: tab }); void request('match:lobby'); };
  return (
    <div className="results-actions">
      {team && (
        <p className="next-teams">Next match: {TEAMS.map((t) => (
          <span key={t.id}><TeamBadge team={t.id} />{room.members.filter((m) => m.team === t.id).map((m) => m.nickname).join(', ')}</span>
        ))}</p>
      )}
      {host ? (
        <>
          <Button look="gold" big onClick={() => void request('match:start')}>Play again</Button>
          <Button onClick={() => toLobby('setup')}><Icon name="gear" /> Change settings</Button>
          {team && <Button onClick={() => void request('lobby:shuffle')}><Icon name="swap" /> Shuffle teams</Button>}
          <Button onClick={() => toLobby('cast')}>Return to lobby</Button>
        </>
      ) : <p role="status">Waiting for the host to pick what{'\u2019'}s next</p>}
      <Button look="velvet" onClick={() => void leaveRoom()}><Icon name="exit" /> Leave room</Button>
    </div>
  );
}
