import { describe, expect, it } from 'vitest';
import {
  CONFIG, DEFAULT_SETTINGS, Rng, TICK_MS, collideBodies, createBody, giveCard, isOffStage, knock, stepBody, tuningFor, type Body,
} from '../src/index.ts';

const tune = tuningFor(DEFAULT_SETTINGS, 400);
const rivals = () => false;
const mates = () => true;
const always = () => true;
const off = { go: false };
const on = { go: true };
const steps = (b: Body, input: { go: boolean }, n: number) => { for (let i = 0; i < n; i++) stepBody(b, input, tune, TICK_MS); };
const heading = (b: Body) => Math.atan2(b.fy, b.fx);
/** Facing right, unlike a new body, which faces the audience. */
const right = (x = 0, y = 0) => Object.assign(createBody(x, y), { fx: 1, fy: 0 });
const D = CONFIG.player.radius * 2;
const speed = (b: Body) => Math.hypot(b.vx, b.vy);
const at = (x: number, y: number, vx = 0, vy = 0) => Object.assign(createBody(x, y), { vx, vy });

describe('movement', () => {
  it('turns steadily one way while the button is up, without going anywhere', () => {
    const b = right();
    const turns: number[] = [];
    for (let i = 0; i < 90; i++) {
      const before = heading(b);
      stepBody(b, off, tune, TICK_MS);
      const turn = heading(b) - before;
      turns.push(turn < -Math.PI ? turn + Math.PI * 2 : turn);
    }
    for (const t of turns) expect(t).toBeCloseTo(CONFIG.player.turnRate / 30);
    expect([b.x, b.y]).toEqual([0, 0]);
  });

  it('runs the way it faces for as long as the button is held, then glides to a stop', () => {
    const b = right();
    steps(b, off, 10);
    const aim = { x: b.fx, y: b.fy };
    steps(b, on, 20);
    expect([b.fx, b.fy]).toEqual([aim.x, aim.y]);
    expect(b.vx).toBeCloseTo(aim.x * tune.maxSpeed);
    expect(b.vy).toBeCloseTo(aim.y * tune.maxSpeed);
    stepBody(b, off, tune, TICK_MS);
    expect(speed(b)).toBeGreaterThan(0);
    expect(heading(b)).not.toBeCloseTo(Math.atan2(aim.y, aim.x));
    steps(b, off, 20);
    expect(speed(b)).toBe(0);
  });

  it('makes even the shortest tap a useful step', () => {
    const b = right();
    steps(b, on, 1);
    steps(b, off, 30);
    expect(Math.hypot(b.x, b.y)).toBeGreaterThan(CONFIG.player.radius);
    expect(Math.hypot(b.x, b.y)).toBeLessThan(CONFIG.player.radius * 5);
  });

  it('needs a new press after a push, however long the button stays down', () => {
    const b = right();
    steps(b, on, 5);
    knock(b, -1, 0, 400);
    steps(b, on, 60);
    expect(b.going).toBe(0);
    expect(speed(b)).toBe(0);
    steps(b, off, 1);
    steps(b, on, 1);
    expect(b.going).toBe(1);
  });

  it('remembers a press made while still reeling', () => {
    const b = right();
    knock(b, -1, 0, 400);
    steps(b, off, 2);
    steps(b, on, 1);
    expect(b.going).toBe(0);
    steps(b, on, 20);
    expect(b.going).toBe(1);
  });

  it('is deterministic, so prediction matches the server', () => {
    const run = () => {
      const b = createBody();
      const rng = new Rng(5);
      for (let i = 0; i < 200; i++) stepBody(b, { go: rng.chance(0.6) }, tune, TICK_MS);
      return b;
    };
    expect(run()).toEqual(run());
  });

  it('is quicker with a speed card until it runs out', () => {
    const b = right();
    giveCard(b, 'speed');
    steps(b, on, 20);
    expect(speed(b)).toBeCloseTo(tune.maxSpeed * CONFIG.cards.speedFactor);
    for (let t = 0; t < CONFIG.cards.effectMs; t += TICK_MS) { stepBody(b, on, tune, TICK_MS); b.x = b.y = 0; }
    expect(b.speedMs).toBe(0);
    expect(speed(b)).toBeLessThan(tune.maxSpeed * 1.06);
  });
});

describe('collisions', () => {
  it('pushes both sides away from each other, the slower one harder', () => {
    const a = at(0, 0, 330);
    const b = at(D - 4, 0);
    const hits = collideBodies([a, b], rivals, tune, always);
    expect(hits.map((h) => [h.by, h.to, h.recoil])).toEqual([[0, 1, false], [1, 0, true]]);
    expect(a.vx).toBeLessThan(0);
    expect(b.vx).toBeGreaterThan(-a.vx * 2);
    expect(a.stunMs).toBeGreaterThan(0);
    expect(b.stunMs).toBeGreaterThan(a.stunMs);
  });

  it('is even when both run in equally fast', () => {
    const a = at(0, 0, 330);
    const b = at(D - 4, 0, -330);
    collideBodies([a, b], rivals, tune, always);
    expect(a.vx).toBeCloseTo(-b.vx);
    expect(b.vx).toBeGreaterThan(330);
  });

  it('pushes harder at higher speed', () => {
    const pushAt = (v: number) => {
      const b = at(D - 4, 0);
      collideBodies([at(0, 0, v), b], rivals, tune, always);
      return b.vx;
    };
    expect(pushAt(330)).toBeGreaterThan(pushAt(220));
    expect(pushAt(220)).toBeGreaterThan(pushAt(80));
  });

  it('can push someone right off the stage', () => {
    const b = at(tune.stageRadius - 110, 0);
    collideBodies([at(b.x - D + 4, 0, 330), b], rivals, tune, always);
    let fell = false;
    for (let i = 0; i < 60 && !fell; i++) { stepBody(b, off, tune, TICK_MS); fell = isOffStage(b, tune.stageRadius); }
    expect(fell).toBe(true);
  });

  it('lets strength cards push harder and shields soak it up', () => {
    const push = (mine: 'strength' | null, theirs: 'shield' | null) => {
      const a = at(0, 0, 200);
      const b = at(D - 4, 0);
      if (mine) giveCard(a, mine);
      if (theirs) giveCard(b, theirs);
      collideBodies([a, b], rivals, tune, always);
      return b.vx;
    };
    const plain = push(null, null);
    expect(push('strength', null)).toBeCloseTo(plain * CONFIG.cards.strengthFactor);
    expect(push(null, 'shield')).toBeCloseTo(plain * CONFIG.cards.shieldFactor);
  });

  it('never knocks a teammate, only nudges them apart', () => {
    const a = at(0, 0, 760);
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
        // Run whenever facing the middle.
        stepBody(b, { go: b.x * b.fx + b.y * b.fy < 0 && rng.chance(0.95) }, tune, TICK_MS);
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
