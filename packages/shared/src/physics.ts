import { CONFIG } from './config.ts';
import { clamp } from './rng.ts';
import type { CardKind, GameSettings } from './types.ts';

/** Body lifecycle. Benched performers sit out sudden death. */
export const ACTIVE = 0;
export const FALLING = 1;
export const BENCHED = 2;

export interface Body {
  x: number; y: number;
  vx: number; vy: number;
  /** Unit facing vector. */
  fx: number; fy: number;
  state: number;
  /** While falling: time until respawn. */
  stateMs: number;
  /** 1 while running. The direction is locked for as long as this lasts. */
  going: number;
  /** 1 once the current press has been used, so every run needs a new one. */
  held: number;
  /** Time a run still lasts even if the button is let go. */
  runMs: number;
  stunMs: number;
  singMs: number;
  protectMs: number;
  /** Time left on each card effect. */
  strengthMs: number;
  speedMs: number;
  shieldMs: number;
}

export interface MoveTuning {
  stageRadius: number;
  maxSpeed: number;
  knock: number;
}

export interface MoveInput { go: boolean }

export const createBody = (x = 0, y = 0): Body => ({
  x, y, vx: 0, vy: 0, fx: 0, fy: 1, state: ACTIVE, stateMs: 0,
  going: 0, held: 0, runMs: 0, stunMs: 0, singMs: 0, protectMs: 0, strengthMs: 0, speedMs: 0, shieldMs: 0,
});

export const tuningFor = (s: GameSettings, stageRadius: number): MoveTuning => ({
  stageRadius,
  maxSpeed: CONFIG.player.maxSpeed * CONFIG.tuning.speed[s.speed],
  knock: CONFIG.tuning.knockback[s.knockback],
});

const down = (v: number, dt: number): number => (v > dt ? v - dt : 0);

/**
 * Advance one performer by one step of movement, ignoring everyone else.
 *
 * The server runs this as the truth and the client runs the same function to
 * predict its own performer, so it must stay deterministic and free of any
 * state beyond its arguments. Returns true if a run started.
 */
export function stepBody(b: Body, input: MoveInput, tune: MoveTuning, dtMs: number): boolean {
  if (b.state === BENCHED) return false;
  const P = CONFIG.player;
  const dt = dtMs / 1000;

  if (b.state === FALLING) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vx *= 0.96;
    b.vy *= 0.96;
    b.stateMs = down(b.stateMs, dtMs);
    return false;
  }

  let started = false;
  if (!input.go) b.held = 0;
  if (input.go && !b.held && b.stunMs <= 0) {
    b.held = 1;
    b.going = 1;
    b.runMs = P.minRunMs;
    started = true;
  } else if (!input.go && b.runMs <= 0) b.going = 0;
  const running = b.going === 1;

  if (!running) {
    // The spin never stops for anything but a run, so its rhythm can be learned.
    const c = Math.cos(P.turnRate * dt);
    const n = Math.sin(P.turnRate * dt);
    const fx = b.fx * c - b.fy * n;
    const fy = b.fx * n + b.fy * c;
    const size = Math.hypot(fx, fy) || 1;
    b.fx = fx / size;
    b.fy = fy / size;
  }

  const top = tune.maxSpeed * (b.singMs > 0 ? CONFIG.capture.singMoveFactor : 1) * (b.speedMs > 0 ? CONFIG.cards.speedFactor : 1);
  const speed = Math.hypot(b.vx, b.vy);
  let rate: number;
  if (speed > top * 1.05) rate = P.slideFriction + (b.stunMs > 0 ? 0 : P.slideFriction * 0.6);
  else rate = running ? P.accel : P.decel * (b.stunMs > 0 ? P.stunControl : 1);
  const wantX = running ? b.fx * top : 0;
  const wantY = running ? b.fy * top : 0;
  const dx = wantX - b.vx;
  const dy = wantY - b.vy;
  const gap = Math.hypot(dx, dy);
  const step = rate * dt;
  if (gap <= step) { b.vx = wantX; b.vy = wantY; }
  else { b.vx += (dx / gap) * step; b.vy += (dy / gap) * step; }

  if (b.stunMs <= 0) {
    const d = Math.hypot(b.x, b.y);
    const into = d - (tune.stageRadius - P.edgeAssistWidth);
    if (into > 0 && speed <= top * 1.05) {
      const nx = b.x / d;
      const ny = b.y / d;
      const out = b.vx * nx + b.vy * ny;
      const limit = top + (P.edgeAssistSpeed - top) * clamp(into / P.edgeAssistWidth, 0, 1);
      if (out > limit) {
        const cut = Math.min(out - limit, P.edgeAssistBrake * dt);
        b.vx -= nx * cut;
        b.vy -= ny * cut;
      }
    }
  }

  b.x += b.vx * dt;
  b.y += b.vy * dt;

  b.runMs = down(b.runMs, dtMs);
  b.stunMs = down(b.stunMs, dtMs);
  b.singMs = down(b.singMs, dtMs);
  b.protectMs = down(b.protectMs, dtMs);
  b.strengthMs = down(b.strengthMs, dtMs);
  b.speedMs = down(b.speedMs, dtMs);
  b.shieldMs = down(b.shieldMs, dtMs);
  return started;
}

/** Start a card's effect, or start it over if it is already running. */
export function giveCard(b: Body, kind: CardKind): void {
  b[`${kind}Ms`] = CONFIG.cards.effectMs;
}

export const isOffStage = (b: Body, stageRadius: number): boolean =>
  Math.hypot(b.x, b.y) > stageRadius + CONFIG.player.fallMargin;

/** Throw a performer in a direction. Speeds add up but are capped. Returns the push that got past a shield. */
export function knock(b: Body, nx: number, ny: number, force: number): number {
  const C = CONFIG.collision;
  const power = force * (b.shieldMs > 0 ? CONFIG.cards.shieldFactor : 1);
  // The run is over. `held` stays set, so a button still down does not start another.
  b.going = 0;
  b.runMs = 0;
  // Being hit cancels any motion back into the hit, so knocks always read clearly.
  const along = b.vx * nx + b.vy * ny;
  if (along < 0) { b.vx -= nx * along; b.vy -= ny * along; }
  b.vx += nx * power;
  b.vy += ny * power;
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > C.maxKnock) { b.vx *= C.maxKnock / sp; b.vy *= C.maxKnock / sp; }
  b.stunMs = Math.max(b.stunMs, Math.min(C.stunMaxMs, C.stunBaseMs + power * C.stunPerUnit));
  return power;
}

export interface Hit {
  by: number; to: number; power: number; x: number; y: number;
  /** The hitter held a strength card. */
  strong: boolean;
  /** Only the bounce back from someone else's charge. */
  recoil: boolean;
}

const collides = (b: Body): boolean => b.state === ACTIVE && b.protectMs <= 0;

/**
 * Resolve every overlapping pair: throw both rivals away from each other, then
 * push bodies apart. Whoever ran in faster pushes harder, and strength cards
 * and shields change the balance. Teammates are only nudged apart.
 */
export function collideBodies(
  bodies: Body[],
  sameTeam: (i: number, j: number) => boolean,
  tune: MoveTuning,
  canHit: (i: number, j: number) => boolean,
): Hit[] {
  const C = CONFIG.collision;
  const min = CONFIG.player.radius * 2;
  const hits: Hit[] = [];

  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i]!;
    if (!collides(a)) continue;
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j]!;
      if (!collides(b) || sameTeam(i, j)) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= min) continue;
      const [nx, ny] = d > 0.001 ? [dx / d, dy / d] : fallbackNormal(i, j);
      const aIn = a.vx * nx + a.vy * ny;
      const bIn = -(b.vx * nx + b.vy * ny);
      const closing = aIn + bIn;
      if (closing <= 0) continue;

      if (closing <= C.touchSpeed || !canHit(i, j)) {
        const swap = ((1 + C.restitution) * closing) / 2;
        a.vx -= nx * swap; a.vy -= ny * swap;
        b.vx += nx * swap; b.vy += ny * swap;
        continue;
      }

      const force = (from: Body, speed: number): number =>
        (C.pushBase + Math.max(0, speed) * C.pushScale) * tune.knock * (from.strengthMs > 0 ? CONFIG.cards.strengthFactor : 1);
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2;
      const toB = knock(b, nx, ny, force(a, aIn));
      const toA = knock(a, -nx, -ny, force(b, bIn));
      hits.push({ by: i, to: j, power: toB, x, y, strong: a.strengthMs > 0, recoil: aIn < C.attackSpeed && aIn < bIn });
      hits.push({ by: j, to: i, power: toA, x, y, strong: b.strengthMs > 0, recoil: bIn < C.attackSpeed && bIn < aIn });
    }
  }

  // Several passes so a pile-up of eight settles instead of jittering.
  for (let pass = 0; pass < C.separationPasses; pass++) {
    let moved = false;
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i]!;
      if (!collides(a)) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j]!;
        if (!collides(b)) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const gap = min - d;
        if (gap <= 0.01) continue;
        const [nx, ny] = d > 0.001 ? [dx / d, dy / d] : fallbackNormal(i, j);
        const half = gap / 2;
        a.x -= nx * half; a.y -= ny * half;
        b.x += nx * half; b.y += ny * half;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return hits;
}

/** Two bodies on the exact same point still need a direction to separate in. */
function fallbackNormal(i: number, j: number): [number, number] {
  const a = (i * 7 + j * 13) * 0.61803 * Math.PI * 2;
  return [Math.cos(a), Math.sin(a)];
}
