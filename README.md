# Spotlight Rush

A real-time multiplayer party game for the browser. Two to eight musical performers share one round stage and one spotlight. Everyone spins, everyone has one button, and pressing it sends you running wherever you happen to be facing. Get into the light, sing, and shove everyone else off the stage.

- Play on any mix of computers, tablets and phones. Join with a six-character code, a link or a QR code.
- One-button controls: the space bar, or a thumb anywhere on a touch screen.
- Power-up cards for strength, speed and shielding.
- Three modes: Spotlight Chase, Hold the Light and Double Spotlight.
- Solo or teams (1v1, 1v2, 2v2, 3v3, 4v4), with bots for empty places.
- No accounts and no database. All art is drawn in code and all sound is synthesised, so there are no media files to license.

## Quick start

You need Node.js 20.19 or newer, and [Bun](https://bun.sh) to install the exact versions in `bun.lock`.

```bash
bun install
bun run dev
```

npm works too: `npm install`, then `npm run dev`. It picks the newest compatible versions, because it doesn't read `bun.lock`.

Open http://localhost:5173 and create a room. The terminal prints this address last, once everything is ready. Port 3001 is the game server; opening it in a browser takes you to the same page. To play from phones on the same Wi-Fi, scan the QR code in the lobby. If they can't connect, check that your firewall allows port 5173.

To try multiplayer on one computer, open the invite link in a second window.

### Controls

Performers never stop turning clockwise. The arrow at your feet shows which way you face.

| | Run where the arrow points |
|---|---|
| Keyboard | Hold Space |
| Touch | Press and hold anywhere |

Your direction is locked while you run, and you start turning again when you let go. A quick tap is a short step. Being pushed ends your run, so let go and press again.

## Commands

| Command | What it does |
|---|---|
| `bun run dev` | Game server on 3001 and client on 5173, both reloading on change |
| `bun run build` | Builds the client and bundles the server |
| `bun run start` | Runs the production build on port 3001 |
| `bun run typecheck` | Type-checks every package |
| `bun run test` | Unit, room and socket tests |
| `bun run test:e2e` | Plays the built game in several browsers at once. Run `bun run build` first |
| `bun run check` | Typecheck and tests together |
| `bun run simulate` | Bot-only matches in every mode and size, to check balance after tuning |

Use `npm run` in place of `bun run` if you prefer npm. With Bun, keep the word `run`: plain `bun build` and `bun test` start Bun's own bundler and test runner instead of these scripts, and report errors that have nothing to do with the project.

The browser tests use Playwright's Chromium (`bunx playwright install chromium`) or, if that is missing, an installed Google Chrome.

## Deploying

In production one Node process serves the web page, the API and the WebSocket on a single port.

```bash
bun install --frozen-lockfile
bun run build
NODE_ENV=production PUBLIC_URL=https://spotlight.example.com node apps/server/dist/server.cjs
```

After the build, the server needs only `apps/server/dist/server.cjs` and `apps/client/dist`. It does not need `node_modules`.

### Docker

```bash
docker build -t spotlight-rush .
docker run -d --init -p 3001:3001 -e PUBLIC_URL=https://spotlight.example.com spotlight-rush
```

Or with Compose:

```bash
PUBLIC_URL=https://spotlight.example.com docker compose up -d --build
```

Set `PUBLIC_URL` when running in Docker. A container can't see your computer's network address, so without it an invite made at `localhost` only works on that computer.

### Choosing a host

- **It must keep a process running and allow WebSockets.** A virtual machine or a container host works. Hosts that only run short-lived functions do not.
- **Run exactly one instance.** Rooms live in memory, so two instances would each have their own rooms and players would not find each other. Turn autoscaling off, including scaling to zero.
- **Restarting ends all matches.** Deploy when nobody is playing.
- **Pick a region near your players.** Distance affects how the game feels more than server size does.
- **Health check:** `GET /healthz` returns `{"ok":true,"rooms":0,"players":0}`.

### Behind a reverse proxy

The proxy has to pass WebSocket upgrades through. Caddy does this by default:

```
spotlight.example.com {
    reverse_proxy 127.0.0.1:3001
}
```

nginx needs to be told:

```nginx
location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 60s;
}
```

If WebSockets are blocked somewhere along the way, the client falls back to HTTP polling. The game still works but feels slower.

### Client and server on different domains

Build the client with `VITE_SERVER_URL=https://api.example.com`, and start the server with `CORS_ORIGIN=https://play.example.com` and `PUBLIC_URL=https://play.example.com`.

## Environment variables

Every variable is optional. Copy `.env.example` to `.env` to set them in a file. Variables set in the shell win over the file.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | Server port |
| `HOST` | `0.0.0.0` | Interface to listen on |
| `PUBLIC_URL` | address in use | Address for invite links and QR codes |
| `CORS_ORIGIN` | same origin only | Comma-separated origins allowed to connect |
| `CLIENT_DIR` | `apps/client/dist` | Built client to serve |
| `CLIENT_PORT` | `5173` | Vite port, development only |
| `SERVER_URL` | `http://localhost:PORT` | Where Vite forwards game traffic, development only |
| `VITE_SERVER_URL` | same origin | Server address built into the client |

## How it works

```
packages/shared   Rules, physics, bots, validation, message types, config.ts
apps/server       Express and Socket.IO: rooms, match flow, the 30-per-second loop
apps/client       React menus and HUD, Phaser stage, Web Audio sound
tests             Browser tests, and a check that no package script starts itself
scripts           Balance simulator
```

**The server decides everything.** It runs the simulation 30 times a second. Clients send only whether the button is down, which is validated and rate-limited. No message lets a client state its position, direction or score.

**Your own performer reacts at once.** The client runs the same physics code as the server on your input, then corrects itself when the server's answer arrives. Other performers are drawn about a tenth of a second in the past, so they move smoothly between known positions.

**Clocks agree.** Each client estimates the server's clock from its fastest pings, so countdowns end together.

**Rooms are separate.** Each has its own simulation, players and settings. Empty rooms are removed after 90 seconds and untouched lobbies after 45 minutes.

**Dropping out is survivable.**

- The client reconnects by itself and gets the same seat and score back, even after a page refresh.
- If a device is silent for 4 seconds during a match, a bot plays for it until it returns. This needs "Fill with bots" to be on.
- If the host is gone for 4 seconds, someone else becomes host.

## Game rules

| Mode | How to score |
|---|---|
| Spotlight Chase | Stay in the light for 0.3 s to take 10 points. The next light appears 0.8 s later. |
| Hold the Light | 2 points per second while you have the light to yourself. It moves every 8 s. Two teammates score no faster than one. |
| Double Spotlight | Two separate lights worth 10 points each. Some are golden and pay 25. |

- When two rivals collide, both are pushed away. Whoever ran in faster pushes harder, and a good push near the edge sends someone off the stage.
- Falling off costs 1.5 s, then you return with 1 s of protection. You can't score while protected.
- Teammates can't knock each other.
- If the top scores are tied, only the tied sides play on, and the first into a golden light wins.
- In Hold the Light, a light contested for 1.2 s throws out every side except the one closest to its centre. Without this, full stages tended to end in deadlock.

### Power-up cards

A card appears at a random spot every few seconds, never inside the light. Run over it to use it for 7 seconds. Another card of the same kind starts the time over, different kinds add up, and falling off ends them all.

| Card | Effect |
|---|---|
| Strength | Your pushes are 1.8 times as strong |
| Speed | You run 1.45 times as fast, which also makes you hit harder |
| Shield | Pushes against you are cut to about a third |

There are no cards in sudden death.

The host chooses players, format, mode, round length (30 to 180 s), rounds (one, best of 3, best of 5), bots and their skill, spotlight size, speed, knockback, power-up cards, sound effects, and extra points for the smaller team.

## Tuning the game

All gameplay numbers are in [packages/shared/src/config.ts](packages/shared/src/config.ts), with a comment on each one that isn't obvious. Server and client share the file, so rebuild and redeploy both after a change. Distances are in world units (a performer is 52 wide), speeds in units per second, and times in milliseconds.

| Section | What it controls | Values to try first |
|---|---|---|
| `player` | Turning and running | `turnRate` 3 (radians per second, lower is easier to aim), `maxSpeed` 330, `minRunMs` 130 (length of a tap), `decel` 1500 (more slippery if lower) |
| `collision` | Pushes | `pushBase` 260 (every collision), `pushScale` 1.7 (extra for speed), `maxKnock` 1250 |
| `cards` | Power-up cards | `effectMs` 7000, `everyMs` 3500 to 6500, `strengthFactor` 1.8, `speedFactor` 1.45, `shieldFactor` 0.35 |
| `respawn` | Falling off | `delayMs` 1500, `protectionMs` 1000 |
| `spotlight` | Lights and points | `captureMs` 300, `respawnMs` 800, `points` 10, `goldPoints` 25, `goldChance` 0.16, `holdPointsPerSecond` 2, `holdRelocateMs` 8000, `holdStalemateMs` 1200 (0 turns the throw-out off) |
| `capture` | The shockwave after a capture | `shockwaveRadius` 210, `shockwaveKnock` 520 |
| `stage` | Stage size for each player count | `radius` 330 (2 players) to 500 (8 players) |
| `teams` | Help for the smaller team | `balanceStrength` 0.5, which gives the solo player in a 1v2 1.5 times the points |
| `bots` | The three skill levels | `slip` (how badly presses are timed), `missChance`, `attackChance` |
| `tuning` | What the lobby choices multiply | Spotlight size, speed and knockback |
| `flow` | Countdown and results timing | `countdownMs` 3600, `roundResultsMs` 9000 |
| `room` | Room limits and timeouts | `maxRooms` 500, `standInAfterMs` 4000, `hostGraceMs` 4000 |
| `net` | Tick rate and smoothing | Best left alone |

The settings a new room starts with are in `DEFAULT_SETTINGS` in [packages/shared/src/types.ts](packages/shared/src/types.ts).

After a change, run `bun run simulate` to see captures, falls and ties for each mode and size, then `bun run test`. Some tests check the specified values, such as 10 points for a capture, and need updating if you change those on purpose.

## Troubleshooting

- **"Cannot GET /", or "The game page isn't here yet":** the server is running without a page to show. In development, use `bun run dev`, which starts both parts. In production, run `bun run build` first, then start the server again.
- **"Cannot find module … server.cjs":** the production build doesn't exist yet. Run `bun run build`.
- **`EJSONPARSE` or "Failed to parse JSON":** there is a stray character in a `package.json`. The error message shows the first few characters it found.
- **"command not found" for `concurrently`, `vite` or `vitest`:** `node_modules` is missing or incomplete. Run `bun install` again.
- **"Port 3001 is already in use":** set `PORT` in `.env`. The dev client follows it.
- **The picture is choppy:** the game lowers its resolution by itself on slow devices. You can also set Settings > Detail to Light, then reload. Check that hardware acceleration is on in the browser.
- **No sound:** browsers block audio until the first click, tap or key press.
- **No fullscreen button:** iPhones don't allow web pages to go fullscreen. Add the page to the home screen instead.
