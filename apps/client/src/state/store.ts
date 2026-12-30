import type { ResultsCard, RoomState, RoundSetup, Session } from '@spotlight/shared';
import { create } from 'zustand';
import { loadPrefs, savePrefs, type Prefs } from './prefs.ts';

export type Screen = 'home' | 'create' | 'join' | 'room';
export type Link = 'connecting' | 'online' | 'offline';
export interface Toast { id: number; text: string; tone: 'info' | 'bad' }

/** Numbers the HUD shows. Written by the game view, only when they change. */
export interface Hud {
  scores: number[];
  teamScores: [number, number];
  seconds: number;
  sudden: boolean;
}

interface AppState {
  screen: Screen;
  link: Link;
  /** Round trip in ms. */
  ping: number | null;
  /** This device's session was lost mid-game and we are trying to get back in. */
  resuming: boolean;
  session: Session | null;
  room: RoomState | null;
  setup: RoundSetup | null;
  hud: Hud;
  joinCode: string;
  modal: 'help' | 'settings' | null;
  /** Lobby panel to open first: "Change settings" on the results card points it at setup. */
  lobbyTab: 'cast' | 'setup' | 'invite';
  toasts: Toast[];
  prefs: Prefs;
  set: (patch: Partial<AppState>) => void;
  setPrefs: (patch: Partial<Prefs>) => void;
  toast: (text: string, tone?: Toast['tone']) => void;
}

let toastId = 0;

export const useApp = create<AppState>((set, get) => ({
  screen: 'home',
  link: 'connecting',
  ping: null,
  resuming: false,
  session: null,
  room: null,
  setup: null,
  hud: { scores: [], teamScores: [0, 0], seconds: 0, sudden: false },
  joinCode: '',
  modal: null,
  lobbyTab: 'cast',
  toasts: [],
  prefs: loadPrefs(),
  set: (patch) => set(patch),
  setPrefs: (patch) => {
    const prefs = { ...get().prefs, ...patch };
    savePrefs(prefs);
    set({ prefs });
  },
  toast: (text, tone = 'info') => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text), { id, text, tone }].slice(-3) }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3600);
  },
}));

export const app = useApp.getState;
export const useMe = () => useApp((s) => s.room?.members.find((m) => m.id === s.session?.playerId) ?? null);
export type { ResultsCard };
