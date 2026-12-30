/** Tiny helpers for writing cartoon SVG with one consistent ink line. */
export const INK = '#2a1030';

export interface Part {
  /** Bounds [x0, y0, x1, y1] around the pivot at (0, 0). */
  box: readonly [number, number, number, number];
  svg: string;
}
export const part = (box: Part['box'], ...svg: string[]): Part => ({ box, svg: svg.join('') });

const ink = (w: number): string => (w > 0 ? `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"` : '');
/** Filled and inked path. */
export const P = (d: string, fill: string, w = 3): string => `<path d="${d}" fill="${fill}" ${ink(w)}/>`;
/** Flat path without a line, for shading and shine. */
export const F = (d: string, fill: string, o = 1): string => `<path d="${d}" fill="${fill}" opacity="${o}"/>`;
/** Stroke only. */
export const L = (d: string, color = INK, w = 3, o = 1): string =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" opacity="${o}"/>`;
/** Ellipse. */
export const E = (x: number, y: number, rx: number, ry: number, fill: string, w = 3, o = 1): string =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" opacity="${o}" ${ink(w)}/>`;
/** Rounded rectangle. */
export const R = (x: number, y: number, w: number, h: number, r: number, fill: string, s = 3): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${ink(s)}/>`;
/** Group with a transform. */
export const G = (t: string, ...inner: string[]): string => `<g transform="${t}">${inner.join('')}</g>`;
/** Mirror a drawing to the other side as well. */
export const both = (svg: string): string => svg + G('scale(-1,1)', svg);

export const lin = (id: string, ...stops: string[]): string =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
export const rad = (id: string, stops: [number, string, number][]): string =>
  `<radialGradient id="${id}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;

export function star(cx: number, cy: number, outer: number, inner: number, points = 5, turn = -Math.PI / 2): string {
  const pts = Array.from({ length: points * 2 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const a = turn + (i / (points * 2)) * Math.PI * 2;
    return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
  });
  return `M${pts.join('L')}Z`;
}
