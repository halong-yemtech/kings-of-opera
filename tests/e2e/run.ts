/**
 * Plays the real, built game in several real browsers at once.
 *
 *   bun run build && bun run test:e2e
 *
 * The server runs inside this process so the test can compare what players see
 * with the server's own state, and skip ahead instead of waiting out a round.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright';
import { CONFIG, type GameSettings } from '../../packages/shared/src/index.ts';
import { createApp } from '../../apps/server/src/app.ts';

const root = path.resolve(import.meta.dirname, '../..');
const dist = path.join(root, 'apps/client/dist');
const output = path.join(root, 'tests/e2e/output');
assert(existsSync(path.join(dist, 'index.html')), 'Build the client first: bun run build');
mkdirSync(output, { recursive: true });

const app = createApp({ clientDir: dist });
await new Promise<void>((r) => app.http.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${(app.http.address() as AddressInfo).port}`;

async function launch(): Promise<Browser> {
  const args = ['--enable-unsafe-swiftshader', '--mute-audio'];
  // Prefer Playwright's own browser, fall back to an installed Chrome.
  try { return await chromium.launch({ args }); } catch { return chromium.launch({ args, channel: 'chrome' }); }
}
const browser = await launch();
const problems: string[] = [];

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
const PHONE: BrowserContextOptions = { viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true };

class Player {
  id = '';
  constructor(readonly name: string, readonly page: Page) {}

  static async open(name: string, options: BrowserContextOptions = {}): Promise<Player> {
    const context = await browser.newContext({ viewport: { width: 760, height: 430 }, ...options });
    // Light picture detail: these browsers have no graphics card.
    await context.addInitScript(() => { if (!localStorage.getItem('spotlight.prefs')) localStorage.setItem('spotlight.prefs', '{"quality":"low"}'); });
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
    page.setDefaultTimeout(20_000);
    return new Player(name, page);
  }
  async create(): Promise<string> {
    await this.page.goto(`${url}/?debug`);
    await this.page.getByRole('button', { name: 'Create room' }).click();
    await this.enter('Create room');
    return (await this.page.locator('.code').textContent())!;
  }
  async join(code: string): Promise<void> {
    await this.page.goto(`${url}/?room=${code}&debug`);
    await this.enter('Join room');
  }
  private async enter(button: string): Promise<void> {
    await this.page.getByLabel('Stage name').fill(this.name);
    await this.page.locator('form').getByRole('button', { name: button }).click();
    await this.page.locator('.lobby').waitFor();
    this.id = await this.page.evaluate(() => window.spotlight.app().session.playerId);
  }
  tab = (name: string): Promise<void> => this.page.locator('.tabs button', { hasText: name }).click();
  async pick(group: string, option: string): Promise<void> {
    await this.page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name: option, exact: true }).click();
  }
  ready = (): Promise<void> => this.page.getByRole('button', { name: 'I\u2019m ready' }).click();
  start = (): Promise<void> => this.page.getByRole('button', { name: 'Start the show' }).click();
  room = (): Promise<any> => this.page.evaluate(() => window.spotlight.app().room);
  hud = (): Promise<any> => this.page.evaluate(() => window.spotlight.app().hud);
  /** Where this browser is drawing everyone. */
  drawn = (): Promise<{ x: number; y: number }[]> => this.page.evaluate(() => window.spotlight.stageHost.frame.actors.map((a: any) => ({ x: a.x, y: a.y })));
  phase = (p: string, ms = 20_000): Promise<unknown> => this.page.waitForFunction((want) => window.spotlight.app().room?.phase === want, p, { timeout: ms });
}

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await ok())) { if (Date.now() > end) throw new Error(`Timed out waiting until ${what}`); await pause(50); }
}
const serverRoom = (code: string) => app.manager.get(code)!;
const seatOf = (code: string, p: Player) => serverRoom(code).sim!.players.findIndex((x) => x.id === p.id);
const bodyOf = (code: string, p: Player) => serverRoom(code).sim!.players[seatOf(code, p)]!.body;
const setup = (code: string, host: Player, patch: Partial<GameSettings>): void => { assert.equal(serverRoom(code).updateSettings(host.id, patch).ok, true); };
/** Skip to the last moment of the round. */
const skipToEnd = (code: string): void => { serverRoom(code).sim!.leftMs = 400; };

/** Steer with real key presses until this performer has captured a light. */
async function chase(code: string, p: Player): Promise<void> {
  const sim = serverRoom(code).sim!;
  const me = sim.players[seatOf(code, p)]!;
  const held = new Set<string>();
  const press = async (key: string, on: boolean): Promise<void> => {
    if (on === held.has(key)) return;
    if (on) { held.add(key); await p.page.keyboard.down(key); } else { held.delete(key); await p.page.keyboard.up(key); }
  };
  const from = me.stats.captures;
  await until(`${p.name} captures a light`, async () => {
    const s = sim.spots[0];
    const dx = s ? s.x - me.body.x : 0;
    const dy = s ? s.y - me.body.y : 0;
    await press('KeyD', dx > 25); await press('KeyA', dx < -25);
    await press('ArrowDown', dy > 25); await press('ArrowUp', dy < -25);
    return me.stats.captures > from;
  }, 15_000);
  for (const k of [...held]) await press(k, false);
}

const scenarios: Record<string, () => Promise<void>> = {
  async 'two browsers share a lobby, a match, scores, a clock and a rematch'() {
    const [host, guest] = await Promise.all([Player.open('Mia'), Player.open('Leo')]);
    const code = await host.create();
    await guest.join(code);
    assert.equal(guest.page.url().includes(code), true);
    setup(code, host, { playerCount: 2, competition: 'team', fillBots: false });
    await until('both show the same lobby', async () => JSON.stringify(await host.room()) === JSON.stringify(await guest.room()));
    assert.equal(await host.page.getByRole('button', { name: 'Start the show' }).isDisabled(), true);
    await guest.ready();
    await host.start();
    await Promise.all([host.phase('playing'), guest.phase('playing')]);

    await chase(code, host);
    await chase(code, guest);
    const truth = serverRoom(code).sim!;
    await until('both score boards match the server', async () => {
      const [a, b] = await Promise.all([host.hud(), guest.hud()]);
      const want = truth.players.map((p) => p.score);
      return JSON.stringify(a.scores) === JSON.stringify(want) && JSON.stringify(b.scores) === JSON.stringify(want)
        && JSON.stringify(a.teamScores) === JSON.stringify(truth.teamScores());
    });
    const [a, b] = await Promise.all([host.hud(), guest.hud()]);
    assert(Math.abs(a.seconds - b.seconds) <= 1, `clocks differ: ${a.seconds} and ${b.seconds}`);

    // Once everyone stands still, both browsers must draw both performers where the server has them.
    await until('everyone comes to rest', () => truth.players.every((p) => Math.hypot(p.body.vx, p.body.vy) < 1 && p.body.state === 0));
    await pause(700);
    for (const p of [host, guest]) (await p.drawn()).forEach((at, i) => {
      const real = truth.players[i]!.body;
      assert(Math.hypot(at.x - real.x, at.y - real.y) < 4, `${p.name} draws player ${i} ${Math.hypot(at.x - real.x, at.y - real.y).toFixed(1)} units off`);
    });

    // Break any tie so the round ends on points.
    truth.players[seatOf(code, host)]!.score += 10;
    skipToEnd(code);
    await Promise.all([host.phase('matchResults'), guest.phase('matchResults')]);
    await guest.page.locator('.results-card').waitFor();
    await host.page.screenshot({ path: path.join(output, 'results.png') });
    assert.equal(await guest.page.getByRole('button', { name: 'Play again' }).count(), 0, 'only the host can restart');
    await host.page.getByRole('button', { name: 'Play again' }).click();
    await guest.phase('playing');
    assert.deepEqual(serverRoom(code).sim!.players.map((p) => p.score), [0, 0]);
    await until('the rematch starts from zero on screen', async () => (await guest.hud()).scores.every((s: number) => s === 0));
  },

  async 'a dropped player gets their seat back, and so does a refreshed page'() {
    const [host, guest] = await Promise.all([Player.open('Ana'), Player.open('Bo')]);
    const code = await host.create();
    await guest.join(code);
    setup(code, host, { playerCount: 2 });
    await guest.ready();
    await host.start();
    await guest.phase('playing');
    const connected = (): boolean => serverRoom(code).state().members.find((m) => m.id === guest.id)!.connected;

    await guest.page.context().setOffline(true);
    // Existing sockets survive Playwright's offline switch, so cut this one at the server as a dead link would be.
    const seat = (serverRoom(code) as any).members.find((m: any) => m.id === guest.id);
    app.dropSocket(seat.socketId);
    await guest.page.locator('.lost').waitFor();
    await until('the server notices', () => !connected());
    await until('a bot stands in', () => Math.hypot(bodyOf(code, guest).vx, bodyOf(code, guest).vy) > 50, CONFIG.room.standInAfterMs + 5000);
    await guest.page.context().setOffline(false);
    await until('the seat is reclaimed', connected, 12_000);
    await guest.page.locator('.lost').waitFor({ state: 'detached' });

    await guest.page.reload();
    await until('the refreshed page is back in the match', async () => connected() && (await guest.room())?.phase === 'playing');
    assert.equal(await guest.page.evaluate(() => window.spotlight.app().session.playerId), guest.id);
    await chase(code, guest);
  },

  async 'the host role moves on when the host disappears'() {
    const [host, guest] = await Promise.all([Player.open('Cleo'), Player.open('Dov')]);
    const code = await host.create();
    await guest.join(code);
    await host.page.context().close();
    await until('the guest is host', async () => (await guest.room()).members.find((m: any) => m.id === guest.id).isHost, CONFIG.room.hostGraceMs + 8000);
    await guest.tab('Game setup');
    await guest.pick('Format', 'Teams');
    await until('the new host can change settings', () => serverRoom(code).settings.competition === 'team');
  },

  async 'two thumbs can run and dash at the same time on a phone'() {
    const host = await Player.open('Eli', PHONE);
    const code = await host.create();
    setup(code, host, { playerCount: 2, botLevel: 'easy' });
    await host.start();
    await host.phase('playing');
    const stick = (await host.page.getByTestId('stick').boundingBox())!;
    const dash = (await host.page.getByTestId('dash').boundingBox())!;
    const cdp = await host.page.context().newCDPSession(host.page);
    const touch = (type: string, points: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: points });
    const b = bodyOf(code, host);
    const dir = b.x > 0 ? -1 : 1;
    const thumb = { x: stick.x + 110, y: stick.y + stick.height / 2, id: 1 };
    await touch('touchStart', [thumb]);
    await touch('touchMove', [{ ...thumb, x: thumb.x + dir * 50 }]);
    await until('the stick moves the performer', () => b.vx * dir > 100);
    const button = { x: dash.x + dash.width / 2, y: dash.y + dash.height / 2, id: 2 };
    await touch('touchStart', [{ ...thumb, x: thumb.x + dir * 50 }, button]);
    await until('the dash fires while the stick is held', () => serverRoom(code).sim!.players[seatOf(code, host)]!.body.dashCdMs > 0);
    const input = serverRoom(code).sim!.players[seatOf(code, host)]!.input;
    assert(input.mx * dir > 0.5, 'the stick stays held through the dash');
    await touch('touchEnd', []);
    assert.deepEqual(await host.page.evaluate(() => [window.scrollX, window.scrollY, window.visualViewport.scale]), [0, 0, 1], 'the page neither scrolls nor zooms');
    await host.page.screenshot({ path: path.join(output, 'phone.png') });
  },

  async 'every size and format can be set up from the lobby, and settings reach a second room only if asked'() {
    const [a, b] = await Promise.all([Player.open('Fay'), Player.open('Gus')]);
    const [codeA, codeB] = [await a.create(), await b.create()];
    assert.notEqual(codeA, codeB);
    const before = JSON.stringify(serverRoom(codeB).state());
    for (const format of ['Teams', 'Solo']) for (const count of ['2', '3', '4', '6', '8']) {
      await a.tab('Game setup');
      await a.pick('Format', format);
      await a.pick('Number of performers', count);
      await a.tab('Performers');
      await until(`${count} seats in ${format}`, async () => await a.page.locator('.seat').count() === Number(count));
      assert.equal(await a.page.locator('.team').count(), format === 'Teams' ? 2 : 0);
    }
    await a.start();
    await a.phase('playing');
    assert.equal(JSON.stringify(serverRoom(codeB).state()), before, 'the other room is untouched');
    assert.equal(await b.page.locator('.lobby').count(), 1);
  },

  async 'nothing on the title screen covers a button, whatever the window size'() {
    const p = await Player.open('Ivy');
    await p.page.goto(`${url}/?debug`);
    await p.page.getByRole('button', { name: 'Create room' }).waitFor();
    for (const [width, height] of [[1280, 720], [700, 400], [667, 375], [568, 320], [390, 844], [320, 568], [768, 1024]] as const) {
      await p.page.setViewportSize({ width, height });
      await until(`all title buttons are reachable at ${width}x${height}`, () => p.page.evaluate(() => {
        const buttons = [...document.querySelectorAll('.home button')];
        return buttons.length >= 4 && buttons.every((b) => {
          const r = b.getBoundingClientRect();
          return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        });
      }), 4000);
    }
  },

  async 'a tie goes to sudden death and the final card appears'() {
    const host = await Player.open('Hal');
    const code = await host.create();
    setup(code, host, { playerCount: 2, botLevel: 'easy' });
    await host.start();
    await host.phase('playing');
    const sim = serverRoom(code).sim!;
    sim.leftMs = 20;
    await host.phase('suddenDeath');
    await host.page.getByText('Sudden death').first().waitFor();
    await host.page.screenshot({ path: path.join(output, 'sudden-death.png') });
    await host.phase('matchResults', 30_000);
    await host.page.getByText('Settled in sudden death').waitFor();
    await host.page.getByRole('button', { name: 'Change settings' }).click();
    await host.page.locator('.setup').waitFor();
  },
};

const only = process.argv[2];
const chosen = Object.entries(scenarios).filter(([name]) => !only || name.includes(only));
const started = Date.now();
let failed = 0;
// Three at a time: enough to be quick without starving the software renderer.
const queue = [...chosen];
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [name, run] = next;
    const t = Date.now();
    try { await run(); console.log(`  pass  ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n${(e as Error).stack}`); }
  }
}));
if (problems.length) { failed++; console.log(`Page errors:\n${[...new Set(problems)].join('\n')}`); }
console.log(`${chosen.length - failed}/${chosen.length} scenarios passed in ${((Date.now() - started) / 1000).toFixed(0)}s`);
await browser.close();
await app.close();
process.exit(failed ? 1 : 0);
