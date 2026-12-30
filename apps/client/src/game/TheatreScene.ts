import Phaser from 'phaser';
import { ACTIVE, CARD_KINDS, CONFIG, FALLING, TEAMS, clamp, createBody, getCharacter, type Body, type RoomPhase, type SimEvent } from '@spotlight/shared';
import { CARD_COLOR, CARD_NAME } from '../art/props.ts';
import { audio } from '../audio/AudioEngine.ts';
import { buildAtlas, cutout } from './atlas.ts';
import { Crowd, DEPTH } from './Crowd.ts';
import { Fx } from './Fx.ts';
import { Lights, sideColor } from './Lights.ts';
import { STAGE_DEPTH, TILT, paintBeam, paintCurtain, paintHouse, paintPool, paintStage, paintValance } from './paint.ts';
import { Puppet, type Mood } from './Puppet.ts';
import type { CardFrame, Frame, GameView, LightFrame } from './view.ts';

export interface SceneFeed {
  view: GameView;
  phase: RoomPhase | null;
  /** Winning player ids while a results card is up. */
  winners: string[];
  shake: boolean;
  low: boolean;
  /** Share of full resolution the stage is drawn at. */
  scale: number;
  /** Whether the scene may lower `scale` when the device can't keep up. */
  adapt: boolean;
  rescale(): void;
  onFrame(f: Frame): void;
  onReady(): void;
}

interface Actor {
  puppet: Puppet;
  shadow: Phaser.GameObjects.Image;
  halo: Phaser.GameObjects.Image;
  name: Phaser.GameObjects.Text | null;
  badge: Phaser.GameObjects.Image | null;
  marker: Phaser.GameObjects.Image | null;
  crown: Phaser.GameObjects.Image;
  /** Arrow on the floor showing where a run would go. The outer box tilts it with the stage. */
  aim: Phaser.GameObjects.Container;
  aura: Phaser.GameObjects.Image;
  /** Small cards by the name, one per kind, shown while that effect lasts. */
  icons: Phaser.GameObjects.Image[];
  last: Body;
  noteIn: number;
}

interface CardView { img: Phaser.GameObjects.Image; glow: Phaser.GameObjects.Image; shadow: Phaser.GameObjects.Image; age: number }
/** A push this strong gets the comic-book treatment. */
const BIG_HIT = 800;
const tint = (c: string): number => Phaser.Display.Color.HexStringToColor(c).color;

/** Draws whatever the current view reports. Owns no rules and decides nothing. */
export class TheatreScene extends Phaser.Scene {
  private view: GameView | null = null;
  private actors: Actor[] = [];
  private cards = new Map<number, CardView>();
  private crowd: Crowd | null = null;
  private lamps: Lights | null = null;
  private fx: Fx | null = null;
  private set: Phaser.GameObjects.GameObject[] = [];
  private fit = { zoom: 1, cx: 0, cy: 0, halfW: 0, top: 0, bottom: 0 };
  private cam = { zoom: 1, x: 0, y: 0 };
  private clockT = 0;
  private hot = 0;
  private party = 0;
  private wings: Phaser.GameObjects.Image[] = [];
  private low = false;
  /** Frame times since the last resolution decision. */
  private pace = { ms: 0, n: 0, skip: 0.4 };
  /** Artwork takes a moment to rasterise. Nothing is drawn before then. */
  private painted = false;

  constructor(private readonly feed: SceneFeed) { super('theatre'); }

  async create(): Promise<void> {
    this.low = this.feed.low;
    await Promise.all([buildAtlas(this.textures, this.low), document.fonts.load('40px "Bowlby One"'), document.fonts.load('700 20px "Barlow Semi Condensed"')]);
    this.textures.addCanvas('pool', paintPool());
    this.textures.addCanvas('beam', paintBeam());
    this.painted = true;
    this.scale.on('resize', () => { if (this.view) this.build(this.view); });
    this.feed.onReady();
  }

  /** Camera and set for the current window and stage size. */
  private measure(R: number): void {
    const { width: W, height: H } = this.scale;
    const css = W / Math.max(1, window.innerWidth);
    const small = window.innerHeight < 500;
    const head = (small ? 34 : 70) * css;
    const foot = (small ? 4 : 16) * css;
    const top = -R * TILT - 104;
    const bottom = R * TILT + STAGE_DEPTH + 20;
    const zoom = Math.min(W / (R * 2 + 44), (H - head - foot) / (bottom - top));
    const cy = (top + bottom) / 2 - (head - foot) / 2 / zoom;
    this.fit = { zoom, cx: 0, cy, halfW: W / 2 / zoom, top: cy - H / 2 / zoom, bottom: cy + H / 2 / zoom };
  }

  private paint(key: string, canvas: HTMLCanvasElement): string {
    if (this.textures.exists(key)) this.textures.remove(key);
    this.textures.addCanvas(key, canvas);
    return key;
  }

  private clear(): void {
    for (const a of this.actors) {
      a.puppet.destroy();
      for (const o of [a.shadow, a.halo, a.name, a.badge, a.marker, a.crown, a.aura, a.aim, ...a.icons]) o?.destroy();
    }
    this.actors = [];
    for (const c of this.cards.values()) this.dropCard(c);
    this.cards.clear();
    this.tweens.killAll();
    this.time.removeAllEvents();
    this.fx?.destroy();
    this.lamps?.destroy();
    this.crowd?.destroy();
    for (const o of this.set) o.destroy();
    this.set = [];
    this.wings = [];
  }

  private build(view: GameView): void {
    this.clear();
    const fresh = view !== this.view;
    this.view = view;
    const { setup } = view;
    const R = setup.stageRadius;
    this.measure(R);
    const { zoom, cx, cy, halfW, top, bottom } = this.fit;
    // A new round eases in. A resized window snaps, or the stage would drift across the screen.
    this.cam = { zoom: fresh ? zoom * 1.12 : zoom, x: cx, y: cy };
    this.cameras.main.setSize(this.scale.width, this.scale.height);
    const res = clamp(zoom * 1.15, 0.6, 4);
    // Names never drop below a readable size on small screens.
    const tag = Math.max(18, 12.5 / (zoom * (innerWidth / this.scale.width)));
    const keep = <T extends Phaser.GameObjects.GameObject>(o: T): T => { this.set.push(o); return o; };

    keep(this.add.image(0, cy, this.paint('house', paintHouse(512, 288))).setDisplaySize(halfW * 2.6, (bottom - top) * 1.3).setDepth(DEPTH.house));
    const k = clamp(zoom, 0.6, Math.min(2.4, 4000 / (R * 2 + 92)));
    const floor = paintStage(R, k);
    keep(this.add.image(0, 0, this.paint('stage', floor.canvas)).setOrigin(0.5, (floor.floorY * k) / floor.canvas.height).setScale(1 / k).setDepth(DEPTH.stage));

    // Curtains take whatever room is left beside the stage and never cross it.
    const wing = clamp((halfW - R) * 0.86, halfW * 0.1, 330);
    const tall = bottom - top;
    this.paint('curtain', paintCurtain(wing, tall, Math.min(1.5, zoom)));
    for (const side of [-1, 1]) {
      const c = keep(this.add.image(side * halfW * 1.045, top, 'curtain').setOrigin(0, 0).setDisplaySize(wing, tall).setDepth(DEPTH.crowdFront + 800));
      c.scaleX *= -side;
      this.wings.push(c);
      // A second fold out of sight, for when the results camera leans past the edge.
      keep(this.add.image(side * halfW * 1.04, top, 'curtain').setOrigin(side < 0 ? 1 : 0, 0).setDisplaySize(halfW * 0.6, tall * 1.2).setDepth(DEPTH.crowdFront + 799));
    }
    const drop = clamp(tall * 0.12, 46, 120);
    keep(this.add.image(0, top, this.paint('valance', paintValance(halfW * 2, drop, Math.min(1.5, zoom)))).setOrigin(0.5, 0).setDisplaySize(halfW * 2.09, drop).setDepth(DEPTH.crowdFront + 810));

    this.crowd = new Crowd(this, R, halfW, wing, top, bottom, this.low);
    this.lamps = new Lights(this, setup, top - 40, halfW, res, this.low);
    this.fx = new Fx(this, res, this.low);

    const team = setup.settings.competition === 'team';
    this.actors = setup.players.map((p, i) => {
      const mine = i === view.local;
      const color = sideColor(setup, i);
      const name = p.nickname
        ? this.add.text(0, 0, p.nickname, {
            fontFamily: '"Barlow Semi Condensed"', fontStyle: '700', fontSize: `${Math.round(mine ? tag * 1.15 : tag)}px`,
            color: mine ? '#ffe45c' : team ? TEAMS[p.team].color : '#ffffff', stroke: '#1d0a24', strokeThickness: 5,
          }).setOrigin(0.5, 1).setResolution(res).setDepth(DEPTH.names + (mine ? 1 : 0))
        : null;
      if (name && team && !mine) name.setColor('#ffffff');
      return {
        puppet: new Puppet(this, p.avatar),
        shadow: cutout(this, 'shadow').setDepth(DEPTH.floorFx + 8),
        halo: cutout(this, 'ring').setTint(mine ? 0xffffff : color).setDepth(DEPTH.floorFx + 7),
        name,
        badge: team && name ? cutout(this, p.team === 0 ? 'treble' : 'bass', 0, 0, 0.44).setDepth(DEPTH.names) : null,
        marker: mine ? cutout(this, 'marker', 0, 0, 0.8).setTint(0xffe45c).setDepth(DEPTH.names + 1) : null,
        crown: cutout(this, 'crown', 0, 0, 0.66).setDepth(DEPTH.names).setVisible(false),
        aim: this.add.container(0, 0, [cutout(this, mine ? 'aimMe' : 'aim').setTint(mine ? 0xffe45c : color)]).setScale(1, TILT),
        aura: cutout(this, 'glow').setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.floorFx + 5).setVisible(false),
        icons: CARD_KINDS.map((k) => cutout(this, `card.${k}`, 0, 0, 0.5).setDepth(DEPTH.names).setVisible(false)),
        last: createBody(), noteIn: 0,
      };
    });
  }

  override update(time: number, deltaMs: number): void {
    if (!this.painted) return;
    const { feed } = this;
    if (feed.view !== this.view) this.build(feed.view);
    const view = this.view!;
    const dtMs = Math.min(deltaMs, 250);
    const dt = dtMs / 1000;
    this.watchSpeed(deltaMs);
    this.clockT += dt;
    const beat = this.clockT * 2;
    const f = view.frame(performance.now(), dtMs);
    feed.onFrame(f);
    for (const e of f.events) this.play(e, f);

    const showing = feed.winners.length > 0;
    this.hot += ((showing || (f.leftMs < 10_000 && !f.frozen) ? 1 : 0) - this.hot) * (1 - Math.exp(-dt * 2));
    this.drawActors(f, dt, beat, showing);
    this.drawCards(showing ? [] : f.cards, dt);
    this.lamps!.update(showing ? this.bow() : f.lights, dt, !f.frozen && f.lights.length === 0, this.hot);
    this.crowd!.update(dt, beat);
    this.wings.forEach((w, i) => { w.rotation = Math.sin(time / 1700 + i * 2) * 0.006; });

    if (showing) {
      this.party -= dt;
      if (this.party <= 0) { this.party = 0.12; this.fx!.confetti(this.fit.halfW, this.fit.top, 4); this.crowd!.cheer(0.06); }
    }
    this.aim(f, dt, showing);
  }

  private dropCard(c: CardView): void { c.img.destroy(); c.glow.destroy(); c.shadow.destroy(); }

  /** Cards hover over the floor and flicker when they are about to go. */
  private drawCards(cards: CardFrame[], dt: number): void {
    for (const [id, c] of this.cards) if (!cards.some((x) => x.id === id)) { this.dropCard(c); this.cards.delete(id); }
    for (const { id, x, y: floor, kind, lifeMs } of cards) {
      const y = floor * TILT;
      let c = this.cards.get(id);
      if (!c) {
        c = {
          img: cutout(this, `card.${kind}`, x, y).setDepth(DEPTH.actors + y), age: 0,
          glow: cutout(this, 'glow', x, y).setTint(tint(CARD_COLOR[kind])).setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.floorFx + 4),
          shadow: cutout(this, 'shadow', x, y).setDepth(DEPTH.floorFx + 8),
        };
        this.cards.set(id, c);
      }
      c.age += dt;
      const t = c.age * 2.4 + id;
      const open = Math.min(1, c.age / 0.28);
      const bob = Math.sin(t) * 5;
      const fade = lifeMs < 2500 && Math.sin(lifeMs / 45) < -0.2 ? 0.3 : 1;
      const w = 48 * (open < 1 ? Math.abs(Math.cos((1 - open) * Math.PI * 1.5)) : 0.93 + Math.cos(t * 0.8) * 0.07);
      c.img.setPosition(x, y - 40 - bob - (1 - open) * 60).setDisplaySize(w, 62).setRotation(Math.sin(t * 0.7) * 0.07).setAlpha(fade);
      c.glow.setDisplaySize(116, 116 * TILT).setAlpha(open * fade * (0.6 + Math.sin(t * 1.6) * 0.12));
      c.shadow.setDisplaySize(44 - bob, (44 - bob) * TILT * 0.7).setAlpha(0.7 * open);
    }
  }

  private drawActors(f: Frame, dt: number, beat: number, showing: boolean): void {
    const view = this.view!;
    const { setup } = view;
    const team = setup.settings.competition === 'team';
    const best = Math.max(...f.scores, 0);
    const soleLeader = !team && best > 0 && f.scores.filter((s) => s === best).length === 1 ? f.scores.indexOf(best) : -1;
    const winners = setup.players.flatMap((p, i) => (this.feed.winners.includes(p.id) ? [i] : []));

    this.actors.forEach((a, i) => {
      let b = f.actors[i];
      if (!b) { for (const o of [a.puppet.root, a.aim, a.aura]) o.setVisible(false); return; }
      const mood: Mood = !showing ? 'play' : winners.includes(i) ? 'win' : 'lose';
      // A winner who was in the pit at the final whistle still gets their bow.
      if (showing && b.state !== ACTIVE && mood === 'win') {
        const n = winners.indexOf(i) - (winners.length - 1) / 2;
        b = { ...createBody(n * 90, 60), fy: 1 };
      }
      if (showing) b = { ...b, vx: 0, vy: 0, stunMs: 0, going: 0, protectMs: 0, strengthMs: 0, speedMs: 0, shieldMs: 0 };
      if (b.going && !a.last.going && b.state === ACTIVE) this.setOff(b, i);
      a.last = b;
      a.puppet.update(b, dt, mood, setup.stageRadius, beat);
      const x = b.x;
      const y = b.y * TILT;
      const falling = b.state === FALLING;
      a.puppet.root.setPosition(x, y).setDepth(falling ? (b.y < 0 ? DEPTH.fallBack : DEPTH.fallFront) : DEPTH.actors + y);

      const up = a.puppet.visible;
      const grounded = up && !falling;
      const lift = clamp(1 - a.puppet.z / 260, 0.3, 1);
      a.shadow.setVisible(grounded).setPosition(x, y).setDisplaySize(74 * lift, 74 * lift * TILT * 0.8).setAlpha(0.85 * lift);
      const mine = i === view.local;
      const pulse = mine ? 1 + Math.sin(this.clockT * 5) * 0.06 : 1;
      a.halo.setVisible(grounded).setPosition(x, y).setDisplaySize(72 * pulse, 72 * pulse * TILT).setAlpha(b.protectMs > 0 ? 0.35 : mine ? 0.95 : 0.8);

      const tagY = y - a.puppet.top - Math.max(0, a.puppet.z) - 5;
      a.name?.setVisible(grounded).setPosition(x + (a.badge ? 10 : 0), tagY);
      a.badge?.setVisible(grounded).setPosition(x + 10 - a.name!.width / 2 - 12, tagY - 12);
      let above = tagY - (a.name ? 26 : 4);

      const live = grounded && !showing;
      // Just in front of their own body, or it would vanish whenever they face the back wall.
      a.aim.setVisible(live).setPosition(x, y).setDepth(DEPTH.actors + y + 0.5).setAlpha(b.stunMs > 0 ? 0.3 : mine ? 1 : 0.8);
      (a.aim.list[0] as Phaser.GameObjects.Image).setRotation(Math.atan2(b.fy, b.fx));
      const on = CARD_KINDS.filter((k) => live && b[`${k}Ms`] > 0);
      a.aura.setVisible(on.length > 0);
      if (on.length) {
        const newest = on.reduce((p, q) => (b[`${q}Ms`] > b[`${p}Ms`] ? q : p));
        const size = 150 + Math.sin(this.clockT * 9) * 10;
        a.aura.setPosition(x, y).setDisplaySize(size, size * TILT).setTint(tint(CARD_COLOR[newest])).setAlpha(0.8);
      }
      CARD_KINDS.forEach((k, n) => {
        const left = b[`${k}Ms`];
        const at = on.indexOf(k);
        // Blinks through its last second and a half.
        a.icons[n]!.setVisible(at >= 0 && (left > 1500 || Math.sin(left / 50) > -0.2)).setPosition(x + (at - (on.length - 1) / 2) * 25, above - 13);
      });
      if (on.length) above -= 34;

      a.marker?.setVisible(grounded).setPosition(x, above - 8 - Math.abs(Math.sin(this.clockT * 4)) * 7);
      a.crown.setVisible(grounded && i === soleLeader && !showing).setPosition(x, above - (mine ? 32 : 4));

      if ((b.singMs > 0 || mood === 'win') && up && !falling) {
        a.noteIn -= dt;
        if (a.noteIn <= 0) { a.noteIn = this.low ? 0.24 : 0.13; this.fx!.note(x + (Math.random() < 0.5 ? -1 : 1) * Phaser.Math.Between(26, 44), y + a.puppet.mouthY - 14); }
      }
      if (b.stunMs <= 0 && !falling && Math.hypot(b.vx, b.vy) > 200 && Math.random() < dt * 5) this.fx!.dust(x, y, 1);
    });
  }

  /** The first moment of a run, seen in the body itself, so it needs no message of its own. */
  private setOff(b: Body, i: number): void {
    const { setup, local } = this.view!;
    const fast = b.speedMs > 0;
    if (fast) this.fx!.whoosh(b.x, b.y, b.fx, b.fy, sideColor(setup, i));
    else this.fx!.dust(b.x, b.y * TILT, 3);
    audio.run(clamp(b.x / setup.stageRadius, -1, 1) * 0.7, i === local, fast);
  }

  /** During results the lights belong to the winners. */
  private bow(): LightFrame[] {
    return this.actors.flatMap((a, i) => (this.feed.winners.includes(this.view!.setup.players[i]!.id)
      ? [{ id: -1 - i, x: Math.round(a.last.x), y: Math.round(a.last.y), r: 62, kind: 'normal' as const, relocateMs: 0, controller: -1, contested: false, progress: [] }] : []));
  }

  private aim(f: Frame, dt: number, showing: boolean): void {
    let { zoom, cx: x, cy: y } = this.fit;
    if (showing) {
      const won = this.actors.filter((_, i) => this.feed.winners.includes(this.view!.setup.players[i]!.id));
      if (won.length) {
        const wx = won.reduce((n, a) => n + a.last.x, 0) / won.length;
        const wy = (won.reduce((n, a) => n + a.last.y, 0) / won.length) * TILT - 50;
        const wide = this.scale.width > this.scale.height * 1.15;
        zoom *= won.length > 1 ? 1.25 : 1.75;
        // Leave room for the results card: right side on wide screens, bottom on tall ones.
        x = wx + (wide ? (this.scale.width / zoom) * 0.27 : 0);
        y = wy + (wide ? 0 : (this.scale.height / zoom) * 0.3);
      }
    } else if (this.view!.local >= 0 && !f.frozen) {
      const me = f.actors[this.view!.local];
      // A slight lean towards the action, never enough to hide the edges.
      if (me?.state === ACTIVE) { x += me.x * 0.035; y += me.y * 0.02; }
    }
    const k = 1 - Math.exp(-dt * (showing ? 2.6 : 4));
    this.cam.zoom += (zoom - this.cam.zoom) * k;
    this.cam.x += (x - this.cam.x) * k;
    this.cam.y += (y - this.cam.y) * k;
    this.cameras.main.setZoom(this.cam.zoom).centerOn(this.cam.x, this.cam.y);
  }

  private shake(ms: number, power: number): void {
    if (this.feed.shake) this.cameras.main.shake(ms, power, true);
  }

  private index(id: string): number { return this.view!.setup.players.findIndex((p) => p.id === id); }

  /** Turn a thing that happened into light, sound and paper. */
  private play(e: SimEvent, f: Frame): void {
    const fx = this.fx!;
    const { setup, local } = this.view!;
    const pan = (x: number): number => clamp(x / setup.stageRadius, -1, 1) * 0.7;
    switch (e.e) {
      case 'spot':
        audio.spotlight(pan(e.x), e.kind !== 'normal');
        fx.sparkle(e.x, e.y * TILT, e.kind === 'normal' ? 8 : 22);
        fx.wave(e.x, e.y, e.r * 1.5, e.kind === 'normal' ? 0xfff0b8 : 0xffc21f, 0, 380);
        break;
      case 'capture': {
        const i = this.index(e.p);
        const who = getCharacter(setup.players[i]!.avatar);
        const c = sideColor(setup, i);
        this.lamps!.capture(e.id);
        const R = CONFIG.capture.shockwaveRadius;
        fx.wave(e.x, e.y, R, 0xffffff, 0, 420);
        fx.wave(e.x, e.y, R * 1.12, c, 70, 520);
        fx.wave(e.x, e.y, R * 1.3, 0xffc83d, 150, 620);
        const y = e.y * TILT - 118;
        if (e.pts > 0) fx.words(e.x, y, `+${e.pts}`, { size: e.kind === 'gold' ? 58 : i === local ? 50 : 40, color: e.kind === 'gold' ? '#ffb800' : i === local ? '#ffe45c' : '#ffffff' });
        fx.words(e.x, y - 44, who.lyric, { size: 21, color: '#ffffff', rise: 58, ms: 1300, wobble: true });
        fx.note(e.x, y + 40, 7);
        fx.sparkle(e.x, e.y * TILT - 40, e.kind === 'normal' ? 14 : 34);
        this.crowd!.cheer(e.kind === 'normal' ? 0.55 : 0.95);
        audio.sing(who.voice, pan(e.x), e.kind === 'normal' ? 1 : 1.5);
        audio.score(e.kind !== 'normal', i === local);
        audio.applause(e.kind === 'normal' ? 0.6 : 1);
        this.shake(140, e.kind === 'normal' ? 0.0028 : 0.006);
        break;
      }
      case 'hold': {
        const i = this.index(e.p);
        const b = f.actors[i];
        if (!b) break;
        fx.words(b.x, b.y * TILT - 116, `+${e.pts}`, { size: i === local ? 38 : 30, color: i === local ? '#ffe45c' : '#ffffff', rise: 50, ms: 760 });
        fx.note(b.x, b.y * TILT - 70, 2);
        audio.score(false, i === local);
        this.crowd!.cheer(0.12);
        break;
      }
      case 'blast':
        for (let n = 0; n < 3; n++) fx.wave(e.x, e.y, 190 + n * 34, n % 2 ? 0xffffff : 0xff6a3c, n * 80, 420);
        fx.words(e.x, e.y * TILT - 90, 'SKREEEE!', { size: 38, color: '#ff8a5c', wobble: true });
        audio.feedback(pan(e.x));
        this.shake(200, 0.006);
        break;
      case 'hit': {
        const big = e.strong || e.power > BIG_HIT;
        fx.impact(e.x, e.y, e.power, big);
        audio.hit(e.power, big, pan(e.x));
        if (this.index(e.to) === local || this.index(e.by) === local) {
          this.shake(big ? 160 : 90, big ? 0.007 : 0.003);
          if (this.index(e.to) === local) navigator.vibrate?.(big ? 60 : 25);
        }
        if (big) this.crowd!.cheer(0.14);
        break;
      }
      case 'card':
        fx.wave(e.x, e.y, 62, tint(CARD_COLOR[e.kind]), 0, 420);
        audio.card(pan(e.x));
        break;
      case 'pickup': {
        const mine = this.index(e.p) === local;
        fx.wave(e.x, e.y, 90, tint(CARD_COLOR[e.kind]), 0, 420);
        fx.sparkle(e.x, e.y * TILT - 40, 12);
        fx.words(e.x, e.y * TILT - 112, `${CARD_NAME[e.kind]}!`, { size: mine ? 32 : 22, color: CARD_COLOR[e.kind], rise: 46, ms: 900 });
        audio.pickup(e.kind, mine, pan(e.x));
        break;
      }
      case 'fall': {
        const b = f.actors[this.index(e.p)];
        if (!b) break;
        audio.fall(pan(b.x));
        const { x, y, vx, vy } = b;
        this.crowd!.cheer(0.3);
        this.time.delayedCall(690, () => {
          // Falls off the back happen out of sight, so only the noise comes up.
          const edge = this.fit.halfW - 90;
          if (this.fx === fx) fx.crash(clamp(x + vx * 0.5, -edge, edge), clamp((y + vy * 0.5) * TILT + (y > 0 ? 96 : -10), this.fit.top + 120, this.fit.bottom - 40));
          audio.crash(pan(x));
        });
        break;
      }
      case 'respawn':
        fx.wave(e.x, e.y, 70, 0x9fe4ff, 200, 420);
        if (this.index(e.p) === local) audio.respawn();
        break;
      case 'sudden':
        audio.suddenDeath();
        this.crowd!.cheer(1);
        break;
      case 'over':
        audio.whistle();
        audio.applause(1.2);
        this.crowd!.cheer(1.2);
        break;
      default:
    }
  }

  /** Trade resolution for speed on devices that can't hold a smooth frame rate. */
  private watchSpeed(ms: number): void {
    const { feed, pace } = this;
    if (!feed.adapt || feed.scale <= 0.6 || document.hidden || ms > 1000) return;
    // The frames right after a rebuild say nothing about normal speed.
    if (pace.skip > 0) { pace.skip -= ms / 1000; return; }
    pace.ms += ms;
    pace.n++;
    if (pace.ms < 900) return;
    const mean = pace.ms / pace.n;
    this.pace = { ms: 0, n: 0, skip: 0 };
    if (mean < 25) return;
    feed.scale = Math.max(0.6, feed.scale * (mean > 60 ? 0.6 : 0.8));
    if (mean > 60) this.low = true;
    this.pace.skip = 0.5;
    feed.rescale();
  }
}
