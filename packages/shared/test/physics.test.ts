import { describe, expect, it } from 'vitest';
import {
  CONFIG, DEFAULT_SETTINGS, Rng, TICK_MS, collideBodies, createBody, knock, stepBody, tuningFor, type Body,
} from '../src/index.ts';

const tune = tuningFor(DEFAULT_SETTINGS, 400);
const rivals = () => false;
const mates = () => true;
const always = () => true;
const still = { mx: 0, my: 0, dash: false };
const D = CONFIG.player.radius * 2;
const speed = (b: Body) => Math.hypot(b.vx, b.vy);
const at = (x: number, y: number, vx = 0, vy = 0) => Object.assign(createBody(x, y), { vx, vy });

describe('movement', () => {
  it('accelerates to top speed and glides to a stop', () => {
    const b = createBody();
    stepBody(b, { mx: 1, my: 0, dash: false }, tune, TICK_MS);
    expect(b.vx).toBeGreaterThan(0);
    expect(b.vx).toBeLessThan(tune.maxSpeed);
    for (let i = 0; i < 20; i++) stepBody(b, { mx: 1, my: 0, dash: false }, tune, TICK_MS);
    expect(b.vx).toBeCloseTo(tune.maxSpeed);
    stepBody(b, still, tune, TICK_MS);
    expect(b.vx).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) stepBody(b, still, tune, TICK_MS);
    expect(speed(b)).toBe(0);
  });

  it('gives no advantage to diagonal or oversized input', () => {
    const b = createBody();
    for (let i = 0; i < 20; i++) stepBody(b, { mx: 50, my: 50, dash: false }, tune, TICK_MS);
    expect(speed(b)).toBeCloseTo(tune.maxSpeed);
  });

  it('dashes once per cooldown', () => {
    const b = createBody();
    const go = { mx: 1, my: 0, dash: true };
    let dashes = 0;
    const ticks = Math.ceil((CONFIG.dash.cooldownMs * 2) / TICK_MS) - 2;
    for (let i = 0; i < ticks; i++) { if (stepBody(b, go, tune, TICK_MS)) dashes++; b.x = 0; }
    expect(dashes).toBe(2);
  });

  it('does not dash when the host turned it off', () => {
    const b = createBody();
    expect(stepBody(b, { mx: 1, my: 0, dash: true }, tuningFor({ ...DEFAULT_SETTINGS, dash: false }, 400), TICK_MS)).toBe(false);
  });

  it('is deterministic, so prediction matches the server', () => {
    const run = () => {
      const b = createBody();
      const rng = new Rng(5);
      for (let i = 0; i < 200; i++) stepBody(b, { mx: rng.range(-1, 1), my: rng.range(-1, 1), dash: rng.chance(0.05) }, tune, TICK_MS);
      return b;
    };
    expect(run()).toEqual(run());
  });
});

describe('collisions', () => {
  it('throws a standing victim and barely moves the attacker', () => {
    const a = at(0, 0, 275);
    const b = at(D - 4, 0);
    const hits = collideBodies([a, b], rivals, tune, always);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ by: 0, to: 1, dash: false });
    expect(b.vx).toBeGreaterThan(a.vx);
    expect(b.stunMs).toBeGreaterThan(0);
    expect(a.stunMs).toBe(0);
  });

  it('hits harder at higher speed and hardest when dashing', () => {
    const knockAt = (v: number, dash = 0) => {
      const a = Object.assign(at(0, 0, v), { dashMs: dash });
      const b = at(D - 4, 0);
      collideBodies([a, b], rivals, tune, always);
      return b.vx;
    };
    expect(knockAt(275)).toBeGreaterThan(knockAt(220));
    expect(knockAt(220)).toBeGreaterThan(knockAt(80));
    expect(knockAt(760, 100)).toBeGreaterThan(knockAt(275) * 2);
  });

  it('never knocks a teammate, only nudges them apart', () => {
    const a = Object.assign(at(0, 0, 760), { dashMs: 100 });
    const b = at(D - 10, 0);
    expect(collideBodies([a, b], mates, tune, always)).toEqual([]);
    expect(b.vx).toBe(0);
    expect(b.stunMs).toBe(0);
    expect(b.x - a.x).toBeCloseTo(D);
  });

  it('separates performers standing on the same point', () => {
    const list = [createBody(0, 0), createBody(0, 0)];
    collideBodies(list, rivals, tune, always);
    expect(Math.hypot(list[0]!.x - list[1]!.x, list[0]!.y - list[1]!.y)).toBeCloseTo(D);
  });

  it('ignores performers under respawn protection', () => {
    const a = at(0, 0, 275);
    const b = Object.assign(at(10, 0), { protectMs: 500 });
    expect(collideBodies([a, b], rivals, tune, always)).toEqual([]);
    expect(b.x).toBe(10);
  });

  it('stays finite, capped and separated with eight performers piling in', () => {
    const rng = new Rng(3);
    const list = Array.from({ length: 8 }, () => createBody(rng.range(-60, 60), rng.range(-60, 60)));
    for (let t = 0; t < 600; t++) {
      for (const b of list) {
        const d = Math.hypot(b.x, b.y) || 1;
        stepBody(b, { mx: -b.x / d, my: -b.y / d, dash: rng.chance(0.02) }, tune, TICK_MS);
      }
      collideBodies(list, rivals, tune, always);
      for (const b of list) {
        expect(Number.isFinite(b.x + b.y + b.vx + b.vy)).toBe(true);
        expect(speed(b)).toBeLessThan(CONFIG.collision.maxKnock * 1.8);
      }
    }
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      expect(Math.hypot(list[i]!.x - list[j]!.x, list[i]!.y - list[j]!.y)).toBeGreaterThan(D * 0.55);
    }
  });

  it('caps stacked knocks', () => {
    const b = createBody();
    for (let i = 0; i < 10; i++) knock(b, 1, 0, 900);
    expect(b.vx).toBeLessThanOrEqual(CONFIG.collision.maxKnock + 1e-6);
    expect(b.stunMs).toBeLessThanOrEqual(CONFIG.collision.stunMaxMs);
  });
});
