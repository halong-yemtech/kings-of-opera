import { useEffect } from 'react';
import { useApp } from '../state/store.ts';
import { Casting } from './Casting.tsx';
import { Countdown, Hud } from './Hud.tsx';
import { Help, SettingsDialog } from './Dialogs.tsx';
import { Home } from './Home.tsx';
import { Lobby } from './Lobby.tsx';
import { Results } from './Results.tsx';

export function App() {
  const { screen, room, link, modal, toasts, resuming, set } = useApp();
  const phase = room?.phase;
  const onStage = screen === 'room' && phase !== undefined && phase !== 'lobby';
  useEffect(() => {
    document.body.classList.toggle('playing', onStage);
    document.body.classList.toggle('dim', screen === 'create' || screen === 'join' || (screen === 'room' && phase === 'lobby'));
  }, [onStage, screen, phase]);

  return (
    <>
      {screen === 'home' && <Home />}
      {(screen === 'create' || screen === 'join') && <Casting key={screen} mode={screen} />}
      {screen === 'room' && phase === 'lobby' && <Lobby />}
      {onStage && phase !== 'roundResults' && phase !== 'matchResults' && <Hud />}
      {onStage && phase === 'countdown' && <Countdown />}
      {onStage && (phase === 'roundResults' || phase === 'matchResults') && <Results />}
      {modal === 'help' && <Help onClose={() => set({ modal: null })} />}
      {modal === 'settings' && <SettingsDialog onClose={() => set({ modal: null })} />}
      {link === 'offline' && (
        <div className="lost" role="alert">
          <i className="spinner" /> {room ? 'Connection lost. Holding your place while we get you back in\u2026' : 'Can\u2019t reach the server. Trying again\u2026'}
        </div>
      )}
      {resuming && link === 'online' && !room && <div className="lost" role="status"><i className="spinner" /> Finding your seat{'\u2026'}</div>}
      <div className="toasts" role="status">{toasts.map((t) => <p key={t.id} className={`toast ${t.tone}`}>{t.text}</p>)}</div>
    </>
  );
}
