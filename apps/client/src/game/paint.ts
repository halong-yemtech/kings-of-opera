/** Set painting: everything big enough to deserve its own canvas. */
export const TILT = 0.6;
export const STAGE_DEPTH = 62;

const canvasOf = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return [c, c.getContext('2d')!];
};
/** Repeatable noise, so the boards look the same every time. */
const noise = (n: number): number => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/** The round wooden stage, seen from slightly above. Centre of the floor is at (w/2, `floorY`). */
export function paintStage(R: number, k: number): { canvas: HTMLCanvasElement; floorY: number } {
  const m = 46;
  const W = (R + m) * 2;
  const H = R * TILT * 2 + STAGE_DEPTH + m * 2;
  const [canvas, g] = canvasOf(W * k, H * k);
  g.scale(k, k);
  const cx = W / 2;
  const cy = m + R * TILT;

  // Pit shadow around the base.
  g.save();
  g.translate(cx, cy + STAGE_DEPTH * 0.8);
  g.scale(1, TILT);
  const sh = g.createRadialGradient(0, 0, R * 0.8, 0, 0, R + m);
  sh.addColorStop(0, 'rgba(8,2,12,.95)');
  sh.addColorStop(1, 'rgba(8,2,12,0)');
  g.fillStyle = sh;
  g.beginPath(); g.arc(0, 0, R + m, 0, 7); g.fill();
  g.restore();

  // Velvet skirt.
  const skirt = new Path2D();
  skirt.ellipse(cx, cy, R, R * TILT, 0, 0, Math.PI);
  skirt.lineTo(cx - R, cy + STAGE_DEPTH);
  skirt.ellipse(cx, cy + STAGE_DEPTH, R, R * TILT, 0, Math.PI, 0, true);
  skirt.closePath();
  g.fillStyle = '#6d0f2c';
  g.fill(skirt);
  g.save();
  g.clip(skirt);
  const folds = Math.round(R / 7);
  for (let i = 0; i < folds; i++) {
    const a0 = (i / folds) * Math.PI;
    const a1 = ((i + 1) / folds) * Math.PI;
    const x0 = cx + Math.cos(a0) * R;
    const x1 = cx + Math.cos(a1) * R;
    const lit = 0.35 + 0.65 * Math.sin((a0 + a1) / 2);
    const gr = g.createLinearGradient(x0, 0, x1, 0);
    gr.addColorStop(0, `rgba(30,2,16,${0.75 - lit * 0.25})`);
    gr.addColorStop(0.45, `rgba(232,52,88,${0.55 * lit})`);
    gr.addColorStop(1, `rgba(40,2,18,${0.8 - lit * 0.25})`);
    g.fillStyle = gr;
    g.fillRect(Math.min(x0, x1) - 0.5, cy, Math.abs(x1 - x0) + 1, R * TILT + STAGE_DEPTH + 4);
  }
  g.restore();
  // Gold swags and tassels hang along the front.
  const swags = Math.round(R / 26);
  const onRim = (a: number, dy: number): [number, number] => [cx + Math.cos(a) * R, cy + Math.sin(a) * R * TILT + dy];
  for (let i = 0; i < swags; i++) {
    const a0 = (i / swags) * Math.PI;
    const a1 = ((i + 1) / swags) * Math.PI;
    const [x0, y0] = onRim(a0, 15);
    const [x1, y1] = onRim(a1, 15);
    const [mx, my] = onRim((a0 + a1) / 2, 15);
    for (const [w, c] of [[6.5, '#2a1030'], [3.6, '#ffc83d']] as const) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.lineCap = 'round';
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my + 27, x1, y1); g.stroke();
    }
    g.fillStyle = '#2a1030';
    g.beginPath(); g.arc(x0, y0 + 2, 5.4, 0, 7); g.fill();
    g.fillStyle = '#ffe07a';
    g.beginPath(); g.arc(x0, y0 + 2, 3.4, 0, 7); g.fill();
  }

  // Floor.
  g.save();
  g.translate(cx, cy);
  g.scale(1, TILT);
  g.beginPath(); g.arc(0, 0, R, 0, 7); g.fillStyle = '#5a2716'; g.fill();
  g.save();
  g.beginPath(); g.arc(0, 0, R - 1, 0, 7); g.clip();
  const plank = 40;
  const shades = ['#8d4a26', '#97522b', '#84431f', '#9d5a30', '#8a4724'];
  for (let i = -Math.ceil(R / plank); i <= R / plank; i++) {
    const y = i * plank;
    let x = -R - noise(i + 3) * 190;
    let n = 0;
    while (x < R) {
      const len = 190 + noise(i * 7 + n) * 150;
      const seed = i * 31 + n * 17;
      g.fillStyle = shades[Math.floor(noise(seed) * shades.length)]!;
      g.fillRect(x, y, len, plank);
      g.fillStyle = 'rgba(255,205,140,.13)';
      g.fillRect(x, y + 2, len, 3);
      g.strokeStyle = 'rgba(52,18,10,.22)';
      g.lineWidth = 1.4;
      for (let q = 0; q < 3; q++) {
        const gy = y + 8 + q * 10 + noise(seed + q) * 5;
        g.beginPath(); g.moveTo(x + 8, gy);
        g.bezierCurveTo(x + len * 0.3, gy - 5 * noise(seed + q + 5), x + len * 0.6, gy + 6 * noise(seed + q + 9), x + len - 8, gy);
        g.stroke();
      }
      g.fillStyle = 'rgba(40,12,8,.75)';
      g.fillRect(x - 1.2, y, 2.4, plank);
      for (const [nx, ny] of [[7, 9], [7, plank - 9], [len - 7, 9], [len - 7, plank - 9]] as const) { g.beginPath(); g.arc(x + nx, y + ny, 1.9, 0, 7); g.fill(); }
      x += len;
      n++;
    }
    g.fillStyle = 'rgba(40,12,8,.7)';
    g.fillRect(-R, y - 1.2, R * 2, 2.4);
  }
  // Inlaid emblem: a compass of stage lights. Low contrast so it never competes with a real one.
  g.globalAlpha = 0.34;
  g.strokeStyle = '#4a1c10';
  for (const [r, w] of [[R * 0.3, 7], [R * 0.33, 2.4], [R * 0.115, 4]] as const) { g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const long = i % 2 === 0;
    const r1 = R * (long ? 0.285 : 0.21);
    const s = long ? 0.105 : 0.07;
    g.fillStyle = long ? '#f0b765' : '#4a1c10';
    g.beginPath();
    g.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
    g.lineTo(Math.cos(a + s * 1.6) * R * 0.13, Math.sin(a + s * 1.6) * R * 0.13);
    g.lineTo(Math.cos(a - s * 1.6) * R * 0.13, Math.sin(a - s * 1.6) * R * 0.13);
    g.fill();
  }
  g.globalAlpha = 1;

  // Dark border marks where the floor ends.
  const band = 24;
  g.lineWidth = band;
  g.strokeStyle = '#3d1420';
  g.beginPath(); g.arc(0, 0, R - band / 2, 0, 7); g.stroke();
  g.lineWidth = 3.4;
  g.strokeStyle = '#e9a93c';
  g.beginPath(); g.arc(0, 0, R - band, 0, 7); g.stroke();
  const gems = Math.round(R / 7);
  for (let i = 0; i < gems; i++) {
    const a = (i / gems) * Math.PI * 2;
    g.save();
    g.translate(Math.cos(a) * (R - band / 2), Math.sin(a) * (R - band / 2));
    g.rotate(a);
    g.fillStyle = i % 2 ? '#8d2440' : '#c98a34';
    g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 0); g.lineTo(0, 7); g.lineTo(-5, 0); g.fill();
    g.restore();
  }
  // House lighting: warm in the middle, falling into shade at the sides.
  const light = g.createRadialGradient(0, -R * 0.15, R * 0.1, 0, 0, R);
  light.addColorStop(0, 'rgba(255,196,120,.16)');
  light.addColorStop(0.55, 'rgba(60,10,50,.12)');
  light.addColorStop(1, 'rgba(26,4,40,.55)');
  g.fillStyle = light;
  g.fillRect(-R, -R, R * 2, R * 2);
  g.restore();
  g.lineWidth = 5;
  g.strokeStyle = '#2a1030';
  g.beginPath(); g.arc(0, 0, R, 0, 7); g.stroke();
  g.lineWidth = 3;
  g.strokeStyle = '#ffd36b';
  g.beginPath(); g.arc(0, 0, R - 3.5, 0, 7); g.stroke();
  g.restore();
  return { canvas, floorY: cy };
}

/** A lit circle, drawn flat and tilted later. The rim sits at 80% of the half-width. */
export function paintPool(): HTMLCanvasElement {
  const [c, g] = canvasOf(512, 512);
  const r = 256 * 0.8;
  const halo = g.createRadialGradient(256, 256, r * 0.9, 256, 256, 256);
  halo.addColorStop(0, 'rgba(255,255,255,.55)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, 512, 512);
  g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.arc(256, 256, r, 0, 7); g.fill();
  g.globalCompositeOperation = 'source-over';
  const fill = g.createRadialGradient(256, 256, 0, 256, 256, r);
  fill.addColorStop(0, 'rgba(255,255,255,.82)');
  fill.addColorStop(0.7, 'rgba(255,255,255,.6)');
  fill.addColorStop(1, 'rgba(255,255,255,.72)');
  g.fillStyle = fill;
  g.beginPath(); g.arc(256, 256, r, 0, 7); g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 9;
  g.beginPath(); g.arc(256, 256, r - 4, 0, 7); g.stroke();
  return c;
}

/** A soft cone of light. Bright at the lamp, wide and faint at the floor. */
export function paintBeam(): HTMLCanvasElement {
  const w = 256;
  const h = 512;
  const [c, g] = canvasOf(w, h);
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const half = (0.05 + 0.95 * t) * (w / 2) * 0.96;
    const fade = (0.95 - 0.55 * t) * Math.min(1, (1 - t) / 0.1);
    for (let x = 0; x < w; x++) {
      const d = Math.abs(x - w / 2 + 0.5) / half;
      const edge = d >= 1 ? 0 : Math.min(1, (1 - d) / 0.28);
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = 255 * fade * edge * (0.72 + 0.28 * (1 - d));
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

const velvet = (g: CanvasRenderingContext2D, w: number, h: number, pleat: number, hang: (t: number) => number): void => {
  for (let x = 0; x < w; x += 1) {
    const u = x / pleat + Math.sin(x / (pleat * 2.7)) * 0.5;
    const s = 0.5 + 0.5 * Math.sin(u * Math.PI * 2);
    const c = [58 + s * 158, 6 + s * 26, 26 + s * 40].map(Math.round);
    g.fillStyle = `rgb(${c.join(',')})`;
    g.fillRect(x, 0, 1.6, hang(x / w) * h);
  }
};

/** Left wing curtain, tied back with a gold rope. Mirror it for the right. */
export function paintCurtain(w: number, h: number, k: number): HTMLCanvasElement {
  const [c, g] = canvasOf(w * k, h * k);
  g.scale(k, k);
  const tie = h * 0.56;
  const shape = new Path2D();
  shape.moveTo(0, 0);
  shape.lineTo(w, 0);
  shape.bezierCurveTo(w * 0.96, h * 0.28, w * 0.55, h * 0.46, w * 0.32, tie);
  shape.bezierCurveTo(w * 0.42, h * 0.68, w * 0.56, h * 0.86, w * 0.6, h);
  shape.lineTo(0, h);
  shape.closePath();
  g.save();
  g.clip(shape);
  velvet(g, w, h, Math.max(16, w / 7), () => 1);
  const shade = g.createLinearGradient(0, 0, w, 0);
  shade.addColorStop(0, 'rgba(14,2,16,.72)');
  shade.addColorStop(0.6, 'rgba(14,2,16,.1)');
  shade.addColorStop(1, 'rgba(14,2,16,.35)');
  g.fillStyle = shade;
  g.fillRect(0, 0, w, h);
  const low = g.createLinearGradient(0, h * 0.4, 0, h);
  low.addColorStop(0, 'rgba(14,2,16,0)');
  low.addColorStop(1, 'rgba(14,2,16,.75)');
  g.fillStyle = low;
  g.fillRect(0, 0, w, h);
  g.restore();
  g.strokeStyle = '#2a1030'; g.lineWidth = 4; g.stroke(shape);
  for (const [lw, col] of [[13, '#2a1030'], [8, '#e9a93c'], [2.4, '#ffe9a6']] as const) {
    g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-4, tie - 16); g.quadraticCurveTo(w * 0.2, tie + 14, w * 0.34, tie - 2); g.stroke();
  }
  return c;
}

/** The scalloped valance across the top. */
export function paintValance(w: number, h: number, k: number): HTMLCanvasElement {
  const [c, g] = canvasOf(w * k, h * k);
  g.scale(k, k);
  const n = Math.max(3, Math.round(w / 190));
  const sw = w / n;
  const drop = h - 10;
  const shape = new Path2D();
  shape.moveTo(0, 0);
  shape.lineTo(0, drop * 0.55);
  for (let i = 0; i < n; i++) shape.quadraticCurveTo((i + 0.5) * sw, drop * 1.42, (i + 1) * sw, drop * 0.55);
  shape.lineTo(w, 0);
  shape.closePath();
  g.save();
  g.clip(shape);
  velvet(g, w, h, 21, () => 1);
  const dark = g.createLinearGradient(0, 0, 0, h);
  dark.addColorStop(0, 'rgba(14,2,16,.78)');
  dark.addColorStop(1, 'rgba(14,2,16,.12)');
  g.fillStyle = dark;
  g.fillRect(0, 0, w, h);
  g.restore();
  for (const [lw, col] of [[9, '#2a1030'], [5, '#e9a93c'], [1.6, '#ffe9a6']] as const) {
    g.strokeStyle = col; g.lineWidth = lw;
    g.beginPath(); g.moveTo(0, drop * 0.55);
    for (let i = 0; i < n; i++) g.quadraticCurveTo((i + 0.5) * sw, drop * 1.42, (i + 1) * sw, drop * 0.55);
    g.stroke();
  }
  return c;
}

/** The dark of the house: deep plum with a faint glow behind the stage. */
export function paintHouse(w: number, h: number): HTMLCanvasElement {
  const [c, g] = canvasOf(w, h);
  g.fillStyle = '#150719';
  g.fillRect(0, 0, w, h);
  const glow = g.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h * 0.45, Math.max(w, h) * 0.62);
  glow.addColorStop(0, '#5c1a48');
  glow.addColorStop(0.45, '#34103a');
  glow.addColorStop(1, 'rgba(21,7,25,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, w, h);
  return c;
}
