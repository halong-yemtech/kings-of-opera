/** Personal settings, remembered on this device. */
export interface Prefs {
  nickname: string;
  avatar: string;
  muted: boolean;
  volume: { master: number; effects: number; voices: number; crowd: number; music: number };
  quality: 'auto' | 'low' | 'high';
  shake: boolean;
}

const KEY = 'spotlight.prefs';
const DEFAULTS: Prefs = {
  nickname: '',
  avatar: '',
  muted: false,
  volume: { master: 0.8, effects: 0.9, voices: 0.9, crowd: 0.7, music: 0.45 },
  quality: 'auto',
  shake: !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
};

export function loadPrefs(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    return { ...DEFAULTS, ...raw, volume: { ...DEFAULTS.volume, ...raw.volume } };
  } catch { return DEFAULTS; }
}
export function savePrefs(p: Prefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* Private mode: keep going without saving. */ }
}
