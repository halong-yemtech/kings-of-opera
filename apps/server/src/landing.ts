import type { RequestHandler } from 'express';

/** Vite moves up a port at a time when its first choice is taken. */
const PORTS_TO_TRY = 10;

/** Finds the running development client, or null while it is still starting. */
export async function findDevClient(firstPort: number): Promise<number | null> {
  const ports = Array.from({ length: PORTS_TO_TRY }, (_, i) => firstPort + i);
  const found = await Promise.all(ports.map(async (port) => {
    try {
      const page = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(1500), headers: { accept: 'text/html' } });
      // Something else may be using the port, so check that it is really this game.
      return (await page.text()).includes('<title>Spotlight Rush') ? port : null;
    } catch { return null; }
  }));
  return found.find((port) => port !== null) ?? null;
}

const notice = (title: string, text: string, refresh = false): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${refresh ? '<meta http-equiv="refresh" content="2">' : ''}<title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#1c0a20;color:#fff4de;font:18px/1.5 system-ui,sans-serif;text-align:center}h1{color:#ffc83d;margin:0 0 8px}code{background:#3a1a40;padding:2px 8px;border-radius:6px}</style>
</head><body><h1>${title}</h1><p>${text}</p></body></html>`;

/** In development the page comes from Vite on its own port. Send anyone who opens this one there. */
export function toDevClient(firstPort: number): RequestHandler {
  return async (req, res) => {
    const port = await findDevClient(firstPort);
    res.setHeader('Cache-Control', 'no-store');
    if (port === null) {
      res.status(503).send(notice('Almost ready', 'The game page is still starting. This page will open it as soon as it is up.', true));
      return;
    }
    // Same host name, so phones that came in over the network stay on it. The path keeps invite codes.
    res.redirect(302, `http://${req.hostname}:${port}${req.originalUrl}`);
  };
}

/** A production server without a client to serve: say what to do instead of "Cannot GET /". */
export const notBuilt: RequestHandler = (_req, res) => {
  res.status(503).setHeader('Cache-Control', 'no-store')
    .send(notice('The game page isn\u2019t here yet', 'The server is running, but the client has not been built. Run <code>bun run build</code>, then start the server again.'));
};
