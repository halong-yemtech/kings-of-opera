import { CONFIG } from '@spotlight/shared';
import { audio } from '../audio/AudioEngine.ts';
import { useApp } from '../state/store.ts';
import type { Prefs } from '../state/prefs.ts';
import { Modal, Pick, Portrait } from './bits.tsx';
import { MODES } from './Lobby.tsx';

export function Help({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How to play" onClose={onClose} className="help">
      <ol className="steps">
        <li><Portrait id="rosalba" pose="sing" /><p><strong>Get in the light.</strong> Stand inside the glowing circle for a third of a second and it{'\u2019'}s yours.</p></li>
        <li><Portrait id="bombo" eyes="hurt" mouth="ouch" /><p><strong>Shove everyone else.</strong> Run into rivals to push them. Dash into them to send them flying.</p></li>
        <li><Portrait id="ribbit" mouth="ouch" /><p><strong>Mind the edge.</strong> Fall in the orchestra pit and you{'\u2019'}re out for {CONFIG.respawn.delayMs / 1000} seconds.</p></li>
      </ol>
      <h3>Controls</h3>
      <dl className="keys">
        <dt>Keyboard</dt><dd><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrow keys to run, <kbd>Space</kbd> to dash</dd>
        <dt>Phone or tablet</dt><dd>Left thumb to run, right thumb to dash. Turn it sideways for more room.</dd>
        <dt>Dash</dt><dd>Recharges in {CONFIG.dash.cooldownMs / 1000} seconds. Aim it: a missed dash can carry you off the edge.</dd>
      </dl>
      <h3>Modes</h3>
      <dl className="keys">{MODES.map((m) => <div key={m.id}><dt>{m.name}</dt><dd>{m.line}</dd></div>)}</dl>
      <p className="note">In Hold the Light, sharing the circle stops the score. Share it too long and the microphone feeds back, blasting out everyone except the side closest to the middle.</p>
      <p className="note">If the top score is tied when time runs out, the leaders play sudden death. First into the golden light wins.</p>
    </Modal>
  );
}

const CHANNELS: [keyof Prefs['volume'], string][] = [['master', 'Everything'], ['music', 'Music'], ['effects', 'Effects'], ['voices', 'Singing'], ['crowd', 'Audience']];

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { prefs, setPrefs } = useApp();
  return (
    <Modal title="Settings" onClose={onClose} className="settings">
      <h3>Sound</h3>
      <div className="row"><span>Sound</span><Pick label="Sound" value={!prefs.muted} onPick={(on) => setPrefs({ muted: !on })} options={[{ value: true, label: 'On' }, { value: false, label: 'Off' }]} /></div>
      {CHANNELS.map(([key, label]) => (
        <label className="row" key={key}><span>{label}</span>
          <input type="range" min="0" max="1" step="0.05" value={prefs.volume[key]} disabled={prefs.muted}
            onChange={(e) => setPrefs({ volume: { ...prefs.volume, [key]: Number(e.target.value) } })}
            onPointerUp={() => { if (key === 'crowd') audio.applause(0.6); else if (key === 'voices') audio.sing({ pitch: 262, style: 'opera' }); else if (key !== 'music') audio.score(false, true); }} />
        </label>
      ))}
      <h3>Picture</h3>
      <div className="row"><span>Detail<small>Changes when you reload</small></span><Pick label="Detail" value={prefs.quality} onPick={(quality) => setPrefs({ quality })} options={[{ value: 'auto', label: 'Auto' }, { value: 'low', label: 'Light' }, { value: 'high', label: 'Full' }]} /></div>
      <div className="row"><span>Camera shake</span><Pick label="Camera shake" value={prefs.shake} onPick={(shake) => setPrefs({ shake })} options={[{ value: true, label: 'On' }, { value: false, label: 'Off' }]} /></div>
    </Modal>
  );
}
