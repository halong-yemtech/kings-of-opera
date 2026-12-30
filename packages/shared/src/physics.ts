import { CONFIG } from './config.ts';
import { clamp } from './rng.ts';
import type { GameSettings } from './types.ts';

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
  dashMs: number;
  dashCdMs: number;
  dashX: number; dashY: number;
  stunMs: number;
  singMs: number;
  protectMs: number;
}

export interface MoveTuning {
  stageRadius: number;
  maxSpeed: number;
  knock: number;
  dash: boolean;
}

export interface MoveInput { mx: number; my: number; dash: boolean }

export const createBody = (x = 0, y = 0): Body => ({
  x, y, vx: 0, vy: 0, fx: 0, fy: 1, state: ACTIVE, stateMs: 0,
  dashMs: 0, dashCdMs: 0, dashX: 0, dashY: 0, stunMs: 0, singMs: 0, protectMs: 0,
});

export const tuningFor = (s: GameSettings, stageRadius: number): MoveTuning => ({
  stageRadius,
  maxSpeed: CONFIG.player.maxSpeed * CONFIG.tuning.speed[s.speed],
  knock: CONFIG.tuning.knockback[s.knockback],
  dash: s.dash,
});

const down = (v: number, dt: number): number => (v > dt ? v - dt : 0);

/**
 * Advance one performer by one step of movement, ignoring everyone else.
 *
 * The server runs this as the truth and the client runs the same function to
 * predict its own performer, so it must stay deterministic and free of any
 * state beyond its arguments. Returns true if a dash started.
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
    b.dashCdMs = down(b.dashCdMs, dtMs);
    return false;
  }

  let mx = input.mx;
  let my = input.my;
  const mag = Math.hypot(mx, my);
  if (mag > 1) { mx /= mag; my /= mag; }
  const pushing = mag > 0.05;

  let dashed = false;
  if (input.dash && tune.dash && b.dashCdMs <= 0 && b.stunMs <= 0) {
    const n = pushing ? Math.hypot(mx, my) : 1;
    b.dashX = pushing ? mx / n : b.fx;
    b.dashY = pushing ? my / n : b.fy;
    b.dashMs = CONFIG.dash.durationMs;
    b.dashCdMs = CONFIG.dash.cooldownMs;
    dashed = true;
  }

  if (b.dashMs > 0) {
    b.vx = b.dashX * CONFIG.dash.speed;
    b.vy = b.dashY * CONFIG.dash.speed;
    b.fx = b.dashX;
    b.fy = b.dashY;
  } else {
    const top = tune.maxSpeed * (b.singMs > 0 ? CONFIG.capture.singMoveFactor : 1);
    const speed = Math.hypot(b.vx, b.vy);
    const control = b.stunMs > 0 ? P.stunControl : 1;
    let rate: number;
    if (speed > top * 1.05) rate = P.slideFriction + (b.stunMs > 0 ? 0 : P.slideFriction * 0.6);
    else rate = (pushing ? P.accel : P.decel) * control;
    const dx = mx * top - b.vx;
    const dy = my * top - b.vy;
    const gap = Math.hypot(dx, dy);
    const step = rate * dt;
    if (gap <= step) { b.vx = mx * top; b.vy = my * top; }
    else { b.vx += (dx / gap) * step; b.vy += (dy / gap) * step; }

    if (pushing && b.stunMs <= 0) {
      // Turn towards the stick quickly but not instantly.
      const k = clamp(dt * 16, 0, 1);
      const n = Math.hypot(mx, my);
      let fx = b.fx + (mx / n - b.fx) * k;
      let fy = b.fy + (my / n - b.fy) * k;
      const fn = Math.hypot(fx, fy);
      if (fn < 0.05) { fx = mx / n; fy = my / n; } else { fx /= fn; fy /= fn; }
      b.fx = fx; b.fy = fy;
    }

    if (b.stunMs <= 0) {
      const d = Math.hypot(b.x, b.y);
      const into = d - (tune.stageRadius - P.edgeAssistWidth);
      if (into > 0 && d > 0) {
        const nx = b.x / d;
        const ny = b.y / d;
        const out = b.vx * nx + b.vy * ny;
        const limit = top + (P.edgeAssistSpeed - top) * clamp(into / P.edgeAssistWidth, 0, 1);
        if (out > limit) {
          const cut = Math.min(out - limit, 3400 * dt);
          b.vx -= nx * cut;
          b.vy -= ny * cut;
        }
      }
    }
  }

  b.x += b.vx * dt;
  b.y += b.vy * dt;

  if (b.dashMs > 0) {
    b.dashMs = down(b.dashMs, dtMs);
    if (b.dashMs <= 0) {
      b.vx = b.dashX * CONFIG.dash.exitSpeed;
      b.vy = b.dashY * CONFIG.dash.exitSpeed;
    }
  }
  b.dashCdMs = down(b.dashCdMs, dtMs);
  b.stunMs = down(b.stunMs, dtMs);
  b.singMs = down(b.singMs, dtMs);
  b.protectMs = down(b.protectMs, dtMs);
  return dashed;
}

export const isOffStage = (b: Body, stageRadius: number): boolean =>
  Math.hypot(b.x, b.y) > stageRadius + CONFIG.player.fallMargin;

/** Throw a performer in a direction. Speeds add up but are capped. */
export function knock(b: Body, nx: number, ny: number, power: number): void {
  const C = CONFIG.collision;
  b.dashMs = 0;
  // Being hit cancels any motion back into the hit, so knocks always read clearly.
  const along = b.vx * nx + b.vy * ny;
  if (along < 0) { b.vx -= nx * along; b.vy -= ny * along; }
  b.vx += nx * power;
  b.vy += ny * power;
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > C.maxKnock) { b.vx *= C.maxKnock / sp; b.vy *= C.maxKnock / sp; }
  b.stunMs = Math.max(b.stunMs, Math.min(C.stunMaxMs, C.stunBaseMs + power * C.stunPerUnit));
}

export interface Hit { by: number; to: number; power: number; dash: boolean; x: number; y: number }

const collides = (b: Body): boolean => b.state === ACTIVE && b.protectMs <= 0;

/**
 * Resolve every overlapping pair: exchange momentum, throw the victim, then
 * push bodies apart. Teammates are only nudged apart.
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

      const aDash = a.dashMs > 0;
      const bDash = b.dashMs > 0;
      const j2 = ((1 + C.restitution) * closing) / 2;
      a.vx -= nx * j2; a.vy -= ny * j2;
      b.vx += nx * j2; b.vy += ny * j2;

      const isHit = (closing > C.hitThreshold || aDash || bDash) && canHit(i, j);
      if (!isHit) continue;

      // Whoever brought the speed is the attacker. Head-on hits throw both.
      const aShare = clamp(aIn / closing, 0, 1);
      const bShare = 1 - aShare;
      const base = Math.max(0, closing - C.hitThreshold) * C.hitScale;
      const powerFrom = (share: number, dash: boolean): number =>
        (base * share + (dash ? C.dashKnock + closing * C.dashScale : 0)) * tune.knock;
      const toB = powerFrom(aShare, aDash);
      const toA = powerFrom(bShare, bDash);
      if (aDash) a.dashMs = 0;
      if (bDash) b.dashMs = 0;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (toB > 30) {
        knock(b, nx, ny, toB);
        hits.push({ by: i, to: j, power: toB, dash: aDash, x: mx, y: my });
      }
      if (toA > 30) {
        knock(a, -nx, -ny, toA);
        hits.push({ by: j, to: i, power: toA, dash: bDash, x: mx, y: my });
      }
      if (toA <= 30 && toB > 30) { a.vx -= nx * toB * C.recoil; a.vy -= ny * toB * C.recoil; }
      if (toB <= 30 && toA > 30) { b.vx += nx * toA * C.recoil; b.vy += ny * toA * C.recoil; }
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
