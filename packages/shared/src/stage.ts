import { CONFIG } from './config.ts';
import type { Rng } from './rng.ts';

export interface Point { x: number; y: number }

export function stageRadiusFor(playerCount: number): number {
  const table = CONFIG.stage.radius;
  if (table[playerCount]) return table[playerCount]!;
  const sizes = Object.keys(table).map(Number).sort((a, b) => a - b);
  return table[sizes.find((s) => s >= playerCount) ?? sizes[sizes.length - 1]!]!;
}

/** Evenly spaced start marks. Callers order players so that teams alternate. */
export function spawnPoints(count: number, stageRadius: number, offset = -Math.PI / 2): Point[] {
  const r = stageRadius * CONFIG.stage.spawnRing;
  return Array.from({ length: count }, (_, i) => {
    const a = offset + (i / count) * Math.PI * 2;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
}

export interface PlaceLightOptions {
  stageRadius: number;
  radius: number;
  rng: Rng;
  /** Where the last light in this slot was. */
  previous: Point | null;
  /** Lights already on stage. */
  others: { x: number; y: number; r: number }[];
  /** Positions grouped by side, used to avoid handing the light to someone. */
  sides: Point[][];
}

/**
 * Pick a random spot that is fully on stage, away from the last one, clear of
 * other lights and not on top of a performer. Of a handful of valid spots the
 * one where the two nearest sides are most evenly placed wins.
 */
export function placeLight(o: PlaceLightOptions): Point {
  const S = CONFIG.spotlight;
  const reach = Math.max(0, o.stageRadius - o.radius - S.edgeMargin);
  const random = (): Point => {
    const a = o.rng.range(0, Math.PI * 2);
    const r = reach * Math.sqrt(o.rng.next());
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  };
  const ok = (p: Point, strict: number): boolean => {
    if (o.previous && Math.hypot(p.x - o.previous.x, p.y - o.previous.y) < o.stageRadius * S.minTravelFraction * strict) return false;
    for (const s of o.others) if (Math.hypot(p.x - s.x, p.y - s.y) < s.r + o.radius + 50 * strict) return false;
    const clear = (o.radius + CONFIG.player.radius) * strict;
    for (const side of o.sides) for (const q of side) if (Math.hypot(p.x - q.x, p.y - q.y) < clear) return false;
    return true;
  };

  let best: Point | null = null;
  let bestGap = Infinity;
  let found = 0;
  for (let i = 0; i < 90 && found < S.fairnessCandidates; i++) {
    const p = random();
    if (!ok(p, i < 45 ? 1 : 0.5)) continue;
    found++;
    const nearest = o.sides
      .map((side) => Math.min(...side.map((q) => Math.hypot(p.x - q.x, p.y - q.y))))
      .sort((a, b) => a - b);
    const gap = nearest.length > 1 ? nearest[1]! - nearest[0]! : 0;
    if (gap < bestGap) { bestGap = gap; best = p; }
  }
  if (best) return best;
  // Crowded stage: only insist on not overlapping another light.
  for (let i = 0; i < 40; i++) {
    const p = random();
    if (o.others.every((s) => Math.hypot(p.x - s.x, p.y - s.y) >= s.r + o.radius)) return p;
  }
  return random();
}

export interface PlaceCardOptions {
  stageRadius: number;
  rng: Rng;
  lights: { x: number; y: number; r: number }[];
  /** Cards already on stage. */
  cards: Point[];
  performers: Point[];
}

/** A random spot for a card: out of the light, so fetching one is a choice, and not at anyone's feet. */
export function placeCard(o: PlaceCardOptions): Point {
  const reach = o.stageRadius * CONFIG.cards.reach;
  const near = (p: Point, q: Point): number => Math.hypot(p.x - q.x, p.y - q.y);
  let p: Point = { x: 0, y: 0 };
  for (let i = 0; i < 60; i++) {
    const a = o.rng.range(0, Math.PI * 2);
    const r = reach * Math.sqrt(o.rng.next());
    p = { x: Math.cos(a) * r, y: Math.sin(a) * r };
    // Relax a little at a time on a crowded stage.
    const strict = i < 30 ? 1 : 0.6;
    if (o.lights.every((l) => near(p, l) > l.r + CONFIG.cards.radius)
      && o.cards.every((c) => near(p, c) > 120 * strict)
      && o.performers.every((q) => near(p, q) > 90 * strict)) break;
  }
  return p;
}

/** The point on the respawn ring that is farthest from opponents and outside every light. */
export function safeRespawn(
  stageRadius: number,
  opponents: Point[],
  lights: { x: number; y: number; r: number }[],
  rng: Rng,
): Point {
  const R = CONFIG.respawn;
  const start = rng.range(0, Math.PI * 2);
  let best: Point = { x: 0, y: 0 };
  let bestScore = -Infinity;
  for (let i = 0; i < R.candidates; i++) {
    const a = start + (i / R.candidates) * Math.PI * 2;
    const r = stageRadius * R.ringFraction * (i % 2 ? 1 : 0.6);
    const p = { x: Math.cos(a) * r, y: Math.sin(a) * r };
    let score = Math.min(400, ...opponents.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
    for (const l of lights) if (Math.hypot(p.x - l.x, p.y - l.y) < l.r + 30) score -= 150;
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return best;
}
