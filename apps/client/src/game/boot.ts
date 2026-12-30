import Phaser from 'phaser';
import { TheatreScene, type SceneFeed } from './TheatreScene.ts';

/** Phaser is large, so this file is loaded after the menus are already usable. */
export function boot(parent: HTMLElement, feed: SceneFeed): Phaser.Game {
  // Menus and HUD are ordinary HTML and stay sharp. Only the drawn stage gets fewer pixels.
  const ratio = (): number => Math.min(window.devicePixelRatio || 1, 2) * feed.scale;
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: Math.round(innerWidth * ratio()),
    height: Math.round(innerHeight * ratio()),
    backgroundColor: '#150719',
    banner: false,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    scale: { mode: Phaser.Scale.NONE, zoom: 1 / ratio() },
    // Nearly everything shares one atlas, so the simple single-texture shader is far cheaper per pixel.
    render: { maxTextures: 1, antialias: true, mipmapFilter: 'LINEAR_MIPMAP_NEAREST', powerPreference: 'high-performance' },
    // Smoothing invents a 16 ms frame whenever the window loses focus, which would slow the game down.
    fps: { smoothStep: false },
    scene: new TheatreScene(feed),
  });
  let queued = 0;
  const apply = (): void => {
    game.scale.setZoom(1 / ratio());
    game.scale.resize(Math.round(innerWidth * ratio()), Math.round(innerHeight * ratio()));
  };
  const resize = (): void => {
    clearTimeout(queued);
    queued = window.setTimeout(apply, 80);
  };
  feed.rescale = apply;
  addEventListener('resize', resize);
  addEventListener('orientationchange', resize);
  return game;
}
