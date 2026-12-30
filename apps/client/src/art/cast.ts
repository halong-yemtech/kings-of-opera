import { both, E, F, G, INK, L, P, R, lin, part, star, type Part } from './draw.ts';

/**
 * The performers, drawn as cut-out puppets. Each part is drawn around its own
 * joint so the same artwork can be posed in the game and shown in menus.
 *
 * Joints, measured from the feet at (0, 0): hips at y -24, shoulders at
 * (+-20, -54), neck at y -58. The face group sits at (0, -34) from the neck.
 */
export type EyeSet = 'open' | 'blink' | 'happy' | 'hurt';
export type MouthSet = 'smile' | 'sing' | 'wide' | 'ouch';

export interface PuppetArt {
  defs: string;
  /** Behind the body: capes. */
  cape?: Part;
  legL: Part;
  legR: Part;
  torso: Part;
  /** Front-only details that slide as the performer turns. */
  chest: Part;
  arm: Part;
  /** Hair or collar behind the head. */
  hairBack?: Part;
  skull: Part;
  /** Covers the face when the performer looks away. Defaults to hairBack. */
  rear?: Part;
  eyes: Record<EyeSet, Part>;
  mouth: Record<MouthSet, Part>;
  /** Behind the mouth: beards. */
  faceBack?: Part;
  /** Over the eyes and mouth: noses, moustaches, glasses. */
  faceFront?: Part;
  hairFront?: Part;
  /** Moves the face group for unusual heads. */
  faceY?: number;
}

// --- Shared pieces ----------------------------------------------------------

interface EyeStyle { dx?: number; y?: number; rx?: number; ry?: number; iris?: string; lash?: boolean; lid?: string; brow?: string; browW?: number; skin: string }

function eyes(o: EyeStyle): Record<EyeSet, Part> {
  const { dx = 11.5, y = 0, rx = 8, ry = 10, iris = INK, lash = false, lid, brow = INK, browW = 3.4, skin } = o;
  const box: Part['box'] = [-28, y - 25, 28, y + 16];
  const pair = (one: string): string => G(`translate(${dx},${y})`, one) + G(`translate(${-dx},${y}) scale(-1,1)`, one);
  const lashes = lash ? L(`M${rx - 2},${-ry + 3}l5,-4M${rx + 0.5},${-ry + 7}l5.5,-2`, INK, 2.4) : '';
  const arch = (tilt: number, lift: number): string => L(`M-6,${-ry - lift + tilt}Q0,${-ry - lift - 4} 7,${-ry - lift - tilt}`, brow, browW);
  return {
    open: part(box, pair(
      E(0, 0, rx, ry, '#fff', 2.6) + E(-1.5, 1, rx * 0.56, ry * 0.62, iris, 0) + (iris === INK ? '' : E(-1.5, 1, rx * 0.3, ry * 0.36, INK, 0)) +
      (lid ? P(`M${-rx},-1C${-rx},${-ry * 1.25} ${rx},${-ry * 1.25} ${rx},-1C${rx * 0.4},${-ry * 0.62} ${-rx * 0.4},${-ry * 0.62} ${-rx},-1Z`, lid, 2.2) : '') +
      lashes + arch(0, 4))
      // Catch-lights stay on the same side of both eyes.
      + E(dx - 4, y - 3, 2.3, 2.8, '#fff', 0) + E(-dx - 1, y - 3, 2.3, 2.8, '#fff', 0)),
    blink: part(box, pair(E(0, 1, rx, ry * 0.7, skin, 0) + L(`M${-rx},1Q0,${ry * 0.55} ${rx},1`, INK, 3) + (lash ? L(`M${rx - 1},3l4,2M${rx - 4},5l3,3`, INK, 2.2) : '') + arch(0, 2))),
    happy: part(box, pair(L(`M${-rx},4Q0,${-ry * 1.1} ${rx},4`, INK, 3.6) + arch(0, 7))),
    hurt: part(box, pair(L(`M${rx - 1},-6L${-rx + 3},1L${rx - 1},8`, INK, 3.8) + arch(-3.5, 2))),
  };
}

function mouths(o: { y?: number; lip?: string; fangs?: boolean; w?: number } = {}): Record<MouthSet, Part> {
  const { y = 17, lip, fangs = false, w = 1 } = o;
  const box: Part['box'] = [-22 * w, y - 14, 22 * w, y + 22];
  const lipLine = (d: string): string => (lip ? L(d, lip, 7) : '');
  const fang = (x: number, t: number): string => (fangs ? F(`M${x - 2.4},${t}h4.8l-2.4,6.4Z`, '#fff') : '');
  const open = (rx: number, ry: number): string => {
    const d = `M${-rx},${y - ry * 0.55}C${-rx * 0.6},${y - ry * 1.15} ${rx * 0.6},${y - ry * 1.15} ${rx},${y - ry * 0.55}C${rx * 1.12},${y + ry * 0.5} ${rx * 0.55},${y + ry} 0,${y + ry}C${-rx * 0.55},${y + ry} ${-rx * 1.12},${y + ry * 0.5} ${-rx},${y - ry * 0.55}Z`;
    return lipLine(d) + P(d, '#6d0f2e', 2.8) + E(0, y + ry * 0.58, rx * 0.6, ry * 0.33, '#ff6f7d', 0) +
      (fangs ? fang(-rx * 0.45, y - ry * 0.84) + fang(rx * 0.45, y - ry * 0.84) : F(`M${-rx * 0.72},${y - ry * 0.74}Q0,${y - ry * 1.02} ${rx * 0.72},${y - ry * 0.74}L${rx * 0.6},${y - ry * 0.42}Q0,${y - ry * 0.62} ${-rx * 0.6},${y - ry * 0.42}Z`, '#fff'));
  };
  const smile = `M${-9 * w},${y - 3}Q0,${y + 1} ${9 * w},${y - 3}Q${7 * w},${y + 8} 0,${y + 8}Q${-7 * w},${y + 8} ${-9 * w},${y - 3}Z`;
  return {
    smile: part(box, lipLine(smile), P(smile, '#6d0f2e', 2.6), F(`M${-4 * w},${y + 6.4}Q0,${y + 2.6} ${4 * w},${y + 6.4}Q0,${y + 8} ${-4 * w},${y + 6.4}Z`, '#ff6f7d'), fang(-4, y - 1.6), fang(4, y - 1.6)),
    sing: part(box, open(8 * w, 9.5)),
    wide: part(box, open(12.5 * w, 14.5)),
    ouch: part(box, P(`M${-10 * w},${y - 3}Q0,${y - 8} ${10 * w},${y - 3}L${9 * w},${y + 6}Q0,${y + 2} ${-9 * w},${y + 6}Z`, '#fff', 2.6), L(`M${-9 * w},${y + 1.5}Q0,${y - 3} ${9 * w},${y + 1.5}M${-4 * w},${y - 5}v9M${4 * w},${y - 5}v9`, INK, 1.8)),
  };
}

const SKULL = 'M-29,-33C-30,-56 -17,-66 0,-66C17,-66 30,-56 29,-33C28,-12 16,-1 0,-1C-16,-1 -28,-12 -29,-33Z';
const HEAD_BOX: Part['box'] = [-46, -76, 46, 10];
const skull = (fill: string, blush = '#ff5a6e', ears = true): Part => part(HEAD_BOX,
  ears ? both(E(29, -30, 7, 8.5, fill) + L('M29,-33q3.5,2 1,6', INK, 1.8, 0.6)) : '',
  P(SKULL, fill),
  F('M-26,-24C-22,-8 -12,-4 0,-4C12,-4 22,-8 26,-24C20,-14 10,-11 0,-11C-10,-11 -20,-14 -26,-24Z', '#7a2348', 0.16),
  both(E(18, -20, 6.5, 4.2, blush, 0, 0.32)),
  F('M-21,-46C-19,-56 -11,-61 -3,-61C-9,-57 -15,-52 -17,-43Z', '#fff', 0.35));

const leg = (cloth: string, shoe: string, o: { sole?: string; flare?: number } = {}): Part => {
  const { sole = INK, flare = 0 } = o;
  return part([-15, -6, 17, 32],
    P(`M-6.5,-3H6.5L${7 + flare},18H${-7 - flare}Z`, cloth),
    P('M-8.5,17H6C12,17 15,21 14.5,25.5H-9.5Z', shoe), L('M-9.5,26H14.5', sole, 3.4),
    F('M-5,19.5H4C7,19.5 9,20.5 10,22H-5Z', '#fff', 0.28));
};
const arm = (sleeve: string, hand: string, o: { cuff?: string; puff?: string } = {}): Part => part([-15, -12, 15, 40],
  P('M-7,0C-8,-9 8,-9 7,0L6.5,22H-6.5Z', sleeve),
  o.puff ? E(0, 0, 11, 9.5, o.puff) : '',
  P('M-7.5,27C-8.5,20 8,20 7.8,27C8,36 -7,36 -7.5,27Z', hand), L('M-1,33v-4M3,32.4v-3.6', INK, 1.8, 0.7),
  o.cuff ? R(-8, 17.5, 16, 6.5, 3, o.cuff, 2.6) : '',
  F('M-4,2v14', 'none'));

const TORSO_BOX: Part['box'] = [-38, -42, 38, 26];
/** Pear-shaped body. `w` widens the belly. */
const torso = (fill: string, w = 0, extra = ''): Part => part(TORSO_BOX,
  P(`M-14,-38C-22,-36 ${-24 - w},-18 ${-22 - w},-6C${-21 - w},5 -12,6 0,6C12,6 ${21 + w},5 ${22 + w},-6C${24 + w},-18 22,-36 14,-38Z`, fill),
  F(`M${-20 - w},-8C-16,2 -8,3 0,3C10,3 ${17 + w},2 ${20 + w},-9C15,-3 8,-2 0,-2C-8,-2 -15,-3 ${-20 - w},-8Z`, '#1b0626', 0.22),
  F('M-15,-31C-19,-25 -20,-19 -19.5,-13C-16,-19 -14,-26 -10,-32Z', '#fff', 0.28), extra);

// --- The cast ---------------------------------------------------------------

const rosalba: PuppetArt = {
  defs: lin('ro-h', '#ff7fb6', '#c21766', '#8c0f52') + lin('ro-d', '#ff6dad', '#d61f78') + lin('ro-s', '#ffdcc0', '#f3b592'),
  legL: leg('#f3b592', '#8c0f52'), legR: leg('#f3b592', '#8c0f52'),
  torso: part([-40, -42, 40, 26],
    P('M-13,-38C-19,-34 -17,-22 -14,-15C-24,-8 -33,6 -34,15Q-26,22 -17,16Q-9,23 0,17Q9,23 17,16Q26,22 34,15C33,6 24,-8 14,-15C17,-22 19,-34 13,-38Z', 'url(#ro-d)'),
    F('M-28,10C-22,-2 -16,-8 -11,-13C-14,-4 -17,6 -18,13Z', '#fff', 0.3), L('M-8,14C-7,2 -5,-6 -4,-12M9,14C8,2 6,-6 4,-12', '#8c0f52', 2, 0.55), L('M-14,-15Q0,-10 14,-15', '#ffd86b', 4)),
  chest: part([-20, -44, 20, -10], P('M-11,-38Q0,-24 11,-38Z', '#ffdcc0', 0), ...[-11, -6.5, 0, 6.5, 11].map((x, i) => E(x, [-36, -31.5, -29.5, -31.5, -36][i]!, 3.2, 3.2, '#fff8ec', 1.8)), P(star(0, -18, 6, 2.8), '#ffd86b', 2)),
  arm: arm('#ffdcc0', '#fff0f7', { cuff: '#fff0f7' }),
  hairBack: part([-46, -100, 46, 6], P('M-33,-26C-40,-48 -33,-66 -24,-74C-26,-92 -10,-98 0,-98C12,-98 27,-92 24,-74C34,-66 40,-48 33,-26C28,-8 -28,-8 -33,-26Z', 'url(#ro-h)'), L('M-24,-72Q0,-62 24,-72M-29,-52Q0,-40 29,-52M-30,-34Q0,-22 30,-34', '#7b0c47', 2.4, 0.6)),
  skull: skull('url(#ro-s)'),
  eyes: eyes({ iris: '#2f8f6b', lash: true, lid: '#d977c9', brow: '#8c0f52', browW: 2.6, skin: '#ffd3b4' }),
  mouth: mouths({ lip: '#e3165f' }),
  faceFront: part([-24, -8, 24, 20], L('M-2,7Q0,10 3,7', '#c0704f', 2.4), E(15, 15, 1.7, 1.7, INK, 0)),
  hairFront: part([-46, -104, 46, -20],
    P('M-31,-34C-34,-50 -26,-64 -18,-68C-30,-84 -16,-100 1,-100C18,-100 30,-84 18,-68C27,-63 34,-50 31,-34C26,-46 15,-53 3,-54C-10,-54 -25,-47 -31,-34Z', 'url(#ro-h)'),
    L('M-17,-69Q1,-60 18,-69M-19,-83Q1,-73 20,-84', '#7b0c47', 2.4, 0.6), F('M-13,-92C-8,-96 0,-97 5,-95C-2,-92 -8,-88 -12,-82Z', '#fff', 0.45),
    G('translate(22,-62)', ...[0, 72, 144, 216, 288].map((a) => G(`rotate(${a})`, E(0, -6.5, 4.6, 5.6, '#fff', 2))), E(0, 0, 4, 4, '#ffd86b', 2))),
};

const bombo: PuppetArt = {
  defs: lin('bo-c', '#ff5b47', '#b3150f') + lin('bo-s', '#ffcfa6', '#e89c70'),
  legL: leg('#3b2a4a', '#17101f'), legR: leg('#3b2a4a', '#17101f'),
  cape: part([-34, -10, 34, 52], P('M-21,0C-25,16 -23,34 -17,48L-3,30L3,30L17,48C23,34 25,16 21,0Z', '#9c120d')),
  torso: torso('url(#bo-c)', 7),
  chest: part([-28, -44, 28, 8], P('M-9,-38C-13,-22 -12,-6 0,3C12,-6 13,-22 9,-38Z', '#fff7ea', 2.4), both(P('M0,-32L12,-38V-25Z', '#1c1424', 2.4)), E(0, -31.5, 3.4, 3.4, '#1c1424', 0), E(0, -17, 2, 2, INK, 0), E(0, -8, 2, 2, INK, 0),
    both(E(18, -20, 2.8, 2.8, '#ffd04a', 1.8) + E(19, -9, 2.8, 2.8, '#ffd04a', 1.8)), P('M-24,-30l7,0l-1,7l-5,0Z', '#ffd04a', 1.8), E(-20.5, -20, 4, 4, '#ffe48a', 1.8)),
  arm: arm('url(#bo-c)', '#fff', { cuff: '#ffd04a' }),
  skull: skull('url(#bo-s)', '#ff3b2e'),
  rear: part(HEAD_BOX, P('M-32,-36C-40,-26 -36,-8 -24,-6C-10,-1 10,-1 24,-6C36,-8 40,-26 32,-36C20,-24 -20,-24 -32,-36Z', '#33222f')),
  eyes: eyes({ rx: 7, ry: 8.5, y: -1, brow: '#33222f', browW: 6.5, skin: '#f7b88d' }),
  mouth: mouths({ y: 21 }),
  faceFront: part([-40, -8, 40, 26], E(0, 6, 8.5, 7.2, '#ff9b77', 2.6), E(-2.5, 3.6, 2.6, 1.8, '#fff', 0, 0.6),
    both(P('M0,11C8,8 17,10 22,15C27,19 33,16 31,10C30,6 25,7 26,10C30,-1 40,8 35,16C30,25 12,24 0,16Z', '#33222f', 2.4) + L('M7,14C13,13 18,16 23,19', '#7d5b72', 1.8, 0.8))),
  hairFront: part([-46, -76, 46, -8], both(P('M27,-40C36,-44 43,-36 40,-28C44,-22 38,-12 30,-14C26,-22 25,-32 27,-40Z', '#33222f')), F('M-14,-60C-6,-64 6,-64 12,-60C6,-58 -6,-58 -14,-60Z', '#fff', 0.65)),
};

const helga: PuppetArt = {
  defs: lin('he-h', '#ffe27a', '#e79a12') + lin('he-m', '#f6f3ff', '#a7a3c4', '#767296') + lin('he-d', '#ffcf3f', '#d98a0c') + lin('he-n', '#fffbe8', '#d9bf8b') + lin('he-s', '#ffe3cb', '#f6b998'),
  legL: leg('#a8602c', '#6e3a17'), legR: leg('#a8602c', '#6e3a17'),
  torso: torso('url(#he-d)', 3, P('M-25,2Q-17,16 -10,7Q0,18 10,7Q17,16 25,2Q0,10 -25,2Z', '#c9552a', 2.6)),
  chest: part([-26, -44, 26, 8], P('M-17,-36C-20,-22 -14,-8 0,-6C14,-8 20,-22 17,-36C8,-31 -8,-31 -17,-36Z', 'url(#he-m)', 2.8), both(L('M8,-27a5.5,5.5 0 1,1 -.1,0', INK, 2, 0.6)), L('M0,-32V-8', INK, 2, 0.5), P('M-21,-5H21V2H-21Z', '#8a4a1f', 2.6), P(star(0, -1.5, 6, 3), '#ffe48a', 2)),
  arm: arm('#ffe3cb', '#ffe3cb', { cuff: '#c78a2f' }),
  hairBack: part(HEAD_BOX, P('M-33,-40C-38,-20 -30,-4 -20,-2C-8,2 8,2 20,-2C30,-4 38,-20 33,-40Z', 'url(#he-h)')),
  skull: skull('url(#he-s)', '#ff6a4d'),
  eyes: eyes({ iris: '#2c7fd6', lash: true, brow: '#c47a0a', browW: 3.6, skin: '#ffdcc2' }),
  mouth: mouths({ lip: '#e0443e' }),
  faceFront: part([-24, -4, 24, 14], E(0, 7, 4.6, 3.8, '#ffb799', 2.2), both(E(16, 9, 1.2, 1.2, '#c0704f', 0) + E(20, 7, 1.2, 1.2, '#c0704f', 0) + E(19, 11.5, 1.2, 1.2, '#c0704f', 0))),
  hairFront: part([-62, -100, 62, 26],
    both(P('M29,-62C46,-60 56,-74 52,-95C46,-83 38,-79 26,-78Z', 'url(#he-n)') + L('M38,-65l-3,-12M46,-70l-4,-9', '#a8854c', 2, 0.8)),
    P('M-32,-42C-34,-66 -18,-80 0,-80C18,-80 34,-66 32,-42C18,-50 -18,-50 -32,-42Z', 'url(#he-m)'), P('M-34,-39C-20,-49 20,-49 34,-39L33,-48C18,-57 -18,-57 -33,-48Z', '#ffc93d', 2.8), P('M-5,-79h10l-2,29h-6Z', '#ffc93d', 2.6), F('M-22,-60C-19,-69 -13,-73 -8,-74C-13,-68 -16,-62 -17,-56Z', '#fff', 0.7),
    both([[-20, 0], [-8, 1.5], [4, 3]].map(([y, x]) => P(`M${28 + x!},${y! - 8}C${40 + x!},${y! - 10} ${41 + x!},${y! + 5} ${31 + x!},${y! + 6}C${22 + x!},${y! + 5} ${20 + x!},${y! - 6} ${28 + x!},${y! - 8}Z`, 'url(#he-h)', 2.6)).join('') + P('M29,10h9l2,11q-6,4 -12,0Z', 'url(#he-h)', 2.6) + R(28, 7, 11, 6, 2.5, '#e0443e', 2.4))),
};

const dex: PuppetArt = {
  defs: lin('de-c', '#b06bff', '#6420c4') + lin('de-s', '#a8704b', '#7c4a30') + lin('de-h', '#5b3246', '#2a1522') + lin('de-g', '#ffe169', '#ff7ac3'),
  legL: leg('url(#de-c)', '#fff', { flare: 6, sole: '#ffcf3f' }), legR: leg('url(#de-c)', '#fff', { flare: 6, sole: '#ffcf3f' }),
  torso: torso('url(#de-c)', -1),
  chest: part([-26, -44, 26, 8], P('M-9,-38L0,-10L9,-38Z', '#a8704b', 2.2), both(P('M8,-39L24,-30L14,-24L18,-19L0,-6Z', '#d9b3ff', 2.4)), L('M-7,-37Q0,-22 7,-37', '#ffcf3f', 2.4), E(0, -24, 4.6, 4.6, '#ffcf3f', 2), R(-20, -5, 40, 6.5, 2, '#fff', 2.4), R(-6, -7, 12, 10, 3, '#ffcf3f', 2.4)),
  arm: part([-18, -12, 18, 40], P('M-7,0C-8,-9 8,-9 7,0L12,24H-12Z', 'url(#de-c)'), P('M-7.5,27C-8.5,20 8,20 7.8,27C8,36 -7,36 -7.5,27Z', '#a8704b'), L('M-1,33v-4M3,32.4v-3.6', INK, 1.8, 0.7), L('M-11,21H11', '#ffcf3f', 3)),
  hairBack: part([-60, -102, 60, 6], P('M-44,-22C-58,-30 -58,-48 -50,-56C-54,-74 -38,-88 -26,-88C-16,-101 14,-101 25,-89C40,-88 54,-74 50,-56C58,-46 57,-30 44,-22C30,-12 -30,-12 -44,-22Z', 'url(#de-h)'), L('M-40,-62q5,-10 14,-13M-46,-42q-2,-6 1,-11M20,-84q9,2 13,9M42,-46q4,5 1,11', '#8d5b74', 2.4, 0.7)),
  skull: skull('url(#de-s)', '#ff6f91'),
  eyes: eyes({ y: -1, brow: '#2a1522', skin: '#a06a48' }),
  mouth: mouths({}),
  faceFront: part([-34, -20, 34, 16],
    both(P('M29,-8L27,14L22,8L24,-8Z', '#2a1522', 0)), E(0, 8, 4.8, 3.8, '#8f5a3c', 2.2),
    both(P(star(14, -1, 15.5, 8.6, 5), 'url(#de-g)', 3) + F('M8,-5l6,-7l2,5l-5,6Z', '#fff', 0.65)), L('M-4,-3Q0,-6 4,-3', INK, 3)),
  hairFront: part([-52, -96, 52, -36], P('M-32,-38C-38,-60 -20,-74 0,-74C20,-74 38,-60 32,-38C24,-50 14,-53 0,-53C-14,-53 -24,-50 -32,-38Z', 'url(#de-h)', 0), L('M-31,-39C-23,-51 -13,-53 0,-53C13,-53 23,-51 31,-39', INK, 3), G('translate(27,-78) rotate(28)', P('M-6,-12h12v6h-12Z', '#ff7ac3', 2.2), L('M-4,-5v10M0,-5v10M4,-5v10', '#ff7ac3', 2.2))),
};

const riff: PuppetArt = {
  defs: lin('ri-h', '#e5ff6b', '#7fc400', '#4a8a00') + lin('ri-v', '#4b4358', '#1d1828') + lin('ri-s', '#fbdcc8', '#e3ab90'),
  legL: leg('#3d5fa3', '#1d1828', { sole: '#8a8598' }), legR: leg('#3d5fa3', '#1d1828', { sole: '#8a8598' }),
  torso: torso('url(#ri-v)', -1),
  chest: part([-26, -44, 26, 8], P('M-10,-38L-8,2H8L10,-38Z', '#a4e02a', 2.4), P('M-6,-22l5,3l2,-5l3,6l5,-1l-4,5l2,5l-6,-2l-4,4l-1,-6l-5,-2Z', INK, 0), both(E(16, -30, 2, 2, '#e8e6f2', 1.2) + E(17, -22, 2, 2, '#e8e6f2', 1.2) + E(17.5, -14, 2, 2, '#e8e6f2', 1.2)), L('M-18,1L18,1', '#cfcbe0', 4), L('M10,2q8,8 11,-2', '#e8e6f2', 2.4)),
  arm: arm('#fbdcc8', '#fbdcc8', { cuff: '#1d1828' }),
  skull: part([-46, -76, 46, 12], skull('url(#ri-s)').svg, P('M-17,-5C-8,2 8,2 17,-5L15,5C6,10 -6,10 -15,5Z', '#1d1828', 2.4), ...[-9, 0, 9].map((x) => P(`M${x - 3},4L${x},10L${x + 3},4Z`, '#e8e6f2', 1.6)), L('M31,-22a4,4 0 1,0 4,3', '#ffd04a', 2.6)),
  rear: part([-20, -76, 20, 0], P('M-10,-66H10L7,-10Q0,-4 -7,-10Z', 'url(#ri-h)')),
  eyes: eyes({ iris: '#3f8f12', lid: '#4b3a63', brow: '#4a8a00', browW: 4.4, skin: '#f4ccb5' }),
  mouth: mouths({}),
  faceFront: part([-24, -8, 24, 16], L('M-3,5Q0,10 4,6', INK, 2.4)),
  hairFront: part([-26, -118, 30, -44], P('M-13,-54C-18,-66 -20,-82 -19,-98L-9,-86L-5,-112L4,-90L14,-114L15,-88L27,-100C26,-82 20,-64 13,-54C6,-60 -6,-60 -13,-54Z', 'url(#ri-h)'), L('M-7,-62L-8,-80M1,-64L2,-88M8,-62L13,-80', '#3a6e00', 2.4, 0.7), F('M-14,-84L-10,-78L-9,-64C-13,-70 -14,-78 -14,-84Z', '#fff', 0.5)),
};

const shanty: PuppetArt = {
  defs: lin('sh-c', '#3f86ff', '#173f9e') + lin('sh-b', '#ffb066', '#d4611f') + lin('sh-s', '#ffc79e', '#de8f63'),
  legL: leg('#f3efe4', '#5b3220'), legR: part([-12, -6, 12, 32], P('M-7,-3H7L6,8H-6Z', '#f3efe4'), P('M-5,8H5L3.5,27H-3.5Z', '#b87a45'), L('M-3,14H3M-3,20H3', '#7a4a22', 1.8)),
  torso: torso('url(#sh-c)', 4),
  chest: part([-28, -44, 28, 8], P('M-10,-38C-13,-22 -12,-6 -9,4H9C12,-6 13,-22 10,-38Z', '#fff', 2.4), L('M-11,-26H11M-11.5,-17H11.5M-11,-8H11', '#2b6be4', 4), both(E(17, -22, 2.8, 2.8, '#ffd04a', 1.8) + E(18, -11, 2.8, 2.8, '#ffd04a', 1.8)), P('M-13,-39Q0,-29 13,-39L4,-28L7,-18L0,-24L-7,-18L-4,-28Z', '#e8372f', 2.4)),
  arm: arm('url(#sh-c)', '#ffc79e', { cuff: '#ffd04a' }),
  hairBack: part(HEAD_BOX, P('M-32,-44C-37,-26 -34,-10 -24,-6C-10,0 10,0 24,-6C34,-10 37,-26 32,-44Z', 'url(#sh-b)')),
  skull: skull('url(#sh-s)', '#ff4d3d'),
  eyes: eyes({ rx: 7, ry: 8.5, y: -2, iris: '#1c6fb8', brow: '#d4611f', browW: 6, skin: '#f5b68c' }),
  faceBack: part([-42, -10, 42, 48], P('M-31,-4C-38,8 -34,22 -26,25C-26,34 -14,38 -9,35C-4,44 5,43 9,35C15,38 26,33 26,25C34,21 38,8 31,-4C26,6 14,8 0,8C-14,8 -26,6 -31,-4Z', 'url(#sh-b)'), L('M-20,16q-2,8 1,13M-8,22q-1,7 1,11M8,22q1,7 -1,11M20,16q2,8 -1,13', '#a5460f', 2.4, 0.7)),
  mouth: mouths({ y: 18 }),
  faceFront: part([-28, -6, 28, 20], both(P('M0,9C7,6 17,8 22,15C15,18 5,18 0,14Z', '#ffbe80', 2.4)), E(0, 6, 7, 6, '#ff8a63', 2.6), E(-2, 4, 2.2, 1.6, '#fff', 0, 0.6)),
  hairFront: part([-48, -98, 48, -34], P('M-35,-48C-48,-62 -40,-84 -20,-84C-10,-94 16,-93 24,-83C42,-82 47,-62 35,-48C20,-56 -20,-56 -35,-48Z', '#fdfaf2'), P('M-35,-44C-20,-54 20,-54 35,-44L35,-55C20,-64 -20,-64 -35,-55Z', '#173f9e'), P('M-26,-45C-12,-36 12,-36 26,-45C12,-51 -12,-51 -26,-45Z', '#1c1424'), G('translate(0,-66)', L('M0,-7V7M-7,2Q0,11 7,2M-4,-3H4', '#8a5b00', 5.6), L('M0,-7V7M-7,2Q0,11 7,2M-4,-3H4', '#ffd04a', 3)), F('M-30,-66C-28,-75 -21,-79 -15,-79C-21,-74 -25,-69 -26,-63Z', '#c9d4ef', 0.9)),
};

const yara: PuppetArt = {
  defs: lin('ya-h', '#ffb35c', '#e05a10') + lin('ya-d', '#ff9548', '#d9500c') + lin('ya-f', '#4fae5c', '#22703a') + lin('ya-s', '#ffe0c8', '#f7b596'),
  legL: leg('#fff', '#6b3a1c'), legR: leg('#fff', '#6b3a1c'),
  torso: part([-40, -42, 40, 26], P('M-14,-38C-21,-34 -18,-22 -14,-14C-22,-8 -29,4 -30,13Q0,24 30,13C29,4 22,-8 14,-14C18,-22 21,-34 14,-38Z', 'url(#ya-d)'), F('M-25,8C-20,-3 -15,-8 -11,-12C-13,-4 -15,4 -16,11Z', '#fff', 0.3)),
  chest: part([-26, -44, 26, 20], P('M-13,-39Q0,-22 13,-39L12,-30Q0,-22 -12,-30Z', '#fff', 2.2), P('M-9,-29L-8,-13H8L9,-29Q0,-24 -9,-29Z', '#5a2d18', 2.2), L('M-5,-25L5,-19M5,-25L-5,-19M-5,-19L5,-14M5,-19L-5,-14', '#ffe48a', 1.8), P('M-12,-11Q0,-7 12,-11L16,13Q0,19 -16,13Z', '#fff5e4', 2.4), P('M0,3C-3,-2 -9,1 -6,6L0,12L6,6C9,1 3,-2 0,3Z', '#e8372f', 1.8)),
  arm: arm('#ffe0c8', '#ffe0c8', { puff: '#fff' }),
  hairBack: part([-52, -76, 52, 20], P('M-32,-46C-38,-24 -32,-6 -22,-4C-8,1 8,1 22,-4C32,-6 38,-24 32,-46Z', 'url(#ya-h)')),
  skull: skull('url(#ya-s)', '#ff2f4a'),
  eyes: eyes({ iris: '#8a5a1c', lash: true, brow: '#c2500c', browW: 3.2, skin: '#ffd6ba' }),
  mouth: mouths({ lip: '#f0545a' }),
  faceFront: part([-28, -2, 28, 20], E(0, 7, 4, 3.4, '#ffb59a', 2.2), both(E(18, 11, 6.5, 5, '#ff5a5a', 0, 0.45))),
  hairFront: part([-56, -104, 56, 12],
    both(L('M31,-28C48,-30 52,-10 38,-3C31,0 26,-6 29,-13', INK, 14) + L('M31,-28C48,-30 52,-10 38,-3C31,0 26,-6 29,-13', '#f58a35', 9) + L('M39,-28l-2,6M47,-19l-6,1M44,-8l-5,-4M35,-3l1,-6', '#b0440a', 2.2) + P('M28,-32l10,-6v12Z', '#e8372f', 2.2)),
    P('M-31,-34C-34,-54 -20,-64 0,-64C20,-64 34,-54 31,-34C20,-45 8,-50 0,-52C-8,-50 -20,-45 -31,-34Z', 'url(#ya-h)'),
    G('rotate(-7,0,-60)', P('M-24,-60C-22,-82 -10,-92 2,-88C8,-92 20,-84 24,-60Z', 'url(#ya-f)'), P('M-38,-56C-24,-68 24,-68 38,-56C24,-50 -24,-50 -38,-56Z', 'url(#ya-f)'), P('M-24,-61C-10,-67 10,-67 24,-61L23,-68C10,-74 -10,-74 -23,-68Z', '#7a2d10', 2.2), P('M17,-68C20,-86 30,-98 42,-100C42,-86 34,-72 23,-64Z', '#fff', 2.4), L('M21,-67C25,-80 32,-90 39,-96', '#e8372f', 2.4), F('M-18,-68C-16,-78 -10,-83 -5,-84C-10,-78 -12,-73 -13,-68Z', '#fff', 0.35))),
};

const count: PuppetArt = {
  defs: lin('co-h', '#4d4a68', '#17131f') + lin('co-k', '#3a3650', '#15111d') + lin('co-r', '#e0304c', '#7d0f28') + lin('co-v', '#cdd3ee', '#7f87ad') + lin('co-s', '#f1ecff', '#bdb4dc'),
  legL: leg('#2a2638', '#0f0c16'), legR: leg('#2a2638', '#0f0c16'),
  cape: part([-48, -10, 48, 56], P('M-16,-4C-30,6 -40,30 -42,48L-29,43L-19,50L-8,44L0,51L8,44L19,50L29,43L42,48C40,30 30,6 16,-4Z', 'url(#co-k)'), F('M-13,2C-24,12 -31,30 -33,42L-20,42L0,44L20,42L33,42C31,30 24,12 13,2Z', '#c22541', 0.95)),
  torso: torso('url(#co-k)', -2),
  chest: part([-24, -44, 24, 8], P('M-11,-38C-14,-22 -12,-6 0,4C12,-6 14,-22 11,-38Z', 'url(#co-v)', 2.4), P('M-6,-39L0,-20L6,-39Z', '#fff', 1.8), P('M-7,-36C-3,-31 3,-31 7,-36L5,-22L0,-26L-5,-22Z', '#fff', 1.8), E(0, -33, 3.8, 4.4, '#e0304c', 2), E(0, -13, 2, 2, INK, 0), E(0, -5, 2, 2, INK, 0)),
  arm: arm('url(#co-k)', '#f1ecff', { cuff: '#fff' }),
  hairBack: part([-58, -76, 58, 14], P('M0,8C-18,8 -30,0 -36,-12C-42,-26 -50,-38 -54,-48C-38,-46 -26,-38 -18,-26H18C26,-38 38,-46 54,-48C50,-38 42,-26 36,-12C30,0 18,8 0,8Z', 'url(#co-r)')),
  skull: part([-54, -76, 54, 10], both(P('M26,-40C36,-48 46,-50 50,-48C48,-36 40,-26 28,-22Z', 'url(#co-s)') + F('M31,-38C37,-43 42,-45 45,-44C43,-37 38,-31 32,-29Z', '#d88fb0', 0.7)), skull('url(#co-s)', '#b05a9c', false).svg),
  rear: part([-58, -76, 58, 14], P('M-29,-33C-30,-56 -17,-66 0,-66C17,-66 30,-56 29,-33C27,-14 14,-6 0,-6C-14,-6 -27,-14 -29,-33Z', 'url(#co-h)'), P('M0,8C-18,8 -30,2 -38,-14C-20,-4 20,-4 38,-14C30,2 18,8 0,8Z', 'url(#co-k)')),
  eyes: eyes({ iris: '#d3203f', lid: '#a493cf', brow: '#17131f', browW: 4.4, skin: '#e2daf6' }),
  mouth: mouths({ fangs: true }),
  faceFront: part([-24, -4, 24, 14], P('M-2,0C-3,5 -5,9 0,9C4,9 4,7 3,5', '#d6cdee', 2.2)),
  hairFront: part([-34, -76, 34, -20], P('M-31,-30C-34,-58 -18,-70 0,-70C18,-70 34,-58 31,-30C27,-42 20,-50 11,-52L0,-38L-11,-52C-20,-50 -27,-42 -31,-30Z', 'url(#co-h)'), F('M-20,-56C-16,-62 -10,-65 -4,-66C-9,-61 -13,-57 -15,-52Z', '#fff', 0.4), L('M6,-64C14,-61 20,-55 23,-48', '#8d89ad', 2.2, 0.6)),
};

const led = '#7dfcff';
const boltEyes = (svg: string): Part => part([-26, -16, 26, 12], svg);
const bolt: PuppetArt = {
  defs: lin('bt-m', '#a8f6fb', '#1fb9ca', '#0c7f95') + lin('bt-d', '#174a63', '#0a2236') + lin('bt-g', '#eef6fa', '#93a9b8'),
  legL: part([-14, -6, 16, 32], R(-3.5, -3, 7, 20, 2, 'url(#bt-g)', 2.6), L('M-3,5H3M-3,10H3', INK, 1.8, 0.6), P('M-10,17H8C13,17 14,22 14,27H-10Z', 'url(#bt-m)')),
  legR: part([-14, -6, 16, 32], R(-3.5, -3, 7, 20, 2, 'url(#bt-g)', 2.6), L('M-3,5H3M-3,10H3', INK, 1.8, 0.6), P('M-10,17H8C13,17 14,22 14,27H-10Z', 'url(#bt-m)')),
  torso: part(TORSO_BOX, P('M-18,-38H18Q24,-38 24,-31L21,0Q20,6 14,6H-14Q-20,6 -21,0L-24,-31Q-24,-38 -18,-38Z', 'url(#bt-m)'), F('M-18,-33L-14,-33L-13,1L-16,0Z', '#fff', 0.45), both(E(18, -32, 1.8, 1.8, INK, 0, 0.7) + E(16, 0, 1.8, 1.8, INK, 0, 0.7))),
  chest: part([-24, -46, 24, 6], E(0, -14, 12.5, 12.5, 'url(#bt-d)', 2.8), E(0, -14, 7, 7, '#2f7f97', 2), E(0, -14, 2.6, 2.6, led, 0), both(P('M0,-34L13,-41V-27Z', '#ff4fa0', 2.4)), E(0, -34, 3.6, 3.6, '#ff8cc4', 2)),
  arm: part([-15, -12, 15, 40], E(0, 0, 8, 8, 'url(#bt-m)'), L('M0,6V22', INK, 11), L('M0,6V22', '#c3d3dd', 6), L('M-3,10H3M-3,15H3M-3,20H3', INK, 1.8, 0.7), P('M-9,24H9V29C9,37 4,37 4,31H-4C-4,37 -9,37 -9,29Z', 'url(#bt-m)')),
  skull: part([-46, -104, 46, 8], R(-8, -6, 16, 10, 2, 'url(#bt-g)'), L('M0,-64V-84', INK, 6), L('M0,-64V-84', '#c3d3dd', 2.6), E(0, -89, 7.5, 7.5, '#ff4fa0'), E(-2.4, -91.5, 2.4, 2, '#fff', 0, 0.8), both(R(29, -42, 10, 22, 4, 'url(#bt-g)')), R(-33, -65, 66, 61, 17, 'url(#bt-m)'), F('M-26,-52C-25,-58 -20,-60 -12,-60H6C-6,-58 -18,-57 -23,-48Z', '#fff', 0.6)),
  rear: part([-34, -66, 34, 0], R(-20, -50, 40, 32, 6, 'url(#bt-g)', 2.6), L('M-12,-42H12M-12,-34H12M-12,-26H12', INK, 2.6, 0.6)),
  eyes: {
    open: boltEyes(both(R(6.5, -9, 9.5, 14, 4, led, 0)) + E(9, -5, 1.6, 2, '#fff', 0) + E(-13.5, -5, 1.6, 2, '#fff', 0)),
    blink: boltEyes(both(L('M6,0H17', led, 3.4))),
    happy: boltEyes(both(L('M5.5,2L11.5,-6L17.5,2', led, 3.8))),
    hurt: boltEyes(both(L('M6,-7L16,3M16,-7L6,3', '#ff6f9f', 3.8))),
  },
  mouth: {
    smile: part([-22, 4, 22, 26], L('M-9,13Q0,19 9,13', led, 3.4)),
    sing: part([-22, 4, 22, 26], L('M-12,15V13M-6,18V10M0,20V8M6,18V10M12,15V13', led, 3.6)),
    wide: part([-22, 4, 22, 26], L('M-14,18V11M-7,22V6M0,23V5M7,22V6M14,18V11', '#ff8cc4', 4.2)),
    ouch: part([-22, 4, 22, 26], L('M-12,15L-7,11L-2,17L3,11L8,17L12,13', '#ff6f9f', 3.2)),
  },
  faceBack: part([-30, -24, 30, 30], R(-26, -20, 52, 46, 12, 'url(#bt-d)', 2.8), F('M-20,-14H-4L-16,6H-22V-8Q-22,-14 -20,-14Z', '#fff', 0.12)),
};

const ribbit: PuppetArt = {
  defs: lin('rb-g', '#7be08a', '#2ba45a', '#187342') + lin('rb-b', '#f7ffc4', '#cfe88a') + lin('rb-d', '#9c2747', '#5c1029') + lin('rb-c', '#ffe880', '#f0a510'),
  legL: part([-16, -6, 20, 32], P('M-6.5,-3H6.5L6,18H-6Z', '#f6ecd6'), P('M-7,17H6C12,18 18,22 17,27L11,25L7,28L2,25L-3,28L-8,26Z', 'url(#rb-g)')),
  legR: part([-16, -6, 20, 32], P('M-6.5,-3H6.5L6,18H-6Z', '#f6ecd6'), P('M-7,17H6C12,18 18,22 17,27L11,25L7,28L2,25L-3,28L-8,26Z', 'url(#rb-g)')),
  torso: torso('url(#rb-d)', 5),
  chest: part([-26, -30, 26, 10], P('M-10,-34C-15,-20 -14,-4 0,3C14,-4 15,-20 10,-34Z', 'url(#rb-b)', 2.4), both(L('M15,-26q4,8 3,20', '#ffd04a', 2.8)), E(0, -9, 1.6, 1.6, INK, 0, 0.4)),
  arm: part([-16, -12, 16, 42], P('M-7,0C-9,-10 9,-10 8,0L6.5,22H-6.5Z', 'url(#rb-d)'), P('M-6,22H6L8,30L11,36L5,35L1,39L-3,35L-9,37L-7,30Z', 'url(#rb-g)'), R(-8, 17.5, 16, 7, 3.4, '#fff', 2.4)),
  skull: part([-46, -84, 46, 14],
    P('M-27,-2C-34,4 -26,12 -18,7C-12,13 -5,13 0,8C5,13 12,13 18,7C26,12 34,4 27,-2C16,4 -16,4 -27,-2Z', '#fff', 2.6), L('M-18,7Q-16,2 -17,0M0,8V2M18,7Q16,2 17,0', INK, 1.8, 0.6),
    both(E(19, -58, 14, 14.5, 'url(#rb-g)')), P('M-38,-26C-39,-48 -22,-58 0,-58C22,-58 39,-48 38,-26C36,-8 20,-1 0,-1C-20,-1 -36,-8 -38,-26Z', 'url(#rb-g)'), F('M-33,-20C-28,-8 -14,-4 0,-4C14,-4 28,-8 33,-20C24,-12 12,-10 0,-10C-12,-10 -24,-12 -33,-20Z', '#d8f2a0', 0.75), both(E(27, -30, 3.4, 2.6, '#187342', 0, 0.5) + E(31, -38, 2.4, 2, '#187342', 0, 0.5) + F('M12,-68C16,-72 23,-72 26,-68C22,-69 16,-69 12,-68Z', '#fff', 0.5))),
  rear: part([-40, -70, 40, 0], both(E(14, -34, 5, 4, '#187342', 0, 0.45)), E(0, -24, 6, 4.6, '#187342', 0, 0.45), E(0, -44, 4, 3, '#187342', 0, 0.45)),
  eyes: eyes({ dx: 19, y: -24, rx: 9, ry: 9.5, brow: '#187342', browW: 0.01, iris: '#c77a00', skin: '#4fc173' }),
  mouth: mouths({ y: 10, w: 1.55 }),
  faceFront: part([-40, -44, 40, 8], both(E(3.6, -4, 1.4, 1.8, '#0f4a2a', 0)), E(19, -24, 12.6, 12.6, 'none', 0), `<circle cx="19" cy="-24" r="13" fill="#dff6ff" fill-opacity=".22" stroke="#ffd04a" stroke-width="3.4"/>`, L('M31,-18Q38,-4 33,8', '#ffd04a', 2)),
  hairFront: part([-24, -88, 24, -50], G('translate(-1,-58) rotate(-6)', P('M-14,0L-17,-20L-7,-11L0,-24L7,-11L17,-20L14,0Q0,5 -14,0Z', 'url(#rb-c)'), E(0, -5, 2.8, 3.2, '#e0304c', 1.8), both(E(9, -5, 2, 2.2, '#4bb7ff', 1.6)))),
};

export const CAST: Record<string, PuppetArt> = { rosalba, bombo, helga, dex, riff, shanty, yara, count, bolt, ribbit };
export const artFor = (id: string): PuppetArt => CAST[id] ?? rosalba;
