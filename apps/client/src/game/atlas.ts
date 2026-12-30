import type Phaser from 'phaser';
import { CAST } from '../art/cast.ts';
import type { Part } from '../art/draw.ts';
import { PROPS, PROP_DEFS } from '../art/props.ts';

export const ATLAS = 'cast';
export interface Cut { ox: number; oy: number }
/** Joint position inside each frame, as a 0..1 origin. */
export const cuts = new Map<string, Cut>();
export let atlasRes = 2;

function collect(): [string, Part][] {
  const list: [string, Part][] = Object.entries(PROPS);
  for (const [id, a] of Object.entries(CAST)) {
    for (const key of ['cape', 'legL', 'legR', 'torso', 'chest', 'arm', 'hairBack', 'skull', 'rear', 'faceBack', 'faceFront', 'hairFront'] as const) {
      const p = a[key];
      if (p) list.push([`${id}.${key}`, p]);
    }
    for (const [k, p] of Object.entries(a.eyes)) list.push([`${id}.eyes.${k}`, p]);
    for (const [k, p] of Object.entries(a.mouth)) list.push([`${id}.mouth.${k}`, p]);
  }
  return list;
}

/**
 * Rasterise every puppet part and prop into one texture. A single texture
 * means the whole cast, crowd and effects draw in very few GPU batches.
 */
export async function buildAtlas(textures: Phaser.Textures.TextureManager, low: boolean): Promise<void> {
  atlasRes = low ? 1.5 : 2.6;
  const W = low ? 2048 : 4096;
  const H = 2048;
  const pad = 3;
  const parts = collect().map(([name, p]) => ({
    name, p, w: Math.ceil((p.box[2] - p.box[0]) * atlasRes), h: Math.ceil((p.box[3] - p.box[1]) * atlasRes), x: 0, y: 0,
  }));
  parts.sort((a, b) => b.h - a.h);
  let x = pad;
  let y = pad;
  let row = 0;
  for (const q of parts) {
    if (x + q.w + pad > W) { x = pad; y += row + pad; row = 0; }
    q.x = x;
    q.y = y;
    x += q.w + pad;
    row = Math.max(row, q.h);
  }
  if (y + row > H) throw new Error(`Artwork needs ${y + row}px of atlas, only ${H} available`);

  const defs = PROP_DEFS + Object.values(CAST).map((a) => a.defs).join('');
  const body = parts.map(({ p, x: px, y: py, w, h }) =>
    `<svg x="${px}" y="${py}" width="${w}" height="${h}" viewBox="${p.box[0]} ${p.box[1]} ${p.box[2] - p.box[0]} ${p.box[3] - p.box[1]}" preserveAspectRatio="none">${p.svg}</svg>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${defs}</defs>${body}</svg>`;
  const img = new Image(W, H);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  canvas.getContext('2d')!.drawImage(img, 0, 0);
  URL.revokeObjectURL(url);

  const tex = textures.addCanvas(ATLAS, canvas)!;
  for (const q of parts) {
    tex.add(q.name, 0, q.x, q.y, q.w, q.h);
    const b = q.p.box;
    cuts.set(q.name, { ox: -b[0] / (b[2] - b[0]), oy: -b[1] / (b[3] - b[1]) });
  }
}

/** An atlas image that pivots on its joint and is sized in artwork units. */
export function cutout(scene: Phaser.Scene, name: string, x = 0, y = 0, scale = 1): Phaser.GameObjects.Image {
  const c = cuts.get(name)!;
  return scene.add.image(x, y, ATLAS, name).setOrigin(c.ox, c.oy).setScale(scale / atlasRes);
}
