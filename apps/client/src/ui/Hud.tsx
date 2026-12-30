import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as Ptr } from 'react';
import { ACTIVE, BENCHED, CARD_KINDS, CONFIG, TEAMS, getCharacter } from '@spotlight/shared';
import { CARD_COLOR, CARD_NAME } from '../art/props.ts';
import { audio } from '../audio/AudioEngine.ts';
import { controls } from '../game/controls.ts';
import { stageHost } from '../game/StageHost.ts';
import { leaveRoom } from '../net/connection.ts';
import { useApp, useMe } from '../state/store.ts';
import { Button, CardArt, Icon, Modal, Portrait, TeamBadge, useFrame } from './bits.tsx';

const clockText = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Does this device have a touch screen worth showing a run button on? */
function useTouch(): boolean {
  const [touch, setTouch] = useState(() => matchMedia('(pointer: coarse)').matches);
  useEffect(() => {
    const on = (): void => setTouch(true);
    addEventListener('touchstart', on, { once: true, passive: true });
    return () => removeEventListener('touchstart', on);
  }, []);
  return touch;
}

export function Hud() {
  const { room, setup, hud, session } = useApp();
  const me = useMe();
  const touch = useTouch();
  if (!room || !setup) return null;
  const team = setup.settings.competition === 'team';
  const local = setup.players.findIndex((p) => p.id === session?.playerId);
  const { rounds } = setup.settings;
  const live = room.phase === 'playing' || room.phase === 'suddenDeath';
  const urgent = live && !hud.sudden && hud.seconds <= 10;
  const frame = stageHost.frame;
  const benched = local >= 0 && hud.sudden && frame?.actors[local]?.state === BENCHED;
  return (
    <div className={`hud ${urgent ? 'urgent' : ''}`}>
      {local >= 0 && touch && <TouchZone />}
      <div className="clock" role="timer" aria-label="Time left">
        <strong>{hud.sudden ? 'SUDDEN DEATH' : clockText(room.phase === 'countdown' ? setup.settings.durationSec : hud.seconds)}</strong>
        {rounds > 1 && <span>Round {setup.round} of {rounds}</span>}
      </div>
      {urgent && hud.seconds > 0 && <div className="last-ten" key={hud.seconds} aria-hidden="true">{hud.seconds}</div>}
      {team ? <TeamScores /> : <Leaderboard local={local} />}
      <Tools />
      {live && hud.sudden && (
        <div className="banner sudden" key="sudden"><strong>Sudden death</strong><span>{benched || local < 0 ? 'It\u2019s tied. Watch the leaders settle it.' : 'First one into the golden light wins.'}</span></div>
      )}
      {room.phase === 'curtain' && <div className="banner"><strong>Curtain!</strong></div>}
      {local < 0 && <p className="watching">{me ? 'You\u2019re watching. Your spot opens up in the next match.' : 'Watching'}</p>}
      {local >= 0 && (
        <div className="deck">
          <Effects local={local} />
          {!touch && <p className="go-hint"><kbd>Space</kbd> Hold to run where your arrow points</p>}
        </div>
      )}
    </div>
  );
}

function Leaderboard({ local }: { local: number }) {
  const { setup, hud, room } = useApp();
  const best = Math.max(...hud.scores, 0);
  const rows = setup!.players.map((p, i) => ({ ...p, i, score: hud.scores[i] ?? 0 })).sort((a, b) => b.score - a.score || a.i - b.i);
  return (
    <ol className="board" aria-label="Scores">
      {rows.map((p) => {
        const wins = room!.roundWins[p.id] ?? 0;
        return (
          <li key={p.id} className={`${p.i === local ? 'mine' : ''} ${best > 0 && p.score === best ? 'lead' : ''}`} style={{ '--c': getCharacter(p.avatar).color } as CSSProperties}>
            <Portrait id={p.avatar} bust /><span>{p.nickname}</span>{wins > 0 && <i className="pips">{'\u2605'.repeat(wins)}</i>}<strong key={p.score}>{p.score}</strong>
          </li>
        );
      })}
    </ol>
  );
}

function TeamScores() {
  const { setup, hud, room } = useApp();
  return (
    <>
      {TEAMS.map((t) => {
        const ahead = hud.teamScores[t.id] > hud.teamScores[1 - t.id]!;
        const wins = room!.roundWins[`t${t.id}`] ?? 0;
        const boost = setup!.teamMultipliers[t.id];
        return (
          <div key={t.id} className={`plate plate-${t.id} ${ahead ? 'lead' : ''}`} aria-label={`${t.name}: ${hud.teamScores[t.id]}`}>
            <TeamBadge team={t.id} />
            <strong key={hud.teamScores[t.id]}>{hud.teamScores[t.id]}</strong>
            <div className="plate-side">
              <span>{t.short}{boost > 1 && ` \u00d7${boost}`}{wins > 0 && <i className="pips">{'\u2605'.repeat(wins)}</i>}</span>
              <ul>{setup!.players.map((p, i) => p.team === t.id && <li key={p.id} title={p.nickname}><Portrait id={p.avatar} bust /><b>{hud.scores[i] ?? 0}</b></li>)}</ul>
            </div>
          </div>
        );
      })}
    </>
  );
}

function Tools() {
  const { prefs, setPrefs, ping, link } = useApp();
  const [full, setFull] = useState(() => document.fullscreenElement !== null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const on = (): void => setFull(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const quality = link !== 'online' ? 0 : ping === null ? 2 : ping < 80 ? 3 : ping < 180 ? 2 : 1;
  const toggle = async (): Promise<void> => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { /* Refused by the browser. */ }
  };
  return (
    <div className="tools">
      <span className={`signal q${quality}`} role="img" aria-label={link === 'online' ? `Connected, ${ping ?? '?'} ms` : 'Reconnecting'} title={ping === null ? '' : `${ping} ms`}><i /><i /><i /></span>
      <button type="button" aria-label={prefs.muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setPrefs({ muted: !prefs.muted })}><Icon name={prefs.muted ? 'muted' : 'sound'} /></button>
      {document.fullscreenEnabled && <button type="button" aria-label={full ? 'Leave fullscreen' : 'Fullscreen'} onClick={() => void toggle()}><Icon name={full ? 'unfull' : 'full'} /></button>}
      <button type="button" aria-label="Leave match" onClick={() => setLeaving(true)}><Icon name="exit" /></button>
      {leaving && (
        <Modal title="Leave the match?" onClose={() => setLeaving(false)} className="small">
          <p>You{'\u2019'}ll give up your spot in this room.</p>
          <div className="modal-actions">
            <Button onClick={(e) => (e.currentTarget.closest('dialog') as HTMLDialogElement).close()}>Keep playing</Button>
            <Button look="velvet" onClick={() => void leaveRoom()}>Leave</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Card effects running on this player, read straight from the predicted body. */
function Effects({ local }: { local: number }) {
  const ref = useRef<HTMLUListElement>(null);
  useFrame(() => {
    const b = stageHost.frame?.actors[local];
    CARD_KINDS.forEach((kind, i) => {
      const el = ref.current?.children[i] as HTMLElement | undefined;
      const left = b?.state === ACTIVE ? b[`${kind}Ms`] : 0;
      el?.classList.toggle('on', left > 0);
      el?.style.setProperty('--k', String(left / CONFIG.cards.effectMs));
    });
  });
  return (
    <ul className="effects" ref={ref} aria-hidden="true">
      {CARD_KINDS.map((kind) => (
        <li key={kind} data-kind={kind} style={{ '--c': CARD_COLOR[kind] } as CSSProperties}><CardArt kind={kind} /><div><b>{CARD_NAME[kind]}</b><i /></div></li>
      ))}
    </ul>
  );
}

/** On touch screens the whole stage is the button. The round one only shows where a thumb might rest. */
function TouchZone() {
  const button = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Set<number>());
  useEffect(() => () => controls.release(), []);
  const down = (e: Ptr): void => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.add(e.pointerId);
    button.current!.classList.add('on');
    controls.press();
  };
  const up = (e: Ptr): void => {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size) return;
    button.current!.classList.remove('on');
    controls.release();
  };
  return (
    <div className="go-zone" role="button" aria-label="Hold to run" data-testid="go" onPointerDown={down} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}>
      <div className="go-btn" ref={button}><span>Run</span></div>
    </div>
  );
}

/** 3, 2, 1, GO! on the server's clock, so every screen flips together. */
export function Countdown() {
  const { setup, session } = useApp();
  const [n, setN] = useState(4);
  const last = useRef(4);
  const touch = useTouch();
  useFrame(() => {
    const left = stageHost.countdownLeft();
    const next = left <= 0 ? 0 : Math.ceil(left / 1000);
    if (next !== last.current) { last.current = next; setN(next); if (next <= 3) audio.count(next); }
  });
  const mine = setup?.players.find((p) => p.id === session?.playerId);
  const team = setup?.settings.competition === 'team' && mine ? TEAMS[mine.team] : null;
  return (
    <div className="countdown" role="status">
      <strong key={n}>{n > 3 ? 'Places!' : n === 0 ? 'GO!' : n}</strong>
      {mine && <p>{team ? <><TeamBadge team={team.id} /> You{'\u2019'}re on {team.name}</> : <>You{'\u2019'}re {getCharacter(mine.avatar).name}</>}{touch && <small>Press and hold anywhere to run where your arrow points</small>}</p>}
    </div>
  );
}
