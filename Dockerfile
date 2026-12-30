# syntax=docker/dockerfile:1

# --- Build the client and bundle the server ---
FROM node:22-alpine AS build
WORKDIR /app
# Bun installs from bun.lock. Node still runs the build tools and the server.
RUN npm install -g --no-audit --no-fund bun@1.4.4
COPY package.json bun.lock ./
COPY packages/shared/package.json packages/shared/
COPY apps/client/package.json apps/client/
COPY apps/server/package.json apps/server/
RUN bun install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
# Only needed when the client is hosted on a different domain from the server.
ARG VITE_SERVER_URL=
ENV VITE_SERVER_URL=$VITE_SERVER_URL
RUN bun run build

# --- Run: one bundled file plus static assets, no node_modules ---
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3001
COPY --from=build /app/apps/server/dist/server.cjs apps/server/dist/server.cjs
COPY --from=build /app/apps/client/dist apps/client/dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO- "http://127.0.0.1:$PORT/healthz" || exit 1
CMD ["node", "apps/server/dist/server.cjs"]
