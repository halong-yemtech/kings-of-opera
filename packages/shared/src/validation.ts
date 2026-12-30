import { CONFIG, DURATIONS, PLAYER_COUNTS, ROUND_OPTIONS } from './config.ts';
import type { GameSettings, PlayerInput } from './types.ts';

/** Checks for everything that arrives from a client. Anything odd is refused, never repaired into a win. */
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function cleanNickname(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v
    .normalize('NFC')
    // Control, bidi-override and zero-width characters can spoof or break the scoreboard.
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cut = [...s].slice(0, CONFIG.room.nicknameMax).join('').trim();
  return cut.length > 0 ? cut : null;
}

export function cleanCode(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== CONFIG.room.codeLength) return null;
  return [...s].every((c) => CONFIG.room.codeAlphabet.includes(c)) ? s : null;
}

const OPTIONS: { [K in keyof GameSettings]: readonly GameSettings[K][] } = {
  playerCount: PLAYER_COUNTS,
  competition: ['individual', 'team'],
  mode: ['chase', 'hold', 'double'],
  durationSec: DURATIONS,
  rounds: ROUND_OPTIONS,
  fillBots: [true, false],
  botLevel: ['easy', 'normal', 'hard'],
  soundEffects: [true, false],
  spotlightSize: ['small', 'medium', 'large'],
  speed: ['relaxed', 'normal', 'turbo'],
  knockback: ['gentle', 'normal', 'wild'],
  dash: [true, false],
  teamBalancing: [true, false],
};

/** Accepts only known keys with allowed values. Returns null if anything is off. */
export function cleanSettingsPatch(v: unknown): Partial<GameSettings> | null {
  if (!isRecord(v)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(v)) {
    if (!Object.hasOwn(OPTIONS, key)) return null;
    if (!(OPTIONS[key as keyof GameSettings] as readonly unknown[]).includes(value)) return null;
    out[key] = value;
  }
  return out as Partial<GameSettings>;
}

export function cleanInput(v: unknown): PlayerInput | null {
  if (!isRecord(v)) return null;
  const { seq, mx, my, dash } = v;
  if (!Number.isSafeInteger(seq) || (seq as number) < 1) return null;
  if (typeof mx !== 'number' || typeof my !== 'number' || !Number.isFinite(mx) || !Number.isFinite(my)) return null;
  const m = Math.hypot(mx, my);
  const k = m > 1 ? 1 / m : 1;
  return { seq: seq as number, mx: mx * k, my: my * k, dash: dash === true };
}
