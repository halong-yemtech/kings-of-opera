import '@fontsource/bowlby-one/400.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './ui/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { cleanCode } from '@spotlight/shared';
import { audio } from './audio/AudioEngine.ts';
import { stageHost } from './game/StageHost.ts';
import { connect } from './net/connection.ts';
import { app, useApp } from './state/store.ts';
import { App } from './ui/App.tsx';

const query = new URLSearchParams(location.search);
const invited = cleanCode(query.get('room'));
if (invited) useApp.setState({ screen: 'join', joinCode: invited });

audio.setPrefs(app().prefs);
useApp.subscribe((s, prev) => { if (s.prefs !== prev.prefs) audio.setPrefs(s.prefs); });
for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, () => audio.unlock(), { passive: true });

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
connect();
stageHost.start().catch((err: unknown) => {
  console.error('The stage could not be drawn', err);
  app().toast('This browser can\u2019t draw the stage. Try a current version of Chrome, Safari, Firefox or Edge.', 'bad');
});

// Read-only peek for the automated browser tests.
if (query.has('debug') || import.meta.env.DEV) Object.assign(window, { spotlight: { app, stageHost } });
