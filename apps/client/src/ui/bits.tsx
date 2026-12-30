import type { CardKind } from '@spotlight/shared';
import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { audio } from '../audio/AudioEngine.ts';
import { portrait, type PortraitOptions } from '../art/portrait.ts';
import { cardArt, teamBadge } from '../art/props.ts';

export function Portrait({ id, className = '', ...o }: { id: string; className?: string } & PortraitOptions) {
  return (
    <svg className={`portrait ${className}`} viewBox={o.bust ? '-52 -152 104 108' : '-64 -172 128 192'} aria-hidden="true"
      // Built only from our own artwork, never from anything a player typed.
      dangerouslySetInnerHTML={{ __html: portrait(id, o) }} />
  );
}

export const TeamBadge = ({ team, className = '' }: { team: 0 | 1; className?: string }) => (
  <svg className={`badge ${className}`} viewBox="-22 -25 44 50" aria-hidden="true" dangerouslySetInnerHTML={{ __html: teamBadge(team) }} />
);

export const CardArt = ({ kind }: { kind: CardKind }) => (
  <svg className="card-art" viewBox="-23 -30 46 60" aria-hidden="true" dangerouslySetInnerHTML={{ __html: cardArt(kind) }} />
);

type Look = 'gold' | 'paper' | 'velvet' | 'ghost';
export function Button({ look = 'paper', big, className = '', onClick, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: Look; big?: boolean }) {
  return <button type="button" className={`btn btn-${look} ${big ? 'btn-big' : ''} ${className}`} onClick={(e) => { audio.click(); onClick?.(e); }} {...rest} />;
}

export interface Choice<T> { value: T; label: ReactNode; hint?: string }
/** A row of options where exactly one is picked. Arrow keys move between them. */
export function Pick<T extends string | number | boolean>({ label, value, options, onPick, disabled, className = '' }: {
  label: string; value: T; options: readonly Choice<T>[]; onPick: (v: T) => void; disabled?: boolean; className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const move = (by: number): void => {
    const i = (options.findIndex((o) => o.value === value) + by + options.length) % options.length;
    onPick(options[i]!.value);
    (box.current?.children[i] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className={`pick ${className}`} role="radiogroup" aria-label={label} aria-disabled={disabled} ref={box}
      onKeyDown={(e) => {
        if (disabled) return;
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (by) { e.preventDefault(); move(by); }
      }}>
      {options.map((o) => (
        <button type="button" role="radio" key={String(o.value)} aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1}
          disabled={disabled && o.value !== value} title={o.hint} onClick={() => { if (disabled || o.value === value) return; audio.click(); onPick(o.value); }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={`modal paper ${className}`} aria-label={title} onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}>
      <header><h2>{title}</h2><button type="button" className="x" aria-label="Close" onClick={() => ref.current?.close()}><Icon name="close" /></button></header>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

const ICONS = {
  close: 'M6 6l12 12M18 6L6 18',
  sound: 'M4 9.5v5h3.5L12 19V5L7.5 9.5ZM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  muted: 'M4 9.5v5h3.5L12 19V5L7.5 9.5ZM16 9.5l5 5M21 9.5l-5 5',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  unfull: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
  exit: 'M14 4H5v16h9M10 12h11M17.5 8l4 4-4 4',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  help: 'M9 9a3 3 0 1 1 4.2 2.8c-.9.4-1.2 1-1.2 2.2M12 17.6v.1',
  copy: 'M9 9h10v11H9ZM5 15V4h10',
  share: 'M12 15V3.5M8 7l4-3.8L16 7M6 11H5v9h14v-9h-1',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  swap: 'M4 8h14l-3.5-3.5M20 16H6l3.5 3.5',
  back: 'M19 12H5M11 6l-6 6 6 6',
  hanger: 'M9.6 7.2a2.4 2.4 0 1 1 3.4 2.2c-.7.3-1 .8-1 1.6L3.5 17c-1 .7-.6 2 .6 2h15.8c1.2 0 1.600-1.300.6-2L12 11',
} as const;
export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

/** Run a callback every frame while mounted. For HUD parts that skip React on purpose. */
export function useFrame(fn: () => void): void {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    let id = requestAnimationFrame(function loop() { latest.current(); id = requestAnimationFrame(loop); });
    return () => cancelAnimationFrame(id);
  }, []);
}
