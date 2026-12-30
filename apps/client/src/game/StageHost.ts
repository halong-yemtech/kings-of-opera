import { CONFIG, type RoomState, type RoundSetup, type SimEvent, type Snapshot } from '@spotlight/shared';
import { audio } from '../audio/AudioEngine.ts';
import { clock, sendInput } from '../net/connection.ts';
import { app, useApp } from '../state/store.ts';
import { controls } from './controls.ts';
import type { SceneFeed } from './TheatreScene.ts';
import { AttractView, NetView, type Frame } from './view.ts';

/** The bridge between React, the network and the drawn stage. */
class StageHost {
  /** Latest frame, for HUD parts that animate every frame. */
  frame: Frame | null = null;
  net: NetView | null = null;
  /** The running Phaser game, once loaded. */
  game: import('phaser').Game | null = null;
  private room: RoomState | null = null;
  private lastTick = -1;
  readonly feed: SceneFeed;
  private readonly early: Snapshot[] = [];

  constructor() {
    this.feed = {
      view: new AttractView(), phase: null, winners: [], shake: true, low: false, scale: 1, adapt: true, rescale: () => {},
      onFrame: (f) => this.onFrame(f),
      onReady: () => document.getElementById('stage')?.classList.add('is-ready'),
    };
  }

  async start(): Promise<void> {
    const { prefs } = app();
    const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 500 && (navigator.hardwareConcurrency ?? 8) <= 4;
    this.feed.adapt = prefs.quality === 'auto';
    if (prefs.quality === 'low') this.feed.scale = 0.65;
    this.feed.low = prefs.quality === 'low' || (prefs.quality === 'auto' && phone);
    this.feed.shake = prefs.shake;
    useApp.subscribe((s) => { this.feed.shake = s.prefs.shake; });
    const { boot } = await import('./boot.ts');
    this.game = boot(document.getElementById('stage')!, this.feed);
  }

  startRound(setup: RoundSetup, localId: string | null, snapshot: Snapshot | null): void {
    this.net = new NetView(setup, localId, {
      send: sendInput,
      stick: () => controls.stick(),
      dashWaiting: () => controls.dashWaiting(),
      dashUsed: () => controls.dashUsed(),
      started: () => {
        const r = this.room;
        return r?.phase === 'playing' || (r?.phase === 'countdown' && r.phaseEndsAt !== null && clock.now() >= r.phaseEndsAt);
      },
    });
    this.feed.view = this.net;
    this.feed.winners = [];
    this.lastTick = -1;
    if (snapshot) this.net.onSnapshot(snapshot);
    for (const s of this.early.splice(0)) this.net.onSnapshot(s);
  }

  attract(): void {
    this.net = null;
    this.room = null;
    this.feed.winners = [];
    this.feed.phase = null;
    controls.enabled = false;
    controls.release();
    if (!(this.feed.view instanceof AttractView)) this.feed.view = new AttractView();
    audio.setTempo(1);
  }

  snapshot(s: Snapshot): void {
    if (this.net) this.net.onSnapshot(s);
    else if (this.early.push(s) > 3) this.early.shift();
  }
  events(t: number, ev: SimEvent[]): void { this.net?.onEvents(t, ev); }

  roomChanged(room: RoomState): void {
    const before = this.room?.phase;
    this.room = room;
    this.feed.phase = room.phase;
    const playing = room.phase === 'countdown' || room.phase === 'playing' || room.phase === 'suddenDeath';
    controls.enabled = playing;
    if (!playing) controls.release();
    this.feed.winners = room.phase === 'roundResults' || room.phase === 'matchResults' ? room.results?.winnerIds ?? [] : [];
    if (before !== room.phase && this.feed.winners.length) audio.victory(room.phase === 'matchResults');
  }

  private onFrame(f: Frame): void {
    this.frame = f;
    if (!this.net) return;
    const sudden = this.room?.phase === 'suddenDeath';
    const seconds = Math.ceil(f.leftMs / 1000);
    const { hud } = app();
    if (seconds !== hud.seconds || sudden !== hud.sudden || f.scores.some((s, i) => s !== hud.scores[i]) || f.scores.length !== hud.scores.length
      || f.teamScores[0] !== hud.teamScores[0] || f.teamScores[1] !== hud.teamScores[1]) {
      useApp.setState({ hud: { scores: f.scores, teamScores: f.teamScores, seconds, sudden } });
    }
    if (!f.frozen && !sudden && seconds !== this.lastTick) {
      this.lastTick = seconds;
      if (seconds <= 10 && seconds > 0) audio.tick(seconds);
      audio.setTempo(seconds <= 10 ? 1.22 : 1);
    }
  }

  /** Milliseconds until the countdown ends, on the shared clock. */
  countdownLeft(): number {
    const r = this.room;
    return r?.phaseEndsAt ? r.phaseEndsAt - clock.now() : -CONFIG.flow.goMs;
  }
}
export const stageHost = new StageHost();
