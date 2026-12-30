import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppOptions } from '../src/app.ts';

const closers: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const listen = (server: Server, port = 0): Promise<number> => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
});
async function game(options: AppOptions): Promise<string> {
  const app = createApp(options);
  closers.push(() => app.close());
  return `http://127.0.0.1:${await listen(app.http)}`;
}
async function page(html: string, port = 0): Promise<number> {
  const server = createServer((_req, res) => { res.end(html); });
  closers.push(() => { server.closeAllConnections(); server.close(); });
  return listen(server, port);
}
const get = (url: string) => fetch(url, { redirect: 'manual' });

describe('opening the server address in a browser', () => {
  it('goes to the development client and keeps the invite code', async () => {
    const port = await page('<title>Spotlight Rush</title>');
    const res = await get(`${await game({ devClientPort: port })}/?room=ABCDEF`);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`http://127.0.0.1:${port}/?room=ABCDEF`);
  });

  it('finds the client on the next port when another app has the first', async () => {
    const other = await page('<title>Some other project</title>');
    await page('<title>Spotlight Rush</title>', other + 1);
    const res = await get(await game({ devClientPort: other }));
    expect(res.headers.get('location')).toBe(`http://127.0.0.1:${other + 1}/`);
  });

  it('waits politely while the client is still starting', async () => {
    const other = await page('not the game');
    const res = await get(await game({ devClientPort: other }));
    expect(res.status).toBe(503);
    expect(await res.text()).toContain('still starting');
  });

  it('explains what to do when the client was never built', async () => {
    const url = await game({ clientDir: '/nowhere' });
    const res = await get(url);
    expect(res.status).toBe(503);
    expect(await res.text()).toContain('bun run build');
    expect((await get(`${url}/healthz`)).status).toBe(200);
    expect((await get(`${url}/api/network`)).status).toBe(200);
  });
});
