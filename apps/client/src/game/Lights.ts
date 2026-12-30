import Phaser from 'phaser';
import { CONFIG, TEAMS, getCharacter, lerp, type RoundSetup } from '@spotlight/shared';
import { DEPTH } from './Crowd.ts';
import { cutout } from './atlas.ts';
import { TILT } from './paint.ts';
import type { LightFrame } from './view.ts';

const ADD = Phaser.BlendModes.ADD;
const hex = (c: string): number => Phaser.Display.Color.HexStringToColor(c).color;
const COLORS = { normal: 0xfff0b8, gold: 0xffc21f, sudden: 0xffc21f };
export const sideColor = (setup: RoundSetup, index: number): number => {
  const p = setup.players[index]!;
  return hex(setup.settings.competition === 'team' ? TEAMS[p.team].color : getCharacter(p.avatar).bright);
};

/** One lit circle: beam, pool, rim and the progress drawn around it. */
class SpotView {
  private readonly beam: Phaser.GameObjects.Image;
  private readonly core: Phaser.GameObjects.Image;
  private readonly pool: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly ring: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text | null;
  private age = 0;
  /** Set once the light has gone out. Counts up through the closing flash. */
  private dying = -1;
  private flash = 0;
  private last: LightFrame;

  constructor(scene: Phaser.Scene, light: LightFrame, private readonly setup: RoundSetup, private readonly skyY: number, res: number) {
    this.last = light;
    const y = light.y * TILT;
    this.glow = cutout(scene, 'glow', light.x, y, 1).setBlendMode(ADD).setDepth(DEPTH.floorFx);
    this.pool = scene.add.image(light.x, y, 'pool').setBlendMode(ADD).setDepth(DEPTH.floorFx + 1);
    this.ring = scene.add.graphics().setDepth(DEPTH.floorFx + 3);
    this.beam = scene.add.image(light.x, y, 'beam').setOrigin(0.5, 1).setBlendMode(ADD).setDepth(DEPTH.air);
    this.core = scene.add.image(light.x, y, 'beam').setOrigin(0.5, 1).setBlendMode(ADD).setDepth(DEPTH.air);
    this.label = light.kind === 'normal' ? null : scene.add.text(light.x, y, light.kind === 'gold' ? `${CONFIG.spotlight.goldPoints}` : 'WIN', {
      fontFamily: '"Bowlby One"', fontSize: light.kind === 'gold' ? '46px' : '34px', color: '#8a4b00',
    }).setOrigin(0.5).setScale(1, TILT + 0.12).setAlpha(0.8).setResolution(res).setDepth(DEPTH.floorFx + 2);
  }

  get done(): boolean { return this.dying > 0.42; }
  get id(): number { return this.last.id; }
  out(captured: boolean): void { if (this.dying < 0) { this.dying = 0; this.flash = captured ? 1 : 0; } }

  update(light: LightFrame | null, dt: number): void {
    if (light) this.last = light;
    const l = this.last;
    this.age += dt;
    if (this.dying >= 0) this.dying += dt;
    const open = Math.min(1, this.age / 0.2);
    const bounce = open < 1 ? 1 + (1 - open) * 0.9 : 1 + Math.sin(this.age * 3) * 0.012;
    const fade = this.dying < 0 ? open : Math.max(0, 1 - this.dying / 0.42);
    const boost = this.flash * Math.max(0, 1 - this.dying / 0.3);
    const flicker = l.contested && this.dying < 0 ? (Math.sin(this.age * 38) > 0 ? 1 : 0.55) : 1;
    let color = COLORS[l.kind];
    if (l.contested) color = 0xff6a3c;
    else if (l.controller >= 0) color = sideColor(this.setup, l.controller);

    const y = l.y * TILT;
    const grow = bounce * (this.dying >= 0 ? 1 + this.dying * (this.flash ? 1.3 : -0.8) : 1);
    const w = (l.r * 2 * grow) / 0.8;
    this.pool.setDisplaySize(w, w * TILT).setTint(color).setAlpha(Math.min(1, (0.62 + boost * 0.38) * fade * flicker));
    this.glow.setDisplaySize(l.r * 5 * grow, l.r * 5 * TILT * grow).setTint(color).setAlpha((0.42 + boost * 0.58) * fade * flicker);
    const lampX = l.x * 0.42;
    const dx = l.x - lampX;
    const dy = y - this.skyY;
    const len = Math.hypot(dx, dy);
    const turn = -Math.atan2(dx, dy);
    this.beam.setDisplaySize(l.r * 2.06 * grow, len).setRotation(turn).setTint(color).setAlpha((0.3 + boost * 0.6) * fade * flicker);
    this.core.setDisplaySize(l.r * 1.1 * grow, len).setRotation(turn).setTint(0xffffff).setAlpha((0.13 + boost * 0.5) * fade * flicker);
    this.label?.setAlpha(0.85 * fade);

    this.ring.clear();
    if (this.dying >= 0) return;
    if (this.setup.settings.mode === 'hold' && l.kind === 'normal' && l.id > 0) {
      // The rim burns down until the light moves on.
      const span = CONFIG.spotlight.holdRelocateMs - CONFIG.spotlight.respawnMs;
      this.arc(l.x, y, l.r + 9, l.relocateMs / span, 0xffffff, 0.75, 4);
    } else {
      const best = [...l.progress].sort((a, b) => b[1] - a[1]);
      best.slice(0, 2).forEach(([who, k], n) => this.arc(l.x, y, l.r + 10 + n * 9, k, sideColor(this.setup, who), 1, 7));
    }
  }

  private arc(x: number, y: number, r: number, k: number, color: number, alpha: number, width: number): void {
    const n = Math.max(2, Math.ceil(56 * k));
    const pts = Array.from({ length: n + 1 }, (_, i) => {
      const a = -Math.PI / 2 + (i / n) * k * Math.PI * 2;
      return new Phaser.Math.Vector2(x + Math.cos(a) * r, y + Math.sin(a) * r * TILT);
    });
    this.ring.lineStyle(width + 3.5, 0x2a1030, alpha * 0.6).strokePoints(pts);
    this.ring.lineStyle(width, color, alpha).strokePoints(pts);
  }

  destroy(): void { for (const o of [this.beam, this.core, this.pool, this.glow, this.ring, this.label]) o?.destroy(); }
}

/** Every light in the house: the ones that score, and the ones that are only for show. */
export class Lights {
  private spots: SpotView[] = [];
  private readonly washes: { img: Phaser.GameObjects.Image; x: number; seed: number; reach: number }[] = [];
  private readonly searcher: Phaser.GameObjects.Image;
  private readonly searchPool: Phaser.GameObjects.Image;
  private readonly bulbs: Phaser.GameObjects.Image[] = [];
  private captured = new Set<number>();
  private t = 0;
  private hunt = 0;

  constructor(private readonly scene: Phaser.Scene, private readonly setup: RoundSetup, private readonly skyY: number, halfW: number, private readonly res: number, low: boolean) {
    const R = setup.stageRadius;
    const colors = low ? [0xff3f9d, 0x3f8bff] : [0xff3f9d, 0x3f8bff, 0xffa53f, 0x9d5bff];
    colors.forEach((c, i) => {
      const x = lerp(-1, 1, colors.length === 1 ? 0.5 : i / (colors.length - 1)) * halfW * 0.92;
      this.washes.push({
        img: scene.add.image(x, skyY - 30, 'beam').setOrigin(0.5, 0).setTint(c).setBlendMode(ADD).setAlpha(0.14).setDepth(DEPTH.crowdBack + 900),
        x, seed: i * 1.9, reach: R,
      });
    });
    this.searcher = scene.add.image(0, 0, 'beam').setOrigin(0.5, 1).setBlendMode(ADD).setAlpha(0).setDepth(DEPTH.air - 1);
    this.searchPool = scene.add.image(0, 0, 'pool').setBlendMode(ADD).setAlpha(0).setDepth(DEPTH.floorFx);
    const n = Math.round(R / 9);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.bulbs.push(cutout(scene, 'glow', Math.cos(a) * (R + 1), Math.sin(a) * (R + 1) * TILT, 0.17)
        .setBlendMode(ADD).setTint(0xffdf8a).setDepth(Math.sin(a) < 0 ? DEPTH.stage + 1 : DEPTH.floorFx - 1));
    }
  }

  capture(id: number): void { this.captured.add(id); }

  update(lights: LightFrame[], dt: number, hunting: boolean, hot: number): void {
    this.t += dt;
    for (const l of lights) if (!this.spots.some((s) => s.id === l.id)) this.spots.push(new SpotView(this.scene, l, this.setup, this.skyY, this.res));
    this.spots = this.spots.filter((s) => {
      const l = lights.find((x) => x.id === s.id) ?? null;
      if (!l) s.out(this.captured.has(s.id));
      s.update(l, dt);
      if (!s.done) return true;
      this.captured.delete(s.id);
      s.destroy();
      return false;
    });

    for (const w of this.washes) {
      const a = Math.sin(this.t * 0.55 + w.seed) * 0.42 - (w.x / 1700);
      w.img.setRotation(a).setDisplaySize(230, Math.abs(this.skyY) + w.reach * 1.2).setAlpha(0.1 + 0.05 * Math.sin(this.t * 1.3 + w.seed) + hot * 0.12);
    }
    // Between lights the operator sweeps the floor. It wanders on purpose: it knows nothing about the next spot.
    this.hunt += ((hunting ? 1 : 0) - this.hunt) * (1 - Math.exp(-dt * 9));
    const R = this.setup.stageRadius * 0.62;
    const x = Math.sin(this.t * 3.1) * R;
    const y = Math.sin(this.t * 4.3 + 1) * R * TILT;
    const len = Math.hypot(x * 0.6, y - this.skyY);
    this.searcher.setPosition(x, y).setDisplaySize(120, len).setRotation(-Math.atan2(x * 0.6, y - this.skyY)).setAlpha(this.hunt * 0.13);
    this.searchPool.setPosition(x, y).setDisplaySize(130, 130 * TILT).setAlpha(this.hunt * 0.16);

    const chase = this.t * (6 + hot * 14);
    this.bulbs.forEach((b, i) => b.setAlpha(0.35 + 0.65 * Math.max(0, Math.sin(i * 1.05 - chase))));
  }

  destroy(): void {
    for (const s of this.spots) s.destroy();
    for (const w of this.washes) w.img.destroy();
    for (const b of this.bulbs) b.destroy();
    this.searcher.destroy();
    this.searchPool.destroy();
  }
}
