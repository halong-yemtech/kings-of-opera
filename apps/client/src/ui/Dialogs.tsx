import { CARD_KINDS, CONFIG, type CardKind } from '@spotlight/shared';
import { CARD_NAME } from '../art/props.ts';
import { audio } from '../audio/AudioEngine.ts';
import { useApp } from '../state/store.ts';
import type { Prefs } from '../state/prefs.ts';
import { CardArt, Modal, Pick, Portrait } from './bits.tsx';
import { MODES } from './Lobby.tsx';

const CARD_LINE: Record<CardKind, string> = {
  strength: 'You push much harder.',
  speed: 'You run faster, which also makes you hit harder.',
  shield: 'Pushes barely move you.',
};

export function Help({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How to play" onClose={onClose} className="help">
      <ol className="steps">
        <li><Portrait id="rosalba" pose="sing" /><p><strong>Get in the light.</strong> Stand inside the glowing circle for a third of a second and it{'\u2019'}s yours.</p></li>
        <li><Portrait id="bombo" eyes="hurt" mouth="ouch" /><p><strong>Shove everyone else.</strong> Run into a rival and you both bounce away. Whoever was running faster pushes harder.</p></li>
        <li><Portrait id="ribbit" mouth="ouch" /><p><strong>Mind the edge.</strong> Fall in the orchestra pit and you{'\u2019'}re out for {CONFIG.respawn.delayMs / 1000} seconds.</p></li>
      </ol>
      <h3>Controls</h3>
      <dl className="keys">
        <dt>Aim</dt><dd>You never stop turning. The arrow at your feet shows which way you{'\u2019'}re facing.</dd>
        <dt>Keyboard</dt><dd>Hold <kbd>Space</kbd> to run where the arrow points. Tap it for a short step.</dd>
        <dt>Phone or tablet</dt><dd>Press and hold anywhere to run. Turn it sideways for more room.</dd>
        <dt>After a push</dt><dd>Your run is over. Let go, wait for the right moment and press again.</dd>
      </dl>
      <h3>Power-up cards</h3>
      <p className="note">Cards appear around the stage. Run over one to use it for {CONFIG.cards.effectMs / 1000} seconds. Falling off ends it early.</p>
      <dl className="keys card-list">{CARD_KINDS.map((k) => <div key={k}><dt><CardArt kind={k} /> {CARD_NAME[k]}</dt><dd>{CARD_LINE[k]}</dd></div>)}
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
