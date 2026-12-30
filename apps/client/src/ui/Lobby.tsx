import QRCode from 'qrcode';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  CHARACTERS, CONFIG, DURATIONS, PLAYER_COUNTS, ROUND_OPTIONS, TEAMS, getCharacter, teamMultipliers, teamSizes,
  type GameMode, type GameSettings, type RoomMember, type RoomState,
} from '@spotlight/shared';
import { audio } from '../audio/AudioEngine.ts';
import { inviteLink, leaveRoom, request } from '../net/connection.ts';
import { app, useApp, useMe } from '../state/store.ts';
import { Button, Icon, Modal, Pick, Portrait, TeamBadge } from './bits.tsx';

export const MODES: { id: GameMode; name: string; line: string; art: ReactNode }[] = [
  { id: 'chase', name: 'Spotlight Chase', line: 'First to stand in the light takes 10 points. Then it moves.', art: <><ellipse cx="30" cy="38" rx="17" ry="8" /><path d="M24 4h12l11 34H13Z" opacity=".5" /></> },
  { id: 'hold', name: 'Hold the Light', line: '2 points for every second it\u2019s yours alone.', art: <><ellipse cx="30" cy="38" rx="22" ry="10" /><path d="M23 4h14l15 34H8Z" opacity=".5" /><path d="M30 28v10l7 4" fill="none" stroke="#2a1030" strokeWidth="3" /></> },
  { id: 'double', name: 'Double Spotlight', line: 'Two lights at once. Gold ones pay 25. Best with 6 or 8.', art: <><ellipse cx="15" cy="40" rx="13" ry="6" /><path d="M12 4h7l9 36H2Z" opacity=".5" /><ellipse cx="45" cy="34" rx="13" ry="6" /><path d="M41 4h7l10 30H32Z" opacity=".5" /></> },
];

const change = (patch: Partial<GameSettings>): void => { void request('lobby:settings', patch); };

export function Lobby() {
  const { room, lobbyTab, set } = useApp();
  const me = useMe();
  if (!room || !me) return null;
  const host = me.isHost;
  const people = room.members.filter((m) => !m.isBot);
  const blocked = room.startBlocker !== null;
  return (
    <main className={`lobby tab-${lobbyTab}`}>
      <nav className="tabs" aria-label="Lobby sections">
        {([['cast', `Performers ${room.members.length}/${room.settings.playerCount}`], ['setup', 'Game setup'], ['invite', 'Invite']] as const).map(([id, label]) => (
          <button type="button" key={id} aria-pressed={lobbyTab === id} onClick={() => { audio.click(); set({ lobbyTab: id }); }}>{label}</button>
        ))}
      </nav>
      <Invite code={room.code} />
      <Cast room={room} me={me} />
      <Setup room={room} host={host} />
      <footer className="lobby-bar">
        <Button look="ghost" onClick={() => void leaveRoom()}><Icon name="exit" /> Leave</Button>
        <Button look="ghost" className="wide-only" onClick={() => set({ modal: 'help' })}><Icon name="help" /> How to play</Button>
        <Button look="ghost" onClick={() => set({ modal: 'settings' })}><Icon name="gear" /> <span className="wide-only">Settings</span></Button>
        <p role="status">{host ? room.startBlocker ?? (people.length > 1 ? 'Everyone\u2019s ready. Raise the curtain!' : 'You\u2019re set. Start now or invite some rivals.') : me.ready ? 'Waiting for the host to start' : 'Tell the host you\u2019re ready'}</p>
        {host
          ? <Button look="gold" big disabled={blocked} onClick={() => void request('match:start')}>Start the show</Button>
          : <Button look={me.ready ? 'paper' : 'gold'} big aria-pressed={me.ready} onClick={() => void request('lobby:ready', { ready: !me.ready })}>{me.ready ? 'Not ready' : 'I\u2019m ready'}</Button>}
      </footer>
    </main>
  );
}

function Invite({ code }: { code: string }) {
  const [link, setLink] = useState('');
  const [qr, setQr] = useState('');
  useEffect(() => {
    let live = true;
    void inviteLink(code).then(async (url) => {
      const svg = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#2a1030', light: '#0000' } });
      if (live) { setLink(url); setQr(svg); }
    });
    return () => { live = false; };
  }, [code]);

  const copy = async (): Promise<void> => {
    try { await navigator.clipboard.writeText(link); app().toast('Invitation link copied'); } catch {
      // Clipboard access needs HTTPS. On a plain network address, offer the text itself.
      window.prompt('Copy this link', link);
    }
  };
  const share = async (): Promise<void> => {
    try { await navigator.share({ title: 'Spotlight Rush', text: `Join me on stage. Room ${code}`, url: link }); } catch { /* Closed without sharing. */ }
  };
  return (
    <section className="invite" aria-label="Invitation">
      <div className="ticket">
        <div className="ticket-main">
          <small>Admit one rival</small>
          <strong className="code" aria-label={`Room code ${[...code].join(' ')}`}>{code}</strong>
          <span className="link" title={link}>{link.replace(/^https?:\/\//, '')}</span>
          <div className="ticket-actions">
            <Button look="velvet" onClick={() => void copy()} disabled={!link}><Icon name="copy" /> Copy link</Button>
            {'share' in navigator && <Button onClick={() => void share()} disabled={!link}><Icon name="share" /> Share</Button>}
          </div>
        </div>
        <figure className="ticket-stub">
          <div className="qr" role="img" aria-label="QR code with the invitation link" dangerouslySetInnerHTML={{ __html: qr }} />
          <figcaption>Scan to join</figcaption>
        </figure>
      </div>
    </section>
  );
}

function Cast({ room, me }: { room: RoomState; me: RoomMember }) {
  const [wardrobe, setWardrobe] = useState(false);
  const { settings, members } = room;
  const team = settings.competition === 'team';
  const empty = Math.max(0, settings.playerCount - members.length);
  const sizes = teamSizes(members.map((m) => m.team));
  const boost = teamMultipliers(sizes, settings.teamBalancing);
  const card = (m: RoomMember): ReactNode => <Seat key={m.id} m={m} me={me} team={team} onWardrobe={() => setWardrobe(true)} />;
  const gaps = (n: number): ReactNode => Array.from({ length: n }, (_, i) => <li key={`gap${i}`} className="seat empty"><span>Open spot</span></li>);
  return (
    <section className="cast" aria-label="Performers">
      {team ? (
        <div className={`teams n${settings.playerCount}`}>
          {TEAMS.map((t) => (
            <div key={t.id} className={`team team-${t.id}`}>
              <h3><TeamBadge team={t.id} /> {t.name}{boost[t.id] > 1 && <em title="Points are multiplied to make up for the smaller team">{'\u00d7'}{boost[t.id]}</em>}</h3>
              <ul className="seats">{members.filter((m) => m.team === t.id).map(card)}{gaps(Math.max(0, Math.ceil(settings.playerCount / 2) - sizes[t.id] - (empty === 0 ? 9 : 0)))}</ul>
            </div>
          ))}
          {me.isHost && <Button className="shuffle" onClick={() => void request('lobby:shuffle')}><Icon name="swap" /> Shuffle teams</Button>}
        </div>
      ) : <ul className={`seats n${settings.playerCount}`}>{members.map(card)}{gaps(empty)}</ul>}
      {wardrobe && (
        <Modal title="Change performer" onClose={() => setWardrobe(false)}>
          <div className="cast-grid">
            {CHARACTERS.map((c) => {
              const taken = members.some((m) => !m.isBot && m.id !== me.id && m.avatar === c.id);
              return (
                <button type="button" key={c.id} className="face" aria-pressed={me.avatar === c.id} aria-label={c.name} disabled={taken} style={{ '--c': c.color } as CSSProperties}
                  onClick={(e) => { audio.sing(c.voice, 0, 0.6); app().setPrefs({ avatar: c.id }); void request('lobby:avatar', { avatar: c.id }); (e.currentTarget.closest('dialog') as HTMLDialogElement).close(); }}>
                  <Portrait id={c.id} bust />{taken && <em>Taken</em>}
                </button>
              );
            })}
          </div>
        </Modal>
      )}
    </section>
  );
}

function Seat({ m, me, team, onWardrobe }: { m: RoomMember; me: RoomMember; team: boolean; onWardrobe: () => void }) {
  const mine = m.id === me.id;
  const status = !m.connected ? 'Reconnecting' : m.isBot ? 'Bot' : m.isHost ? 'Host' : m.ready ? 'Ready' : 'Not ready';
  return (
    <li className={`seat ${mine ? 'mine' : ''} ${m.connected ? '' : 'away'}`} style={{ '--c': getCharacter(m.avatar).color } as CSSProperties}>
      <Portrait id={m.avatar} pose={m.ready && !m.isBot ? 'win' : 'idle'} />
      <strong title={m.nickname}>{m.nickname}</strong>
      <span className={`status s-${status.toLowerCase().replace(' ', '-')}`}>{status === 'Ready' && <Icon name="check" />}{status}</span>
      <div className="seat-tools">
        {mine && <button type="button" aria-label="Change performer" title="Change performer" onClick={() => { audio.click(); onWardrobe(); }}><Icon name="hanger" /></button>}
        {me.isHost && team && <button type="button" aria-label={`Move ${m.nickname} to ${TEAMS[1 - m.team]!.name}`} onClick={() => { audio.click(); void request('lobby:assign', { playerId: m.id, team: 1 - m.team }); }}><Icon name="swap" /></button>}
        {me.isHost && !mine && !m.isBot && <button type="button" aria-label={`Remove ${m.nickname}`} onClick={() => { audio.click(); void request('lobby:kick', { playerId: m.id }); }}><Icon name="close" /></button>}
      </div>
    </li>
  );
}

const yesNo = [{ value: true, label: 'On' }, { value: false, label: 'Off' }] as const;
const names = <T extends string>(o: Record<T, string>) => (Object.keys(o) as T[]).map((value) => ({ value, label: o[value] }));

function Setup({ room, host }: { room: RoomState; host: boolean }) {
  const s = room.settings;
  const people = room.members.filter((m) => !m.isBot).length;
  const row = (label: string, control: ReactNode, note?: string): ReactNode => <div className="row"><span>{label}{note && <small>{note}</small>}</span>{control}</div>;
  const off = !host;
  return (
    <section className="setup paper" aria-label="Game setup">
      <h2>Tonight{'\u2019'}s show</h2>
      {off && <p className="note">Your host picks the show.</p>}
      <div className="modes" role="radiogroup" aria-label="Game mode">
        {MODES.map((m) => (
          <button type="button" role="radio" key={m.id} aria-checked={s.mode === m.id} disabled={off && s.mode !== m.id} onClick={() => { if (off || s.mode === m.id) return; audio.click(); change({ mode: m.id }); }}>
            <svg viewBox="0 0 60 50" aria-hidden="true">{m.art}</svg><span><strong>{m.name}</strong><small>{m.line}</small></span>
          </button>
        ))}
      </div>
      {row('Performers', <Pick label="Number of performers" value={s.playerCount} disabled={off} onPick={(playerCount) => change({ playerCount })} options={PLAYER_COUNTS.map((value) => ({ value, label: value, hint: value < people ? 'More people than that are here' : undefined }))} />)}
      {row('Format', <Pick label="Format" value={s.competition} disabled={off} onPick={(competition) => change({ competition })} options={names({ individual: 'Solo', team: 'Teams' })} />)}
      {row('Round length', <Pick label="Round length in seconds" value={s.durationSec} disabled={off} onPick={(durationSec) => change({ durationSec })} options={DURATIONS.map((value) => ({ value, label: `${value}s` }))} />)}
      {row('Rounds', <Pick label="Rounds" value={s.rounds} disabled={off} onPick={(rounds) => change({ rounds })} options={ROUND_OPTIONS.map((value) => ({ value, label: value === 1 ? 'Single' : `Best of ${value}` }))} />)}
      {row('Fill with bots', <Pick label="Fill empty spots with bots" value={s.fillBots} disabled={off} onPick={(fillBots) => change({ fillBots })} options={yesNo} />)}
      {s.fillBots && row('Bot skill', <Pick label="Bot skill" value={s.botLevel} disabled={off} onPick={(botLevel) => change({ botLevel })} options={names({ easy: 'Easy', normal: 'Normal', hard: 'Hard' })} />)}
      <h3>Fine tuning</h3>
      {row('Light size', <Pick label="Light size" value={s.spotlightSize} disabled={off} onPick={(spotlightSize) => change({ spotlightSize })} options={names({ small: 'Small', medium: 'Medium', large: 'Large' })} />)}
      {row('Running speed', <Pick label="Running speed" value={s.speed} disabled={off} onPick={(speed) => change({ speed })} options={names({ relaxed: 'Relaxed', normal: 'Normal', turbo: 'Turbo' })} />)}
      {row('Knockback', <Pick label="Knockback" value={s.knockback} disabled={off} onPick={(knockback) => change({ knockback })} options={names({ gentle: 'Gentle', normal: 'Normal', wild: 'Wild' })} />)}
      {row('Power-up cards', <Pick label="Power-up cards" value={s.powerUps} disabled={off} onPick={(powerUps) => change({ powerUps })} options={yesNo} />)}
      {row('Sound effects', <Pick label="Sound effects for the room" value={s.soundEffects} disabled={off} onPick={(soundEffects) => change({ soundEffects })} options={yesNo} />, 'For everyone in the room')}
      {s.competition === 'team' && s.playerCount === 3 && row('Boost smaller team', <Pick label="Boost the smaller team's points" value={s.teamBalancing} disabled={off} onPick={(teamBalancing) => change({ teamBalancing })} options={yesNo} />, `Solo player scores \u00d7${1 + CONFIG.teams.balanceStrength}`)}
    </section>
  );
}
