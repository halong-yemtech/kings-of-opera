import { CARD_KINDS, type CardKind } from '@spotlight/shared';
import { both, E, F, G, INK, L, P, R, part, rad, star, lin, type Part } from './draw.ts';

/** Badges are built from strokes so they stay readable at 14 pixels. */
const TREBLE = 'M2,13C-9,13 -11,2 -2,-1C6,-3 10,6 3,9C-2,11 -6,5 -1,2M4,13C3,5 1,-7 0,-15C0,-23 7,-25 7,-18C7,-11 -10,-8 -10,4C-10,14 2,17 7,11M4,13C5,20 1,23 -3,21';
const BASS = 'M-9,-6C-9,-15 7,-15 7,-3C7,7 -1,13 -10,17';
export const teamBadge = (team: 0 | 1): string => {
  const [a, b] = team === 0 ? ['#ff4d6d', '#8f1734'] : ['#25b7ff', '#0b4f8a'];
  const body = team === 0
    ? P('M0,-21L18,-10.5V10.5L0,21L-18,10.5V-10.5Z', a!, 3.4)
    : P('M-18,-18H18V5C18,15 8,20 0,22C-8,20 -18,15 -18,5Z', a!, 3.4);
  const mark = team === 0
    ? G('translate(1,0) scale(.72)', L(TREBLE, b!, 7), L(TREBLE, '#fff', 3.8))
    : G('translate(-1,1) scale(.78)', L(BASS, b!, 8), E(-7, -5, 4.6, 4.6, b!, 0), E(13, -7, 3.6, 3.6, b!, 0), E(13, 2, 3.6, 3.6, b!, 0), L(BASS, '#fff', 4.4), E(-7, -5, 3.4, 3.4, '#fff', 0), E(12.5, -7, 2.5, 2.5, '#fff', 0), E(12.5, 2, 2.5, 2.5, '#fff', 0));
  return body + mark;
};

/** One look per power-up, shared by the stage, the HUD and the help page. */
export const CARD_COLOR: Record<CardKind, string> = { strength: '#ff5a3c', speed: '#ffc21f', shield: '#38c6f4' };
export const CARD_NAME: Record<CardKind, string> = { strength: 'Strength', speed: 'Speed', shield: 'Shield' };
const CARD_MARK: Record<CardKind, string> = {
  // A raised fist, a lightning bolt and a shield.
  strength: G('translate(0,1)', P('M-6,8V17H7V8Z', '#fff', 2.4), R(-11, -11, 22, 20, 6, '#fff', 2.6), L('M-5,-10V-2M1,-10V-2M7,-9V-2', INK, 2), P('M-12,0Q-13,-4 -8,-4H1Q4,-4 4,-1T1,2H-5', '#fff', 2.4)),
  speed: P('M4,-16L-10,3H-1L-4,17L11,-4H2Z', '#fff', 2.8),
  shield: P('M0,-15Q7,-10 13,-10V1Q12,12 0,17Q-12,12 -13,1V-10Q-7,-10 0,-15Z', '#fff', 2.8) + F('M0,-11V12Q-8,8 -9,0V-7Q-4,-8 0,-11Z', '#bfeaff'),
};
export const cardArt = (kind: CardKind): string =>
  R(-20, -27, 40, 54, 7, '#fff4de', 3.4) + R(-15.5, -22.5, 31, 45, 4.5, CARD_COLOR[kind], 2) + CARD_MARK[kind];
const card = (kind: CardKind): Part => part([-23, -30, 23, 30], cardArt(kind));

const crowd = (head: string, extra = ''): Part => part([-34, -66, 34, 40], F('M-30,40C-30,10 -18,2 0,2C18,2 30,10 30,40Z', '#fff'), F('M-7,-10H7V8H-7Z', '#fff'), head, extra);
const HEAD = E(0, -20, 15, 17, '#fff', 0);

export const PROPS: Record<string, Part> = {
  ...Object.fromEntries(CARD_KINDS.map((k) => [`card.${k}`, card(k)])),
  mic: part([-10, -30, 10, 26], P('M-4,-8H4L3,22H-3Z', '#3a3350', 2.4), E(0, -15, 8.5, 9.5, '#cfd2e6', 2.6), L('M-6,-18H6M-7,-13H7M-3,-23V-7M3,-23V-7', INK, 1.4, 0.55), R(-6, -8, 12, 4.5, 2, '#ffd04a', 2)),
  crown: part([-20, -22, 20, 8], P('M-15,4L-18,-14L-8,-6L0,-19L8,-6L18,-14L15,4Q0,8 -15,4Z', 'url(#pr-gold)', 3), E(0, -2, 3, 3, '#e0304c', 1.8), both(E(9, -2, 2.2, 2.2, '#25b7ff', 1.6))),
  marker: part([-18, -16, 18, 18], P('M-14,-11H14L0,14Z', '#fff', 4)),
  treble: part([-22, -25, 22, 25], teamBadge(0)),
  bass: part([-22, -22, 22, 26], teamBadge(1)),
  bot: part([-14, -14, 14, 14], R(-10, -7, 20, 16, 5, '#cfd2e6', 2.6), E(-4, 0, 2.2, 2.6, INK, 0), E(4, 0, 2.2, 2.6, INK, 0), L('M0,-7V-12', INK, 2.6)),
  // White shapes below are tinted in the game.
  note1: part([-14, -24, 18, 14], G('rotate(8)', P('M2,6V-20C10,-17 14,-12 11,-3C10,-8 8,-10 5,-11V7C5,14 -10,14 -9,6C-8,0 0,0 2,3Z', '#fff', 2.6))),
  note2: part([-20, -22, 20, 16], P('M-8,8V-14L14,-19V4C14,11 1,11 2,3.5C3,-1 8,-1 10,1V-9L-4,-6V9C-4,16 -17,16 -16,9C-15,4 -10,4 -8,6Z', '#fff', 2.6)),
  // Drawn pointing right, a little way out from the feet, then turned with the performer.
  aim: part([-2, -16, 70, 16], P('M42,-12L65,0L42,12L47,0Z', '#fff', 3.4)),
  aimMe: part([-2, -20, 122, 20], P('M42,-16L74,0L42,16L49,0Z', '#fff', 4), F('M80,-10L97,0L80,10L84,0Z', '#fff', 0.75), F('M102,-7L115,0L102,7L105,0Z', '#fff', 0.45)),
  star: part([-17, -17, 17, 17], P(star(0, 0, 14, 6.4), '#fff', 2.6)),
  spark: part([-16, -16, 16, 16], F('M0,-15Q1.5,-1.5 15,0Q1.5,1.5 0,15Q-1.5,1.5 -15,0Q-1.5,-1.5 0,-15Z', '#fff')),
  confetti: part([-7, -5, 7, 5], F('M-6,-4H6V4H-6Z', '#fff')),
  ribbon: part([-10, -6, 10, 6], L('M-8,3Q-4,-6 0,0T8,-3', '#fff', 4)),
  drop: part([-7, -11, 7, 9], P('M0,-9C4,-2 5,1 5,3A5,5 0 0 1 -5,3C-5,1 -4,-2 0,-9Z', '#9fe4ff', 2)),
  puff: part([-20, -20, 20, 20], `<circle r="18" fill="url(#pr-puff)"/>`),
  glow: part([-64, -64, 64, 64], `<circle r="64" fill="url(#pr-glow)"/>`),
  shadow: part([-34, -34, 34, 34], `<circle r="33" fill="url(#pr-shadow)"/>`),
  ring: part([-66, -66, 66, 66], `<circle r="58" fill="none" stroke="#fff" stroke-width="7"/><circle r="58" fill="none" stroke="#fff" stroke-width="14" opacity=".25"/>`),
  pow: part([-34, -34, 34, 34], P(star(0, 0, 31, 17, 9, 0.2), '#fff', 3.4)),
  streak: part([-50, -8, 50, 8], `<rect x="-50" y="-6" width="100" height="12" rx="6" fill="url(#pr-streak)"/>`),
  crowd0: crowd(HEAD),
  crowd1: crowd(HEAD, E(0, -42, 9, 9, '#fff', 0)),
  crowd2: crowd(HEAD, F('M-20,-30H20V-35H12V-58H-12V-35H-20Z', '#fff')),
  crowd3: crowd(E(0, -22, 22, 21, '#fff', 0)),
  crowd4: crowd(HEAD, both(F('M12,-30C24,-34 28,-20 22,-6C18,-10 14,-18 12,-24Z', '#fff'))),
  crowd5: crowd(HEAD, F('M-15,-26L-19,-44L-9,-36L-4,-52L3,-37L13,-48L15,-26Z', '#fff')),
  crowdArms: part([-44, -66, 44, 24], both(L('M20,14C32,-4 34,-22 28,-44', '#fff', 11) + E(28, -48, 7.5, 8.5, '#fff', 0))),
};
export const PROP_DEFS = lin('pr-gold', '#fff09a', '#f5a90f')
  + rad('pr-glow', [[0, '#fff', 1], [0.25, '#fff', 0.55], [0.6, '#fff', 0.14], [1, '#fff', 0]])
  + rad('pr-puff', [[0, '#fff', 0.95], [0.55, '#fff', 0.6], [1, '#fff', 0]])
  + rad('pr-shadow', [[0, '#12021c', 0.75], [0.6, '#12021c', 0.45], [1, '#12021c', 0]])
  + '<linearGradient id="pr-streak"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient>';
