import Phaser from 'phaser';
import { ATLAS, atlasRes, cutout } from './atlas.ts';
import { DEPTH } from './Crowd.ts';
import { TILT } from './paint.ts';

const ADD = Phaser.BlendModes.ADD;
const PARTY = [0xff4d8d, 0xffc83d, 0x3fc6ff, 0x8be04a, 0xb67bff, 0xff8a3d];

/** Short-lived extras: notes, sparks, shockwaves, floating words and confetti. */
export class Fx {
  private readonly notes: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly stars: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly sparks: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly puffs: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly paper: Phaser.GameObjects.Particles.ParticleEmitter;
  private readonly all: Phaser.GameObjects.Particles.ParticleEmitter[];
  private readonly loose = new Set<Phaser.GameObjects.GameObject>();

  constructor(private readonly scene: Phaser.Scene, private readonly res: number, private readonly low: boolean) {
    const k = 1 / atlasRes;
    const make = (frame: string[], cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig, depth: number) =>
      scene.add.particles(0, 0, ATLAS, { frame, emitting: false, ...cfg }).setDepth(depth);
    this.notes = make(['note1', 'note2'], {
      lifespan: { min: 900, max: 1500 }, speedX: { min: -110, max: 110 }, speedY: { min: -190, max: -90 }, gravityY: -20,
      scale: { start: 0.95 * k, end: 0.5 * k }, alpha: { start: 1, end: 0, ease: 'Quad.easeIn' }, rotate: { min: -28, max: 28 }, tint: PARTY,
    }, DEPTH.text - 1);
    this.stars = make(['star'], {
      lifespan: { min: 400, max: 800 }, speed: { min: 120, max: 330 }, gravityY: 380, scale: { start: 0.75 * k, end: 0.1 * k }, rotate: { start: 0, end: 260 }, tint: [0xffe27a, 0xffffff, 0xffb13d],
    }, DEPTH.air + 5);
    this.sparks = make(['spark'], {
      lifespan: { min: 300, max: 700 }, speed: { min: 60, max: 300 }, scale: { start: 1.1 * k, end: 0 }, blendMode: 'ADD', tint: [0xfff3c4, 0xffd34f],
    }, DEPTH.air + 6);
    this.puffs = make(['puff'], {
      lifespan: { min: 260, max: 520 }, speed: { min: 20, max: 100 }, scale: { start: 0.55 * k, end: 1.25 * k }, alpha: { start: 0.4, end: 0 }, tint: 0xe9c9a8,
    }, DEPTH.actors - 1);
    this.paper = make(['confetti', 'ribbon', 'confetti'], {
      lifespan: { min: 2600, max: 4400 }, speedX: { min: -140, max: 140 }, speedY: { min: -60, max: 160 }, gravityY: 120, rotate: { start: 0, end: 900 },
      scaleX: { onEmit: () => 1.5 * k, onUpdate: (p: Phaser.GameObjects.Particles.Particle) => Math.sin(p.lifeT * 28 + p.x) * 1.5 * k }, scaleY: 1.5 * k, tint: PARTY,
    }, DEPTH.text + 5);
    this.all = [this.notes, this.stars, this.sparks, this.puffs, this.paper];
  }

  private hold<T extends Phaser.GameObjects.GameObject>(o: T): T { this.loose.add(o); return o; }
  private drop(o: Phaser.GameObjects.GameObject): void { this.loose.delete(o); o.destroy(); }
  private count(n: number): number { return this.low ? Math.ceil(n / 2) : n; }

  note(x: number, y: number, n = 1): void { this.notes.explode(n, x, y); }
  dust(x: number, y: number, n: number): void { this.puffs.explode(this.count(n), x, y); }
  sparkle(x: number, y: number, n: number): void { this.sparks.explode(this.count(n), x, y); }

  words(x: number, y: number, text: string, o: { size?: number; color?: string; rise?: number; ms?: number; wobble?: boolean } = {}): void {
    const { size = 40, color = '#ffd83d', rise = 78, ms = 1050, wobble = false } = o;
    const t = this.hold(this.scene.add.text(x, y, text, { fontFamily: '"Bowlby One"', fontSize: `${size}px`, color, stroke: '#2a1030', strokeThickness: size * 0.24 })
      .setOrigin(0.5).setResolution(this.res).setDepth(DEPTH.text).setScale(0.2).setAngle(wobble ? Phaser.Math.Between(-11, 11) : 0));
    this.scene.tweens.add({ targets: t, scale: 1, duration: 210, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: t, y: y - rise, duration: ms, ease: 'Cubic.easeOut' });
    this.scene.tweens.add({ targets: t, alpha: 0, delay: ms * 0.62, duration: ms * 0.38, onComplete: () => this.drop(t) });
  }

  /** Flat ring that races outwards across the floor. */
  wave(x: number, y: number, radius: number, color: number, delay = 0, ms = 520): void {
    const ring = this.hold(cutout(this.scene, 'ring', x, y * TILT).setTint(color).setBlendMode(ADD).setDepth(DEPTH.floorFx + 6).setAlpha(0));
    const unit = radius / 58 / atlasRes;
    ring.setScale(unit * 0.12, unit * 0.12 * TILT);
    this.scene.tweens.add({ targets: ring, scaleX: unit, scaleY: unit * TILT, delay, duration: ms, ease: 'Cubic.easeOut', onStart: () => ring.setAlpha(1) });
    this.scene.tweens.add({ targets: ring, alpha: 0, delay: delay + ms * 0.45, duration: ms * 0.6, onComplete: () => this.drop(ring) });
  }

  impact(x: number, y: number, power: number, big: boolean): void {
    const sy = y * TILT - 42;
    const size = Math.min(1.25, 0.35 + power / 1100);
    this.stars.explode(this.count(Math.round(3 + power / 130)), x, sy);
    const pow = this.hold(cutout(this.scene, 'pow', x, sy, 0.1).setDepth(DEPTH.air + 4).setTint(big ? 0xffd34f : 0xffffff).setAngle(Phaser.Math.Between(0, 60)));
    this.scene.tweens.add({ targets: pow, scale: size / atlasRes, duration: 90, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: pow, alpha: 0, delay: 100, duration: 130, onComplete: () => this.drop(pow) });
    if (big) this.words(x, sy - 34, Phaser.Math.RND.pick(['BONK!', 'WHAM!', 'OOF!', 'SPLAT!', 'BOING!']), { size: 28, color: '#ffffff', rise: 38, ms: 620, wobble: true });
  }

  /** A streak and a puff behind someone setting off with a speed card. */
  whoosh(x: number, y: number, dx: number, dy: number, color: number): void {
    const s = this.hold(cutout(this.scene, 'streak', x, y * TILT - 34, 1.25).setTint(color).setBlendMode(ADD).setDepth(DEPTH.actors - 2).setRotation(Math.atan2(dy * TILT, dx)));
    this.scene.tweens.add({ targets: s, x: x + dx * 90, y: (y + dy * 90) * TILT - 34, alpha: 0, scaleY: 0, duration: 300, onComplete: () => this.drop(s) });
    this.dust(x, y * TILT, 6);
  }

  /** Crash landing in the orchestra pit. */
  crash(x: number, y: number): void {
    this.puffs.explode(this.count(9), x, y);
    this.stars.explode(this.count(6), x, y);
    this.notes.explode(this.count(5), x, y);
    this.words(x, y - 18, Phaser.Math.RND.pick(['CRASH!', 'KLONK!', 'TWAAANG!', 'BA-DUM TSS!', 'HONK!']), { size: 26, color: '#ffb1c9', rise: 44, ms: 900, wobble: true });
  }

  confetti(halfW: number, top: number, n: number): void {
    for (let i = 0; i < this.count(n); i++) this.paper.emitParticleAt(Phaser.Math.FloatBetween(-halfW, halfW), top - Phaser.Math.Between(0, 60), 1);
  }

  destroy(): void {
    for (const e of this.all) e.destroy();
    for (const o of this.loose) { this.scene.tweens.killTweensOf(o); o.destroy(); }
    this.loose.clear();
  }
}
