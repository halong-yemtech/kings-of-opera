import { useState } from 'react';
import { forgetLastSeat, lastSeat, resume } from '../net/connection.ts';
import { useApp } from '../state/store.ts';
import { Button, Icon } from './bits.tsx';

export const Logo = () => (
  <svg className="logo" viewBox="0 0 640 268" role="img" aria-label="Spotlight Rush">
    <defs>
      <linearGradient id="lg-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff8d8" /><stop offset=".5" stopColor="#ffd54a" /><stop offset="1" stopColor="#f49a13" /></linearGradient>
      <linearGradient id="lg-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff8cb6" /><stop offset=".55" stopColor="#f0326f" /><stop offset="1" stopColor="#b30f48" /></linearGradient>
      <linearGradient id="lg-c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff2b8" stopOpacity=".95" /><stop offset="1" stopColor="#ffdf7a" stopOpacity=".2" /></linearGradient>
      <path id="lg-arc" d="M26 128Q320 34 614 128" />
    </defs>
    <path d="M268 6h104l150 214H118Z" fill="url(#lg-c)" opacity=".55" />
    <ellipse cx="320" cy="222" rx="206" ry="34" fill="#fff0b0" opacity=".85" />
    {([['#2a1030', 8, 30], ['#2a1030', 0, 26], ['url(#lg-a)', 0, 0]] as const).map(([fill, dy, w], i) => (
      <text key={i} transform={`translate(0 ${dy})`} className="logo-text" fontSize="86" fill={fill} stroke={w ? '#2a1030' : 'none'} strokeWidth={w} textAnchor="middle">
        <textPath href="#lg-arc" startOffset="50%" textLength="560" lengthAdjust="spacingAndGlyphs">SPOTLIGHT</textPath>
      </text>
    ))}
    {([['#2a1030', 9, 34], ['#2a1030', 0, 30], ['url(#lg-b)', 0, 0]] as const).map(([fill, dy, w], i) => (
      <text key={i} className="logo-text" x="320" y="232" fontSize="124" fill={fill} stroke={w ? '#2a1030' : 'none'} strokeWidth={w} textAnchor="middle" textLength="380" lengthAdjust="spacingAndGlyphs"
        transform={`translate(0 ${dy}) rotate(-3 320 200)`}>RUSH</text>
    ))}
  </svg>
);

export function Home() {
  const set = useApp((s) => s.set);
  const [seat, setSeat] = useState(lastSeat);
  return (
    <main className="home">
      <h1><Logo /></h1>
      <div className="home-actions">
        {seat && (
          <Button look="velvet" className="rejoin" onClick={() => { void resume(seat).then((ok) => { if (!ok) { forgetLastSeat(); setSeat(null); } }); }}>
            Go back to room {seat.code}
          </Button>
        )}
        <div className="home-main">
          <Button look="gold" big onClick={() => set({ screen: 'create' })}>Create room</Button>
          <Button big onClick={() => set({ screen: 'join', joinCode: '' })}>Join room</Button>
        </div>
        <div className="home-more">
          <Button look="ghost" onClick={() => set({ modal: 'help' })}><Icon name="help" /> How to play</Button>
          <Button look="ghost" onClick={() => set({ modal: 'settings' })}><Icon name="gear" /> Settings</Button>
        </div>
      </div>
    </main>
  );
}
