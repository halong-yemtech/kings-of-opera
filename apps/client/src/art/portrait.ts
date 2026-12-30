import { artFor, type EyeSet, type MouthSet } from './cast.ts';
import { PROPS } from './props.ts';
import { G, type Part } from './draw.ts';

export interface PortraitOptions { eyes?: EyeSet; mouth?: MouthSet; pose?: 'idle' | 'sing' | 'win'; bust?: boolean }

const at = (p: Part | undefined, x: number, y: number, rot = 0, flip = 1): string =>
  p ? G(`translate(${x},${y}) rotate(${rot}) scale(${flip},1)`, p.svg) : '';
const joint = (cls: string, x: number, y: number, inner: string): string =>
  `<g class="${cls}" style="transform-origin:${x}px ${y}px">${inner}</g>`;

/**
 * A whole performer as SVG markup for menus. Groups carry class names so CSS
 * can sway them. The markup is built only from our own artwork.
 */
export function portrait(id: string, o: PortraitOptions = {}): string {
  const a = artFor(id);
  const pose = o.pose ?? 'idle';
  const eyes = a.eyes[o.eyes ?? (pose === 'idle' ? 'open' : 'happy')];
  const mouth = a.mouth[o.mouth ?? (pose === 'idle' ? 'smile' : 'wide')];
  const arms = { idle: [10, -10], sing: [125, 0], win: [150, -150] }[pose] as [number, number];
  const head = [
    at(a.hairBack, 0, -58), at(a.skull, 0, -58),
    G('translate(0,-92)', a.faceBack?.svg ?? '', eyes.svg, mouth.svg, a.faceFront?.svg ?? ''),
    at(a.hairFront, 0, -58),
  ].join('');
  const right = joint('pt-arm', 20, -54, at(a.arm, 20, -54, arms[1]));
  // The microphone arm crosses in front of the face, so it is drawn last.
  const micArm = G('translate(21,-54) rotate(-164) scale(1,.8)', a.arm.svg) + G('translate(23,-72) rotate(-34)', PROPS.mic!.svg);
  return `<defs>${a.defs}</defs>`
    + joint('pt-body', 0, 0,
      at(a.cape, 0, -58)
      + (o.bust ? '' : at(a.legL, -10, -24, 0, -1) + at(a.legR, 10, -24))
      + joint('pt-arm', -20, -54, at(a.arm, -20, -54, arms[0], -1))
      + at(a.torso, 0, -24) + at(a.chest, 0, -24)
      + (pose === 'sing' ? '' : right)
      + joint('pt-head', 0, -58, head)
      + (pose === 'sing' ? micArm : ''));
}
