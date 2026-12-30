import type Phaser from 'phaser';
import { ACTIVE, CONFIG, FALLING, clamp, type Body } from '@spotlight/shared';
import { artFor, type EyeSet, type MouthSet } from '../art/cast.ts';
import { ATLAS, cuts, cutout } from './atlas.ts';

export type Mood = 'play' | 'win' | 'lose';
/** Artwork units to world units. */
export const ART = 0.82;
type Img = Phaser.GameObjects.Image;
const TAU = Math.PI * 2;

/**
 * A cut-out performer. There are no keyframes: every pose is worked out from
 * what the body is doing, so animation always matches the physics.
 */
export class Puppet {
  readonly root: Phaser.GameObjects.Container;
  /** Height of the top of the head or hat above the feet, in world units. */
  readonly top: number;
  /** Current height off the floor, for shadows and name tags. */
  z = 0;
  visible = true;
  private readonly rig: Phaser.GameObjects.Container;
  private readonly head: Phaser.GameObjects.Container;
  private readonly face: Phaser.GameObjects.Container;
  private readonly p: Record<string, Img>;
  private readonly front: Phaser.GameObjects.GameObject[];
  private readonly back: Phaser.GameObjects.GameObject[];
  private away = false;
  private t = Math.random() * 10;
  private stride = 0;
  private blinkIn = 1 + Math.random() * 3;
  private eye: EyeSet = 'open';
  private lip: MouthSet = 'smile';
  /** Smoothed pose values. */
  private s = { lean: 0, squash: 1, armL: 0.15, armR: 0.15, headA: 0, headY: 0, fx: 0, fy: 1 };
  private wasStunned = false;
  /** Seconds spent standing still. */
  private still = 0;

  constructor(scene: Phaser.Scene, private readonly id: string) {
    const art = artFor(id);
    const cut = (key: string, x = 0, y = 0): Img => cutout(scene, `${id}.${key}`, x, y);
    const p: Record<string, Img> = {
      legL: cut('legL', -10, -24), legR: cut('legR', 10, -24), torso: cut('torso', 0, -24), chest: cut('chest', 0, -24),
      armL: cut('arm', -20, -54), armR: cut('arm', 20, -54), skull: cut('skull'), eyes: cut('eyes.open'), mouth: cut('mouth.smile'),
      mic: cutout(scene, 'mic').setVisible(false),
    };
    p.armL!.scaleX *= -1;
    p.legL!.scaleX *= -1;
    for (const k of ['cape', 'hairBack', 'rear', 'faceBack', 'faceFront', 'hairFront'] as const) if (art[k]) p[k] = cut(k);
    p.cape?.setPosition(0, -58);
    this.p = p;
    const only = (...keys: string[]): Img[] => keys.flatMap((k) => (p[k] ? [p[k]] : []));

    this.face = scene.add.container(0, -34, only('faceBack', 'eyes', 'mouth', 'faceFront'));
    this.head = scene.add.container(0, -58, [...only('hairBack', 'skull'), this.face, ...only('rear', 'hairFront')]);
    p.rear?.setVisible(false);
    this.front = [...only('cape', 'legL', 'legR', 'armL', 'torso', 'chest', 'armR'), this.head, p.mic!];
    this.back = [...only('legL', 'legR', 'armL', 'armR', 'torso', 'cape'), this.head, p.chest!, p.mic!];
    this.rig = scene.add.container(0, 0, this.front);
    this.root = scene.add.container(0, 0, [this.rig]);
    this.top = (58 + Math.max(66, -(art.hairFront?.box[1] ?? -66), -(art.skull.box[1] ?? -66)) - 6) * ART;
  }

  destroy(): void { this.root.destroy(true); }

  private setFace(eye: EyeSet, lip: MouthSet): void {
    if (eye !== this.eye) this.swap(this.p.eyes!, `eyes.${this.eye = eye}`);
    if (lip !== this.lip) this.swap(this.p.mouth!, `mouth.${this.lip = lip}`);
  }
  private swap(img: Img, key: string): void {
    const c = cuts.get(`${this.id}.${key}`)!;
    img.setTexture(ATLAS, `${this.id}.${key}`).setOrigin(c.ox, c.oy);
  }

  private turn(away: boolean): void {
    if (away === this.away) return;
    this.away = away;
    // Same children, different stacking: capes and hair cover the back.
    this.rig.list = away ? this.back : this.front;
    this.p.chest!.setVisible(!away);
    this.face.setVisible(!away);
    this.p.rear?.setVisible(away);
    if (!this.p.rear && this.p.hairBack) this.head[away ? 'bringToTop' : 'sendToBack'](this.p.hairBack);
    if (!this.p.rear && this.p.hairFront) this.head.bringToTop(this.p.hairFront);
  }

  update(b: Body, dt: number, mood: Mood, stageRadius: number, beat: number): void {
    const s = this.s;
    const p = this.p;
    this.t += dt;
    const t = this.t;
    const speed = Math.hypot(b.vx, b.vy);
    const run = clamp(speed / CONFIG.player.maxSpeed, 0, 1.6);
    const ease = (rate: number): number => 1 - Math.exp(-dt * rate);

    const falling = b.state === FALLING;
    const fallT = falling ? (CONFIG.respawn.delayMs - b.stateMs) / 1000 : 0;
    const stunned = b.stunMs > 0 && !falling;
    const dashing = b.dashMs > 0;
    const singing = b.singMs > 0 && !falling;
    const dist = Math.hypot(b.x, b.y);
    const teeter = !falling && !dashing && !stunned && mood === 'play' && dist > stageRadius - 20 && run < 0.45;

    // Which way the performer looks. Results always face the house.
    // Anyone standing around turns to face them too: nobody performs to the back wall.
    this.still = run > 0.08 || dashing ? 0 : this.still + dt;
    const rest = this.still > 0.45;
    const face = ease(rest ? 6 : 14);
    s.fx += ((mood !== 'play' ? 0 : rest ? b.fx * 0.6 : b.fx) - s.fx) * face;
    s.fy += ((mood !== 'play' ? 1 : rest ? Math.max(b.fy, 0.45) : b.fy) - s.fy) * face;
    this.turn(s.fy < (this.away ? -0.4 : -0.55) && !singing && !stunned && !falling);

    this.stride += dt * (4 + run * 13) * (run > 0.06 ? 1 : 0);
    const step = Math.sin(this.stride);
    const moving = run > 0.06 && !stunned && !falling && mood === 'play' ? Math.min(1, run + 0.25) : 0;

    // Targets for this frame.
    let lean = s.fx * 0.13 * moving + step * 0.05 * moving;
    let squash = 1 + Math.sin(t * 3.1) * 0.018;
    let armL = 0.16 + Math.sin(t * 2.2) * 0.06;
    let armR = 0.16 + Math.sin(t * 2.2 + 0.7) * 0.06;
    let headA = Math.sin(t * 1.3) * 0.035;
    let headY = 0;
    let z = 0;
    let legSwing = 0;
    let spin = 0;
    let shrink = 1;
    let alpha = 1;
    let eye: EyeSet = 'open';
    let lip: MouthSet = 'smile';

    if (moving) {
      z = Math.abs(step) * 8 * moving;
      squash = 1 + (Math.abs(step) - 0.45) * 0.13 * moving;
      legSwing = step * 0.75 * moving;
      armL = 0.35 + step * 0.75 * moving;
      armR = 0.35 - step * 0.75 * moving;
      headA = -lean * 0.5 + Math.cos(this.stride) * 0.05;
    }
    if (dashing) {
      lean = b.dashX * 0.55;
      squash = 0.86;
      armL = b.dashX > 0 ? 1.5 : 0.4;
      armR = b.dashX > 0 ? 0.4 : 1.5;
      lip = 'ouch';
    }
    if (teeter) {
      const w = Math.sin(t * 17);
      const side = b.x / (dist || 1);
      lean = side * 0.2 + w * 0.09;
      armL = 1.6 + w * 0.9;
      armR = 1.6 - w * 0.9;
      lip = 'ouch';
    }
    if (singing || mood === 'win') {
      const belt = 0.5 + 0.5 * Math.sin(t * 13);
      squash = 1.02 + belt * 0.07;
      headA = -0.1 + Math.sin(t * 6.5) * 0.12;
      headY = -2 - belt * 3;
      armL = 2.1 + Math.sin(t * 6.5) * 0.5;
      eye = 'happy';
      lip = belt > 0.38 ? 'wide' : 'sing';
      if (mood === 'win') {
        z = Math.abs(Math.sin(t * 5.2)) * 34;
        armL = 2.5 + Math.sin(t * 10) * 0.3;
        armR = singing ? armR : 2.5 - Math.sin(t * 10) * 0.3;
        lean = Math.sin(t * 5.2) * 0.12;
        legSwing = Math.sin(t * 10.4) * 0.4;
      } else lean *= 0.5;
    } else if (mood === 'lose') {
      headA = 0.16 + Math.sin(t * 1.6) * 0.05;
      headY = 4;
      squash = 0.95 + Math.sin(t * 1.6) * 0.014;
      eye = 'blink';
      lip = 'ouch';
      armL = armR = 0.05;
    }
    if (stunned) {
      const w = Math.sin(t * 34);
      lean = clamp(-b.vx / 700, -0.5, 0.5) + w * 0.06;
      armL = 1.9 + w * 0.5;
      armR = 1.9 - w * 0.5;
      squash = this.wasStunned ? 1.02 : 0.72;
      z = Math.min(16, speed * 0.028);
      eye = 'hurt';
      lip = 'ouch';
    }
    this.wasStunned = stunned;

    if (falling) {
      const w = Math.sin(t * 40);
      z = 230 * fallT - 1150 * fallT * fallT;
      spin = (b.vx >= 0 ? 1 : -1) * Math.max(0, fallT - 0.12) * 7;
      shrink = Math.max(0.45, 1 - fallT * 0.45);
      armL = 2.2 + w * 0.8;
      armR = 2.2 - w * 0.8;
      legSwing = w * 0.9;
      eye = fallT < 0.2 ? 'open' : 'hurt';
      lip = 'wide';
      alpha = clamp((0.86 - fallT) / 0.16, 0, 1);
      headY = -4;
    } else if (b.protectMs > 0) {
      // Dropped back in from the flies, flickering until they can be touched.
      const since = (CONFIG.respawn.protectionMs - b.protectMs) / 1000;
      if (since < 0.32) { const k = 1 - since / 0.32; z = 260 * k * k; squash = 1.15; armL = armR = 2.4; }
      else if (since < 0.45) squash = 0.8;
      alpha = 0.62 + 0.38 * Math.sign(Math.sin(t * 38));
    }

    if (eye === 'open') {
      this.blinkIn -= dt;
      if (this.blinkIn < 0.12) eye = 'blink';
      if (this.blinkIn < 0) this.blinkIn = 1.4 + Math.random() * 3.4;
    }
    this.setFace(eye, lip);

    s.lean += (lean - s.lean) * ease(16);
    s.squash += (squash - s.squash) * ease(stunned && s.squash > 0.9 ? 60 : 22);
    s.armL += (armL - s.armL) * ease(20);
    s.armR += (armR - s.armR) * ease(20);
    s.headA += (headA - s.headA) * ease(14);
    s.headY += (headY - s.headY) * ease(16);

    this.z = z;
    this.visible = alpha > 0.01 && (b.state === ACTIVE || falling);
    this.root.setVisible(this.visible);
    if (!this.visible) return;
    this.root.setAlpha(alpha);
    // Spin around the middle of the body, not the feet.
    const mid = 52 * ART;
    this.rig.setPosition(0, -z - (spin ? mid : 0));
    this.rig.setRotation(s.lean + spin);
    const k = ART * shrink;
    this.rig.setScale(k * (2 - s.squash), k * s.squash);
    if (spin) { this.rig.x += Math.sin(spin) * -mid; this.rig.y += Math.cos(spin) * mid; }

    // Head and face slide with the look direction, which reads as turning.
    const nod = Math.sin(beat * TAU) * 1.4 * (moving ? 0 : 1);
    this.head.setPosition(s.fx * 3, -58 + s.headY + nod);
    this.head.setRotation(s.headA);
    this.face.setPosition(s.fx * 8, -34 + s.fy * 2.5 - 1.5);
    this.face.setScale(1 - Math.abs(s.fx) * 0.13, 1);
    p.hairFront?.setPosition(-s.fx * 1.4, 0);
    p.hairBack?.setPosition(-s.fx * 3.2, 0);
    p.chest!.setPosition(s.fx * 5, -24);
    p.cape?.setRotation(clamp(b.vx / 900, -0.4, 0.4) + Math.sin(t * 9) * 0.05 * moving);

    // Sideways steps swing the legs, steps towards the camera lift them.
    const sideways = falling || mood !== 'play' ? 1 : Math.abs(s.fx);
    p.legL!.setRotation(legSwing * sideways).setY(-24 - Math.max(0, step) * 7 * moving * (1 - sideways * 0.6));
    p.legR!.setRotation(-legSwing * sideways).setY(-24 - Math.max(0, -step) * 7 * moving * (1 - sideways * 0.6));
    p.armL!.setRotation(s.armL);
    const holdsMic = singing && !stunned;
    p.mic!.setVisible(holdsMic);
    if (holdsMic) {
      const bob = Math.sin(t * 13) * 1.5;
      p.armR!.setRotation(-2.86);
      p.mic!.setPosition(24, -71 + bob).setRotation(-0.6 + s.headA * 0.5);
      if (this.rig.list.at(-2) !== p.armR) { this.rig.bringToTop(p.armR!); this.rig.bringToTop(p.mic!); }
    } else {
      p.armR!.setRotation(-s.armR);
      if (this.rig.list.at(-2) === p.armR) this.rig.moveTo(p.armR!, Math.max(0, this.rig.getIndex(this.head)));
    }
  }

  /** Mouth position in world units, relative to the feet. Where notes come from. */
  get mouthY(): number { return -(76 * ART) - this.z; }
}
