import type { CardKind, CharacterInfo } from '@spotlight/shared';
import type { Prefs } from '../state/prefs.ts';

type Bus = 'effects' | 'voices' | 'crowd' | 'music';
type Voice = CharacterInfo['voice'];

/** Mouth shapes: centre frequencies of the first three formants. */
const VOWELS = { ah: [760, 1150, 2650], oh: [480, 860, 2500], ee: [310, 2250, 3000], oo: [330, 780, 2300] } as const;
type Vowel = keyof typeof VOWELS;

/**
 * All sound is synthesised here at run time. There are no recordings and no
 * borrowed tunes: phrases are picked at random from a scale. Every call is
 * safe before audio is unlocked, or when the browser has none at all.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses!: Record<Bus, GainNode>;
  private noise!: AudioBuffer;
  private claps!: AudioBuffer;
  private prefs: Pick<Prefs, 'muted' | 'volume'> = { muted: false, volume: { master: 0.8, effects: 0.9, voices: 0.9, crowd: 0.7, music: 0.45 } };
  /** The host can switch effects off for the whole room. */
  private roomEffects = true;
  private tempo = 1;
  private nextBeat = 0;
  private step = 0;
  private lastHit = 0;

  /** Browsers only allow sound after a tap or key press. */
  unlock(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try { this.ctx = new Ctor({ latencyHint: 'interactive' }); } catch { return; }
    const c = this.ctx;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 8;
    this.master = c.createGain();
    this.master.connect(limiter).connect(c.destination);
    const bus = (): GainNode => { const g = c.createGain(); g.connect(this.master); return g; };
    this.buses = { effects: bus(), voices: bus(), crowd: bus(), music: bus() };
    this.noise = this.makeNoise(2);
    this.claps = this.makeClaps(2.6);
    this.apply();
    this.murmur();
    this.nextBeat = c.currentTime + 0.1;
    setInterval(() => this.band(), 60);
    document.addEventListener('visibilitychange', () => { void (document.hidden ? c.suspend() : c.resume()); });
  }

  setPrefs(p: Pick<Prefs, 'muted' | 'volume'>): void { this.prefs = p; this.apply(); }
  setRoomEffects(on: boolean): void { if (on !== this.roomEffects) { this.roomEffects = on; this.apply(); } }
  setTempo(x: number): void { this.tempo = x; }

  private apply(): void {
    if (!this.ctx) return;
    const { muted, volume } = this.prefs;
    const t = this.ctx.currentTime;
    const fx = this.roomEffects ? 1 : 0;
    this.master.gain.setTargetAtTime(muted ? 0 : volume.master, t, 0.03);
    this.buses.effects.gain.setTargetAtTime(volume.effects * fx, t, 0.03);
    this.buses.voices.gain.setTargetAtTime(volume.voices * fx, t, 0.03);
    this.buses.crowd.gain.setTargetAtTime(volume.crowd * fx, t, 0.03);
    this.buses.music.gain.setTargetAtTime(volume.music * 0.5, t, 0.03);
  }

  // --- Building blocks ------------------------------------------------------

  private makeNoise(seconds: number): AudioBuffer {
    const c = this.ctx!;
    const b = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  /** Several hundred separate hand claps, thinning out towards the end. */
  private makeClaps(seconds: number): AudioBuffer {
    const c = this.ctx!;
    const sr = c.sampleRate;
    const b = c.createBuffer(2, sr * seconds, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let n = 0; n < 330; n++) {
        const at = Math.floor(Math.random() ** 1.5 * seconds * sr * 0.94);
        const len = Math.floor(sr * (0.008 + Math.random() * 0.012));
        const loud = (0.12 + Math.random() * 0.3) * (1 - at / d.length);
        let low = 0;
        for (let i = 0; i < len && at + i < d.length; i++) {
          const w = Math.random() * 2 - 1;
          low += (w - low) * 0.55;
          d[at + i]! += low * loud * Math.exp((-5 * i) / len);
        }
      }
    }
    return b;
  }

  private out(bus: Bus, pan = 0): AudioNode {
    if (!pan || !this.ctx!.createStereoPanner) return this.buses[bus];
    const p = this.ctx!.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.buses[bus]);
    return p;
  }

  private env(at: number, attack: number, hold: number, release: number, peak: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.setValueAtTime(peak, at + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
    return g;
  }

  private tone(o: { type?: OscillatorType; from: number; to?: number; at?: number; ms: number; gain: number; bus?: Bus; pan?: number; attack?: number }): void {
    const c = this.ctx!;
    const at = c.currentTime + (o.at ?? 0);
    const s = o.ms / 1000;
    const osc = c.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.from, at);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), at + s);
    const g = this.env(at, o.attack ?? 0.004, 0, s, o.gain);
    osc.connect(g).connect(this.out(o.bus ?? 'effects', o.pan));
    osc.start(at);
    osc.stop(at + s + 0.05);
  }

  private hiss(o: { type: BiquadFilterType; from: number; to?: number; q?: number; at?: number; ms: number; gain: number; bus?: Bus; pan?: number; attack?: number }): void {
    const c = this.ctx!;
    const at = c.currentTime + (o.at ?? 0);
    const s = o.ms / 1000;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = o.type;
    f.Q.value = o.q ?? 0.8;
    f.frequency.setValueAtTime(o.from, at);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, at + s);
    const attack = o.attack ?? 0.004;
    const g = this.env(at, attack, 0, Math.max(0.02, s - attack), o.gain);
    src.connect(f).connect(g).connect(this.out(o.bus ?? 'effects', o.pan));
    src.start(at, Math.random());
    src.stop(at + s + 0.05);
  }

  private get on(): boolean { return this.ctx !== null && this.ctx.state === 'running' && !this.prefs.muted; }

  // --- The singers ----------------------------------------------------------

  /** One sung note: a buzzing source shaped by three mouth resonances. */
  private note(v: Voice, freq: number, at: number, len: number, vowel: Vowel, gain: number, dest: AudioNode, slideFrom = freq * 0.94): void {
    const c = this.ctx!;
    const src = c.createOscillator();
    src.type = v.style === 'robot' ? 'square' : 'sawtooth';
    src.frequency.setValueAtTime(slideFrom, at);
    src.frequency.exponentialRampToValueAtTime(freq, at + (v.style === 'robot' ? 0.005 : 0.05));
    if (v.style === 'rock') src.frequency.exponentialRampToValueAtTime(freq * 0.82, at + len);

    const wob = c.createOscillator();
    const depth = c.createGain();
    wob.frequency.value = { opera: 6, folk: 5.4, rock: 7.5, croak: 27, robot: 34 }[v.style];
    depth.gain.setValueAtTime(0, at);
    depth.gain.linearRampToValueAtTime(freq * { opera: 0.034, folk: 0.014, rock: 0.02, croak: 0.09, robot: 0.05 }[v.style], at + Math.min(0.22, len * 0.6));
    wob.connect(depth).connect(src.frequency);

    const env = this.env(at, 0.025, Math.max(0, len - 0.1), 0.12, gain);
    let mix: AudioNode = env;
    if (v.style === 'rock' || v.style === 'croak') {
      const grit = c.createWaveShaper();
      grit.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 5));
      const trim = c.createGain();
      trim.gain.value = 0.5;
      grit.connect(trim).connect(env);
      mix = grit;
    }
    VOWELS[vowel].forEach((hz, i) => {
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      // Higher singers have smaller mouths.
      f.frequency.value = Math.max(hz * (v.pitch > 350 ? 1.16 : v.pitch < 150 ? 0.9 : 1), i === 0 ? freq : 0);
      f.Q.value = [6, 9, 11][i]!;
      const g = c.createGain();
      g.gain.value = [1.5, 0.9, 0.42][i]!;
      src.connect(f).connect(g).connect(mix);
    });
    env.connect(dest);
    src.start(at);
    wob.start(at);
    src.stop(at + len + 0.2);
    wob.stop(at + len + 0.2);
  }

  /** A short show-off phrase. Two pick-up notes and one held for the balcony. */
  sing(v: Voice, pan = 0, power = 1): void {
    if (!this.on) return;
    const at = this.ctx!.currentTime + 0.02;
    const dest = this.out('voices', pan);
    const scale = [0, 2, 4, 7, 9, 12];
    const pick = (): number => scale[Math.floor(Math.random() * scale.length)]!;
    const hz = (semi: number): number => v.pitch * 2 ** (semi / 12);
    const top = [7, 9, 12][Math.floor(Math.random() * 3)]!;
    const quick = v.style === 'folk' ? 0.1 : 0.13;
    const pre: Vowel[] = v.style === 'folk' ? ['oh', 'ee'] : v.style === 'robot' ? ['ee', 'oo'] : ['ah', 'oh'];
    this.note(v, hz(pick() % 9), at, quick, pre[0]!, 0.3, dest);
    this.note(v, hz(pick() % 9 + 2), at + quick + 0.02, quick, pre[1]!, 0.32, dest);
    this.note(v, hz(top), at + quick * 2 + 0.05, 0.42 + 0.34 * power, v.style === 'croak' ? 'oh' : 'ah', 0.46, dest);
    if (power > 1) this.note(v, hz(top + 5), at + quick * 2 + 0.09, 0.7, 'ah', 0.2, dest);
  }

  // --- The house ------------------------------------------------------------

  /** Constant low chatter of a full theatre. */
  private murmur(): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 420;
    f.Q.value = 0.7;
    const g = c.createGain();
    g.gain.value = 0.028;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.23;
    const d = c.createGain();
    d.gain.value = 0.01;
    lfo.connect(d).connect(g.gain);
    src.connect(f).connect(g).connect(this.buses.crowd);
    src.start();
    lfo.start();
  }

  applause(power: number): void {
    if (!this.on) return;
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.claps;
    src.playbackRate.value = 0.92 + Math.random() * 0.16;
    const g = c.createGain();
    g.gain.value = 0.42 * power;
    src.connect(g).connect(this.buses.crowd);
    src.start();
    this.hiss({ type: 'bandpass', from: 620, to: 1300, q: 1.2, ms: 1250 * Math.min(1.4, power), gain: 0.15 * power, attack: 0.18, bus: 'crowd' });
    const shouts = Math.round(1 + power * 3);
    for (let i = 0; i < shouts; i++) {
      const pitch = 210 + Math.random() * 330;
      const v: Voice = { pitch, style: 'folk' };
      this.note(v, pitch * 1.35, c.currentTime + 0.06 + Math.random() * 0.45, 0.26 + Math.random() * 0.3, Math.random() < 0.5 ? 'oo' : 'ah', 0.035 * power, this.out('crowd', Math.random() * 1.6 - 0.8), pitch);
    }
  }

  // --- Effects --------------------------------------------------------------

  spotlight(pan: number, golden: boolean): void {
    if (!this.on) return;
    // The clunk of a theatre breaker, then the lamp warming up.
    this.tone({ type: 'square', from: 150, to: 55, ms: 70, gain: 0.2, pan });
    this.hiss({ type: 'highpass', from: 2600, ms: 45, gain: 0.16, pan });
    this.tone({ type: 'triangle', from: 740, to: 1110, at: 0.05, ms: 190, gain: 0.1, pan });
    if (golden) [1319, 1661, 1976, 2637].forEach((f, i) => this.tone({ type: 'triangle', from: f, at: 0.07 + i * 0.06, ms: 330, gain: 0.1, pan }));
  }

  hit(power: number, big: boolean, pan: number): void {
    if (!this.on) return;
    const now = this.ctx!.currentTime;
    // Pile-ups land many hits together. A few are enough.
    if (now - this.lastHit < 0.045) return;
    this.lastHit = now;
    const k = Math.min(1, power / 1000);
    this.tone({ from: 170 + 90 * k, to: 48, ms: 110 + 90 * k, gain: 0.26 + 0.34 * k, pan });
    this.hiss({ type: 'lowpass', from: 1500 + 1500 * k, to: 280, ms: 80 + 60 * k, gain: 0.16 + 0.24 * k, pan });
    if (big) this.tone({ type: 'triangle', from: 210, to: 620, at: 0.05, ms: 230, gain: 0.17, pan });
  }

  /** Somebody sets off. Happens constantly, so it stays soft. */
  run(pan: number, mine: boolean, fast: boolean): void {
    if (!this.on) return;
    this.hiss({ type: 'bandpass', from: 420, to: fast ? 3300 : 1700, q: 1.6, ms: fast ? 210 : 130, gain: mine ? 0.2 : 0.05, attack: 0.02, pan });
  }

  /** A card flipping onto the stage. */
  card(pan: number): void {
    if (!this.on) return;
    this.hiss({ type: 'highpass', from: 3000, ms: 60, gain: 0.1, pan });
    this.tone({ type: 'triangle', from: 660, to: 990, at: 0.03, ms: 130, gain: 0.09, pan });
  }
  pickup(kind: CardKind, mine: boolean, pan: number): void {
    if (!this.on) return;
    const notes = { strength: [196, 247, 294], speed: [784, 1047, 1568], shield: [523, 659, 784] }[kind];
    notes.forEach((f, i) => this.tone({ type: kind === 'strength' ? 'sawtooth' : 'triangle', from: f, at: i * 0.055, ms: 210, gain: mine ? 0.17 : 0.06, pan }));
  }

  fall(pan: number): void {
    if (!this.on) return;
    this.tone({ from: 1250, to: 210, ms: 660, gain: 0.17, pan, attack: 0.03 });
  }
  crash(pan: number): void {
    if (!this.on) return;
    this.tone({ from: 118, to: 38, ms: 260, gain: 0.42, pan });
    this.hiss({ type: 'highpass', from: 4200, ms: 620, gain: 0.13, pan });
    [311, 415, 554].forEach((f, i) => this.tone({ type: 'sawtooth', from: f * (0.97 + Math.random() * 0.06), at: i * 0.05, ms: 220, gain: 0.05, pan }));
  }
  respawn(): void { if (this.on) this.tone({ type: 'triangle', from: 330, to: 880, ms: 190, gain: 0.15 }); }

  feedback(pan: number): void {
    if (!this.on) return;
    this.tone({ from: 1900, to: 2850, ms: 460, gain: 0.12, attack: 0.09, pan });
    this.tone({ from: 90, to: 40, ms: 300, gain: 0.4, pan });
  }

  score(golden: boolean, mine: boolean): void {
    if (!this.on) return;
    const g = mine ? 0.18 : 0.06;
    (golden ? [784, 988, 1175, 1568] : [880, 1319]).forEach((f, i) => this.tone({ type: 'triangle', from: f, at: i * 0.065, ms: 240, gain: g }));
  }

  /** 3, 2, 1 on a wood block, then a brass hit. */
  count(n: number): void {
    if (!this.on) return;
    if (n > 0) { this.tone({ type: 'triangle', from: 520, to: 430, ms: 150, gain: 0.4 }); this.hiss({ type: 'bandpass', from: 1700, q: 5, ms: 50, gain: 0.3 }); return; }
    [262, 392, 523, 659].forEach((f) => this.brass(f, 0, 0.55, 0.12));
    this.hiss({ type: 'highpass', from: 5200, ms: 700, gain: 0.13 });
  }
  tick(left: number): void {
    if (this.on) this.tone({ type: 'square', from: left <= 3 ? 1175 : 880, ms: 65, gain: left <= 3 ? 0.13 : 0.07 });
  }

  private brass(freq: number, at: number, len: number, gain: number): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq * 1.5, t);
    f.frequency.linearRampToValueAtTime(freq * 6, t + 0.06);
    f.frequency.linearRampToValueAtTime(freq * 2.4, t + len);
    const g = this.env(t, 0.025, len * 0.6, len * 0.4, gain);
    for (const cents of [-7, 7]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = freq;
      o.detune.value = cents;
      o.connect(f);
      o.start(t);
      o.stop(t + len + 0.1);
    }
    f.connect(g).connect(this.buses.effects);
  }

  suddenDeath(): void {
    if (!this.on) return;
    [[147, 0], [139, 0.22], [131, 0.44]].forEach(([f, at]) => { this.brass(f!, at!, 0.24, 0.24); this.brass(f! * 1.5, at!, 0.24, 0.12); });
    this.brass(98, 0.68, 1.1, 0.3);
    this.tone({ from: 70, to: 34, at: 0.68, ms: 900, gain: 0.5 });
  }
  whistle(): void {
    if (!this.on) return;
    this.tone({ from: 98, to: 82, ms: 1500, gain: 0.35 });
    [523, 587].forEach((f) => this.tone({ type: 'triangle', from: f * 2, ms: 1100, gain: 0.09 }));
  }
  victory(final: boolean): void {
    if (!this.on) return;
    const run: [number, number, number][] = final
      ? [[392, 0, 0.13], [494, 0.14, 0.13], [587, 0.28, 0.13], [740, 0.42, 0.3], [659, 0.74, 0.15], [784, 0.92, 1.1]]
      : [[392, 0, 0.12], [587, 0.14, 0.12], [784, 0.28, 0.6]];
    for (const [f, at, len] of run) { this.brass(f, at, len, 0.17); this.brass(f * 0.75, at, len, 0.08); }
    this.applause(final ? 1.6 : 1.1);
  }
  click(): void { if (this.on) this.tone({ type: 'triangle', from: 640, to: 420, ms: 55, gain: 0.16 }); }

  // --- The pit band ---------------------------------------------------------

  /** Oom-pah bass, offbeat chords and a wandering plucked line, scheduled slightly ahead. */
  private band(): void {
    const c = this.ctx!;
    if (c.state !== 'running') return;
    if (this.nextBeat < c.currentTime - 0.5) this.nextBeat = c.currentTime + 0.05;
    const chords = [[0, 3, 7], [5, 8, 12], [-2, 2, 5], [3, 7, 10], [-4, 0, 3], [5, 8, 12], [-5, -1, 2], [-5, -1, 5]];
    const hz = (semi: number): number => 146.8 * 2 ** (semi / 12);
    while (this.nextBeat < c.currentTime + 0.16) {
      const at = this.nextBeat - c.currentTime;
      const chord = chords[Math.floor(this.step / 8) % chords.length]!;
      const n = this.step % 8;
      const music = { bus: 'music' as const };
      if (n % 4 === 0) this.tone({ ...music, type: 'triangle', from: hz(chord[n === 0 ? 0 : 2]!) / 2, at, ms: 260, gain: 0.5 });
      if (n % 4 === 2) for (const s of chord) this.tone({ ...music, type: 'sawtooth', from: hz(s) * 2, at, ms: 70, gain: 0.05 });
      if (n % 2 === 1) this.hiss({ ...music, type: 'highpass', from: 7000, at, ms: 35, gain: 0.06 });
      if (Math.random() < 0.34) this.tone({ ...music, type: 'triangle', from: hz(chord[Math.floor(Math.random() * 3)]!) * (Math.random() < 0.4 ? 8 : 4), at, ms: 170, gain: 0.1 });
      this.step++;
      this.nextBeat += 0.25 / this.tempo;
    }
  }
}
export const audio = new AudioEngine();
