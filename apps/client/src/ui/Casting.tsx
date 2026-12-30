import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { CHARACTERS, CONFIG, cleanCode, cleanNickname, getCharacter } from '@spotlight/shared';
import { audio } from '../audio/AudioEngine.ts';
import { createRoom, joinRoom, request } from '../net/connection.ts';
import { app, useApp } from '../state/store.ts';
import { Button, Icon, Portrait } from './bits.tsx';

interface RoomPeek { code: string; taken: string[]; note: string | null; blocked: boolean }

/** Pick a stage name and a performer, then open a room or walk into one. */
export function Casting({ mode }: { mode: 'create' | 'join' }) {
  const { prefs, setPrefs, joinCode, set, link } = useApp();
  const [code, setCode] = useState(joinCode);
  const [name, setName] = useState(prefs.nickname);
  const [avatar, setAvatar] = useState(() => prefs.avatar || CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)]!.id);
  const [peek, setPeek] = useState<RoomPeek | null>(null);
  const [busy, setBusy] = useState(false);
  const clean = cleanCode(code);
  const online = link === 'online';

  useEffect(() => {
    if (mode !== 'join' || !clean || !online) { setPeek(null); return; }
    let live = true;
    const look = async (): Promise<void> => {
      const r = await request<{ taken: string[]; seatsLeft: number; inMatch: boolean }>('room:peek', { code: clean }, true);
      if (!live) return;
      if (!r.ok) { setPeek(r.error === 'NO_ROOM' ? { code: clean, taken: [], note: 'No room with that code. Check it with your host.', blocked: true } : null); return; }
      setPeek({
        code: clean, taken: r.taken, blocked: r.seatsLeft === 0,
        note: r.seatsLeft === 0 ? 'That room is full.' : r.inMatch ? 'A match is on. You can watch now and play the next one.' : null,
      });
      // Don't leave someone holding a performer who has just been taken.
      setAvatar((a) => (r.taken.includes(a) ? CHARACTERS.find((c) => !r.taken.includes(c.id))?.id ?? a : a));
    };
    void look();
    const id = setInterval(() => void look(), 4000);
    return () => { live = false; clearInterval(id); };
  }, [mode, clean, online]);

  const nickname = cleanNickname(name);
  const ready = online && !busy && nickname !== null && (mode === 'create' || (clean !== null && !peek?.blocked));
  const who = getCharacter(avatar);

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!ready || !nickname) return;
    audio.click();
    setBusy(true);
    setPrefs({ nickname, avatar });
    const ok = mode === 'create' ? await createRoom(nickname, avatar) : await joinRoom(clean!, nickname, avatar);
    if (!ok) setBusy(false);
    else app().set({ lobbyTab: 'cast' });
  };

  return (
    <main className="screen">
      <form className="casting paper" onSubmit={(e) => void submit(e)}>
        <header>
          <button type="button" className="x" aria-label="Back" onClick={() => { history.replaceState(null, '', location.pathname); set({ screen: 'home', joinCode: '' }); }}><Icon name="back" /></button>
          <h2>{mode === 'create' ? 'Create a room' : 'Join a room'}</h2>
        </header>
        <div className="casting-star" style={{ '--c': who.color } as CSSProperties}>
          <Portrait id={avatar} key={avatar} pose="sing" className="big" />
          <strong>{who.name}</strong>
          <span>{who.act}</span>
        </div>
        <div className="casting-form">
          {mode === 'join' && (
            <label className="field code-field">
              Room code
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CONFIG.room.codeLength))}
                autoFocus={!joinCode} autoCapitalize="characters" autoComplete="off" spellCheck={false} inputMode="text" placeholder="ABC234" aria-describedby="code-note" />
            </label>
          )}
          <label className="field">
            Stage name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={CONFIG.room.nicknameMax} autoFocus={mode === 'create' || !!joinCode} autoComplete="nickname" spellCheck={false} placeholder="What should the crowd chant?" />
          </label>
          <p id="code-note" className={`note ${peek?.blocked ? 'bad' : ''}`} role="status">{peek?.note ?? ''}</p>
          <fieldset>
            <legend>Performer</legend>
            <div className="cast-grid">
              {CHARACTERS.map((c) => {
                const taken = peek?.taken.includes(c.id) ?? false;
                return (
                  <button type="button" key={c.id} className="face" aria-pressed={avatar === c.id} aria-label={taken ? `${c.name}, taken` : c.name} disabled={taken}
                    style={{ '--c': c.color } as CSSProperties} onClick={() => { audio.click(); setAvatar(c.id); audio.sing(c.voice, 0, 0.6); }}>
                    <Portrait id={c.id} bust />
                    {taken && <em>Taken</em>}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <Button type="submit" look="gold" big disabled={!ready} onClick={() => {}}>
            {busy ? 'One moment\u2026' : mode === 'create' ? 'Create room' : 'Join room'}
          </Button>
        </div>
      </form>
    </main>
  );
}
