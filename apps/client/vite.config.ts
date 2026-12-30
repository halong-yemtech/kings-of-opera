import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const root = path.resolve(import.meta.dirname, '../..');

export default defineConfig(({ mode }) => {
  // Shares the project's .env with the server.
  const env = { ...loadEnv(mode, root, ''), ...process.env };
  const server = env.SERVER_URL || `http://localhost:${env.PORT || 3001}`;
  return {
    envDir: root,
    plugins: [react()],
    server: {
      // Reachable from phones on the same network.
      host: true,
      port: Number(env.CLIENT_PORT || 5173),
      proxy: {
        '/socket.io': { target: server, ws: true },
        '/api': { target: server },
      },
    },
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 1600,
    },
  };
});
