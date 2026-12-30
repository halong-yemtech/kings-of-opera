import { existsSync } from 'node:fs';
import path from 'node:path';
import { createApp, lanAddresses } from './app.ts';
import { findDevClient } from './landing.ts';

// Optional .env in the project root. Real environment variables win.
// The start script runs from the root, the dev script from apps/server.
for (const file of ['.env', '../../.env']) {
  try { process.loadEnvFile(file); break; } catch { /* Not there, which is fine. */ }
}
const env = process.env;
const port = Number(env.PORT || 3001);
const host = env.HOST || '0.0.0.0';

// Running from TypeScript source means development. The build is a single .cjs file.
const script = process.argv[1] ?? '';
const devClientPort = script.endsWith('.ts') ? Number(env.CLIENT_PORT || 5173) : undefined;

// Works from any folder: both src/ and dist/ sit two levels below apps/.
const besideServer = path.resolve(path.dirname(script), '../../client/dist');
const clientDir = env.CLIENT_DIR ? path.resolve(env.CLIENT_DIR) : existsSync(besideServer) ? besideServer : path.resolve('apps/client/dist');

const app = createApp({
  clientDir,
  devClientPort,
  corsOrigins: env.CORS_ORIGIN?.split(',').map((s) => s.trim()).filter(Boolean),
  publicUrl: env.PUBLIC_URL?.replace(/\/+$/, '') || undefined,
});

/** The last thing printed is the address to open, so nobody ends up on the wrong port. */
async function sayWhereToPlay(): Promise<void> {
  let at: number | null = port;
  if (devClientPort) {
    console.log(`Game server ready on port ${port}.`);
    at = null;
    for (let tries = 0; at === null && tries < 40; tries++) {
      at = await findDevClient(devClientPort);
      if (at === null) await new Promise((r) => setTimeout(r, 500));
    }
    if (at === null) { console.log('The game page has not started. Check the [client] messages above.'); return; }
  } else if (!existsSync(path.join(clientDir, 'index.html')) && !env.CORS_ORIGIN) {
    console.warn(`No built client in ${clientDir}. Run "bun run build", then start again.`);
    return;
  }
  console.log(`Play Spotlight Rush at http://localhost:${at}`);
  if (env.NODE_ENV !== 'production') for (const ip of lanAddresses()) console.log(`  phones on your network: http://${ip}:${at}`);
}

app.http.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to another one.` : err);
  process.exit(1);
});
app.http.listen(port, host, () => void sayWhereToPlay());

const shutdown = (): void => {
  setTimeout(() => process.exit(0), 3000).unref();
  void app.close().then(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
