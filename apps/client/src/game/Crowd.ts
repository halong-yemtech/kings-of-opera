import Phaser from 'phaser';
import { cutout } from './atlas.ts';
import { STAGE_DEPTH, TILT } from './paint.ts';

interface Fan { body: Phaser.GameObjects.Image; arms: Phaser.GameObjects.Image | null; stick: Phaser.GameObjects.Image | null; x: number; y: number; phase: number; pep: number }

export const DEPTH = { house: -5000, crowdBack: -3000, fallBack: -100, stage: 0, floorFx: 100, actors: 1000, fallFront: 3500, air: 4000, crowdFront: 5000, names: 6000, text: 6500 };

/** Rows of silhouettes around the stage that bob to the beat and leap up when somebody scores. */
export class Crowd {
  private fans: Fan[] = [];
  private energy = 0.25;
  private t = 0;

  constructor(scene: Phaser.Scene, R: number, halfW: number, wing: number, topY: number, bottomY: number, low: boolean) {
    const rows = low ? 3 : 5;
    const rng = new Phaser.Math.RandomDataGenerator(['house']);
    const far = Phaser.Display.Color.ValueToColor(0x230c2c);
    const near = Phaser.Display.Color.ValueToColor(0x57204e);
    for (let row = 0; row < rows; row++) {
      const r = R + 74 + row * 50;
      const n = Math.floor((Math.PI * 2 * r) / (low ? 66 : 52));
      for (let i = 0; i < n; i++) {
        const a = ((i + (row % 2) * 0.5) / n) * Math.PI * 2 + rng.realInRange(-0.02, 0.02);
        const sin = Math.sin(a);
        const x = Math.cos(a) * r;
        // The front rows sit below the stage lip so heads never cover the floor.
        const y = sin * r * TILT + (sin > 0 ? sin * (STAGE_DEPTH + 40) : 0);
        const scale = 0.72 + 0.16 * sin + rng.realInRange(-0.05, 0.05);
        // Nobody pays for a seat behind the curtain.
        if (Math.abs(x) > halfW - wing * 0.2 || y < topY - 10 || y > bottomY + 60) continue;
        const front = sin > 0.12;
        const c = Phaser.Display.Color.Interpolate.ColorWithColor(near, far, rows - 1 || 1, row);
        const wash = rng.realInRange(0.86, 1.12);
        const tint = Phaser.Display.Color.GetColor(Math.min(255, c.r * wash), Math.min(255, c.g * wash), Math.min(255, c.b * wash));
        const depth = (front ? DEPTH.crowdFront : DEPTH.crowdBack) + y;
        const body = cutout(scene, `crowd${rng.integerInRange(0, 5)}`, x, y, scale).setTint(tint).setDepth(depth);
        const arms = rng.frac() < 0.42 ? cutout(scene, 'crowdArms', x, y, scale).setTint(tint).setDepth(depth - 0.1).setVisible(false) : null;
        const stick = !low && rng.frac() < 0.1
          ? cutout(scene, 'glow', x, y, 0.2).setTint(rng.pick([0xff5fa8, 0x4fd8ff, 0xffd34f, 0x8dff7a])).setBlendMode(Phaser.BlendModes.ADD).setDepth(depth + 0.1) : null;
        this.fans.push({ body, arms, stick, x, y, phase: rng.frac() * 6.28, pep: rng.realInRange(0.6, 1.25) });
      }
    }
  }

  cheer(amount: number): void { this.energy = Math.min(1.25, this.energy + amount); }

  update(dt: number, beat: number): void {
    this.t += dt;
    this.energy += (0.2 - this.energy) * (1 - Math.exp(-dt * 0.95));
    const e = this.energy;
    const sway = Math.abs(Math.sin(beat * Math.PI));
    for (const f of this.fans) {
      const jump = Math.abs(Math.sin(this.t * 7.5 * f.pep + f.phase));
      const y = f.y - sway * 3.2 * f.pep - (e > 0.3 ? jump * (e - 0.3) * 32 * f.pep : 0);
      f.body.y = y;
      f.body.rotation = Math.sin(this.t * 1.7 + f.phase) * 0.05;
      if (f.arms) {
        const up = e > 0.42;
        f.arms.visible = up;
        if (up) { f.arms.y = y; f.arms.rotation = Math.sin(this.t * 9 * f.pep + f.phase) * 0.16; }
      }
      if (f.stick) {
        const w = this.t * (2 + e * 3) + f.phase;
        f.stick.setPosition(f.x + Math.sin(w) * 17, y - 44 - Math.abs(Math.cos(w)) * 7);
      }
    }
  }

  destroy(): void {
    for (const f of this.fans) { f.body.destroy(); f.arms?.destroy(); f.stick?.destroy(); }
    this.fans = [];
  }
}
