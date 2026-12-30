import { randomBytes } from 'node:crypto';
import {
  BOT_NAMES, BotBrain, CHARACTERS, CONFIG, DEFAULT_SETTINGS, MatchTracker, Rng, Simulation, TICK_MS, randomSeed,
  shuffleTeams, teamSizes, teamSplit, teamsAreValid,
  type CloseReason, type ErrorCode, type GameSettings, type MatchPlayer, type PlayerInput, type ResultsCard,
  type RoomPhase, type RoomState, type RoundSetup, type Seated, type ServerToClient, type Session, type TeamId,
} from '@spotlight/shared';

/** How a room talks to the outside world. The socket layer provides it and tests fake it. */
export interface RoomOutput {
  toRoom<E extends keyof ServerToClient>(event: E, ...args: Parameters<ServerToClient[E]>): void;
  /** May be dropped on a congested link: the next one replaces it. */
  toRoomLossy<E extends keyof ServerToClient>(event: E, ...args: Parameters<ServerToClient[E]>): void;
  toSocket<E extends keyof ServerToClient>(socketId: string, event: E, ...args: Parameters<ServerToClient[E]>): void;
  /** Detach a socket from this room. */
  drop(socketId: string): void;
}

interface Member {
  id: string;
  token: string;
  nickname: string;
  avatar: string;
  isBot: boolean;
  ready: boolean;
  team: TeamId;
  socketId: string | null;
  /** When the connection dropped, or null while connected. */
  awaySince: number | null;
  joinedAt: number;
}

/** One seat on stage for the length of a match. Outlives the member who filled it. */
interface Seat {
  player: MatchPlayer;
  queue: PlayerInput[];
  lastSeq: number;
  lastInput: PlayerInput;
  lastInputAt: number;
  /** Ticks in a row with inputs left waiting. */
  backlog: number;
  brain: BotBrain;
}

type Result<T = null> = { ok: true; value: T } | { ok: false; error: ErrorCode };
const done: Result = { ok: true, value: null };
const fail = (error: ErrorCode): { ok: false; error: ErrorCode } => ({ ok: false, error });
const newId = (bytes: number): string => randomBytes(bytes).toString('base64url');
const NO_INPUT: PlayerInput = { seq: 0, go: false };

/**
 * A single room: its people, its settings and, during a match, the only copy of
 * the game that counts. Rooms share nothing, so one can never affect another.
 */
export class Room {
  phase: RoomPhase = 'lobby';
  settings: GameSettings = { ...DEFAULT_SETTINGS };
  lastActivity: number;
  /** When the last person disconnected, or null while anyone is here. */
  emptySince: number | null;
  sim: Simulation | null = null;

  private members: Member[] = [];
  private hostId = '';
  private seats: Seat[] = [];
  private match: MatchTracker | null = null;
  private phaseEndsAt: number | null = null;
  private results: ResultsCard | null = null;
  private tiebreak = false;
  private ticks = 0;
  private readonly rng: Rng;

  constructor(readonly code: string, private readonly out: RoomOutput, private readonly now: () => number, seed = randomSeed()) {
    this.rng = new Rng(seed);
    this.lastActivity = now();
    this.emptySince = now();
  }

  // --- People -------------------------------------------------------------

  private get humans(): Member[] { return this.members.filter((m) => !m.isBot); }
  private member(id: string): Member | undefined { return this.members.find((m) => m.id === id); }
  get humanCount(): number { return this.humans.length; }
  get seatsLeft(): number { return Math.max(0, this.settings.playerCount - this.humans.length); }
  get inMatch(): boolean { return this.phase !== 'lobby'; }
  takenAvatars(): string[] { return this.humans.map((m) => m.avatar); }

  join(nickname: string, avatar: string, socketId: string): Result<Session> {
    if (this.seatsLeft <= 0) return fail('ROOM_FULL');
    const taken = this.takenAvatars();
    const m: Member = {
      id: newId(6), token: newId(24), nickname: this.uniqueName(nickname),
      // Lost a race for the performer: hand over a free one, it can be changed in the lobby.
      avatar: taken.includes(avatar) ? this.freeAvatar(taken) : avatar,
      isBot: false, ready: false, team: 0, socketId, awaySince: null, joinedAt: this.now(),
    };
    const replaced = this.phase === 'lobby' ? this.members.findLast((b) => b.isBot) : undefined;
    m.team = replaced?.team ?? this.shorterTeam();
    this.members = this.members.filter((x) => x !== replaced);
    this.members.splice(this.humans.length, 0, m);
    if (!this.hostId) this.hostId = m.id;
    this.emptySince = null;
    this.touch();
    if (this.phase === 'lobby') this.tidyLobby();
    this.broadcast();
    return { ok: true, value: { code: this.code, playerId: m.id, token: m.token } };
  }

  /** Give a returning player their seat back. The newest connection wins. */
  resume(playerId: string, token: string, socketId: string): Result<Session> {
    const m = this.member(playerId);
    if (!m || m.isBot || m.token !== token) return fail('BAD_SESSION');
    if (m.socketId && m.socketId !== socketId) {
      this.out.toSocket(m.socketId, 'room:closed', { reason: 'replaced' });
      this.out.drop(m.socketId);
    }
    m.socketId = socketId;
    m.awaySince = null;
    this.emptySince = null;
    const seat = this.seats.find((s) => s.player.id === playerId);
    if (seat) { seat.queue = []; seat.lastSeq = 0; seat.lastInput = NO_INPUT; seat.lastInputAt = this.now(); }
    if (!this.member(this.hostId)) this.hostId = m.id;
    this.touch();
    this.broadcast();
    return { ok: true, value: { code: this.code, playerId, token } };
  }

  disconnect(playerId: string, socketId: string): void {
    const m = this.member(playerId);
    if (!m || m.socketId !== socketId) return;
    m.socketId = null;
    m.awaySince = this.now();
    m.ready = false;
    if (!this.humans.some((h) => h.socketId)) this.emptySince = this.now();
    this.broadcast();
  }

  leave(playerId: string, reason: CloseReason = 'left'): Result {
    const m = this.member(playerId);
    if (!m || m.isBot) return fail('BAD_REQUEST');
    if (m.socketId) {
      this.out.toSocket(m.socketId, 'room:closed', { reason });
      this.out.drop(m.socketId);
    }
    this.members = this.members.filter((x) => x !== m);
    const seat = this.seats.findIndex((s) => s.player.id === playerId);
    // With bots allowed one finishes the match in their place, otherwise the performer bows out.
    if (seat >= 0 && this.inMatch && !this.settings.fillBots) this.sim?.removePlayer(seat);
    if (this.hostId === playerId) this.passHost();
    if (!this.humans.some((h) => h.socketId)) this.emptySince = this.now();
    if (this.phase === 'lobby') this.tidyLobby();
    this.touch();
    this.broadcast();
    return done;
  }

  private passHost(): void {
    const next = this.humans.filter((h) => h.socketId).sort((a, b) => a.joinedAt - b.joinedAt)[0] ?? this.humans[0];
    this.hostId = next?.id ?? '';
    if (next) this.out.toRoom('room:notice', { text: `${next.nickname} is the host now` });
  }

  private uniqueName(name: string): string {
    const used = new Set(this.members.map((m) => m.nickname.toLowerCase()));
    if (!used.has(name.toLowerCase())) return name;
    for (let i = 2; ; i++) {
      const tail = ` ${i}`;
      const next = [...name].slice(0, CONFIG.room.nicknameMax - tail.length).join('') + tail;
      if (!used.has(next.toLowerCase())) return next;
    }
  }

  private freeAvatar(taken: string[]): string {
    return this.rng.pick(CHARACTERS.filter((c) => !taken.includes(c.id))).id;
  }

  private shorterTeam(): TeamId {
    const [a, b] = teamSizes(this.members.map((m) => m.team));
    return b < a ? 1 : 0;
  }

  /** Bots fill every empty slot, step aside for people and never share a look with them. */
  private tidyLobby(): void {
    const want = this.settings.fillBots ? Math.max(0, this.settings.playerCount - this.humans.length) : 0;
    let bots = this.members.filter((m) => m.isBot);
    if (bots.length > want) {
      const cut = new Set(bots.slice(want));
      this.members = this.members.filter((m) => !cut.has(m));
      bots = bots.slice(0, want);
    }
    const taken = this.takenAvatars();
    for (const b of bots) {
      if (taken.includes(b.avatar)) b.avatar = this.freeAvatar([...taken, ...bots.map((x) => x.avatar)]);
      taken.push(b.avatar);
    }
    for (let i = bots.length; i < want; i++) {
      const names = this.members.map((m) => m.nickname);
      const avatar = this.freeAvatar(taken);
      taken.push(avatar);
      this.members.push({
        id: `bot-${newId(4)}`, token: '', nickname: this.rng.pick(BOT_NAMES.filter((n) => !names.includes(n))), avatar,
        isBot: true, ready: true, team: this.shorterTeam(), socketId: null, awaySince: null, joinedAt: this.now(),
      });
    }
    this.evenTeams(null);
  }

  /** Move people across until neither team is over its limit. Bots move first, `keep` never moves. */
  private evenTeams(keep: string | null): void {
    const [, most] = teamSplit(this.settings.playerCount);
    for (const team of [0, 1] as const) {
      for (;;) {
        const side = this.members.filter((m) => m.team === team);
        if (side.length <= most) break;
        const mover = side.findLast((m) => m.isBot && m.id !== keep) ?? side.findLast((m) => m.id !== keep);
        if (!mover) break;
        mover.team = (1 - team) as TeamId;
      }
    }
  }

  // --- Lobby --------------------------------------------------------------

  setReady(playerId: string, ready: boolean): Result {
    const m = this.member(playerId);
    if (!m || this.phase !== 'lobby') return fail('WRONG_PHASE');
    m.ready = ready;
    this.touch();
    this.broadcast();
    return done;
  }

  setAvatar(playerId: string, avatar: string): Result {
    const m = this.member(playerId);
    if (!m || this.phase !== 'lobby') return fail('WRONG_PHASE');
    if (this.humans.some((h) => h !== m && h.avatar === avatar)) return fail('AVATAR_TAKEN');
    m.avatar = avatar;
    this.tidyLobby();
    this.touch();
    this.broadcast();
    return done;
  }

  private hostOnly(playerId: string, ...phases: RoomPhase[]): ErrorCode | null {
    if (playerId !== this.hostId) return 'NOT_HOST';
    return phases.includes(this.phase) ? null : 'WRONG_PHASE';
  }

  updateSettings(playerId: string, patch: Partial<GameSettings>): Result {
    const err = this.hostOnly(playerId, 'lobby');
    if (err) return fail(err);
    if (patch.playerCount && patch.playerCount < this.humans.length) return fail('TOO_MANY_PLAYERS');
    this.settings = { ...this.settings, ...patch };
    this.tidyLobby();
    this.touch();
    this.broadcast();
    return done;
  }

  assignTeam(playerId: string, targetId: string, team: TeamId): Result {
    const err = this.hostOnly(playerId, 'lobby');
    if (err) return fail(err);
    const m = this.member(targetId);
    if (!m) return fail('BAD_REQUEST');
    m.team = team;
    this.evenTeams(m.id);
    this.touch();
    this.broadcast();
    return done;
  }

  shuffle(playerId: string): Result {
    const err = this.hostOnly(playerId, 'lobby', 'matchResults');
    if (err) return fail(err);
    if (this.phase === 'matchResults') this.tidyLobby();
    const teams = shuffleTeams(this.members.map((m) => m.id), this.rng);
    for (const m of this.members) m.team = teams[m.id]!;
    this.touch();
    this.broadcast();
    return done;
  }

  kick(playerId: string, targetId: string): Result {
    const err = this.hostOnly(playerId, 'lobby', 'matchResults');
    if (err) return fail(err);
    if (targetId === playerId) return fail('BAD_REQUEST');
    return this.leave(targetId, 'kicked');
  }

  private startBlocker(): string | null {
    const missing = this.settings.playerCount - this.humans.length;
    if (missing > 0 && !this.settings.fillBots) {
      return `Waiting for ${missing} more ${missing === 1 ? 'performer' : 'performers'}. You can also turn bots on.`;
    }
    const waiting = this.humans.filter((h) => h.id !== this.hostId && !h.ready);
    if (waiting.length === 1) return `Waiting for ${waiting[0]!.nickname} to get ready`;
    if (waiting.length > 1) return `Waiting for ${waiting.length} performers to get ready`;
    return null;
  }

  // --- Match --------------------------------------------------------------

  /** From the lobby everyone must be ready. From the results card this is the rematch button. */
  start(playerId: string): Result {
    const err = this.hostOnly(playerId, 'lobby', 'matchResults');
    if (err) return fail(err);
    this.tidyLobby();
    if (this.phase === 'lobby' && this.startBlocker()) return fail('NOT_READY');
    if (this.members.length !== this.settings.playerCount) return fail('NOT_READY');
    if (this.settings.competition === 'team' && !teamsAreValid(this.members.map((m) => m.team))) return fail('NOT_READY');

    const players = this.members.map(({ id, nickname, avatar, isBot, team }) => ({ id, nickname, avatar, isBot, team }));
    this.match = new MatchTracker({ ...this.settings }, players);
    this.seats = players.map((player, i) => ({
      player, queue: [], lastSeq: 0, lastInput: NO_INPUT, lastInputAt: 0, backlog: 0,
      brain: new BotBrain(i, this.settings.botLevel, new Rng(randomSeed())),
    }));
    for (const m of this.members) if (!m.isBot) m.ready = false;
    this.touch();
    this.startRound(null);
    return done;
  }

  /** `tied` starts a sudden-death decider between those sides instead of a full round. */
  private startRound(tied: string[] | null): void {
    const match = this.match!;
    this.tiebreak = tied !== null;
    if (!tied) match.round++;
    this.sim = new Simulation(match.settings, match.players, randomSeed());
    for (const s of this.seats) { s.queue = []; s.lastInput = NO_INPUT; s.lastInputAt = this.now(); }
    match.players.forEach((p, i) => {
      if (!this.member(p.id) && !this.settings.fillBots) this.sim!.removePlayer(i);
    });
    this.results = null;
    if (tied) {
      this.sim.beginSuddenDeath(tied);
      this.setPhase('suddenDeath', null);
    } else this.setPhase('countdown', this.now() + CONFIG.flow.countdownMs);
    this.out.toRoom('game:setup', this.setup()!);
    this.sendSnapshot(false);
    this.broadcast();
  }

  setup(): RoundSetup | null {
    if (!this.match || !this.sim) return null;
    return {
      round: this.match.round, stageRadius: this.sim.stageRadius, settings: this.match.settings,
      players: this.match.players.map((p) => ({ ...p })), teamMultipliers: this.sim.multipliers,
    };
  }

  /** What a newcomer needs to draw the stage right away. */
  view(): Pick<Seated, 'room' | 'setup' | 'snapshot'> {
    return { room: this.state(), setup: this.setup(), snapshot: this.sim?.snapshot(this.now()) ?? null };
  }

  /** Host skips the wait on a round card. */
  next(playerId: string): Result {
    const err = this.hostOnly(playerId, 'roundResults');
    if (err) return fail(err);
    this.touch();
    this.afterRound();
    return done;
  }

  toLobby(playerId: string): Result {
    const err = this.hostOnly(playerId, 'matchResults', 'roundResults');
    if (err) return fail(err);
    this.match = null;
    this.sim = null;
    this.seats = [];
    this.results = null;
    this.setPhase('lobby', null);
    const cutoff = this.now() - CONFIG.room.lobbyReconnectMs;
    this.members = this.members.filter((m) => m.isBot || m.awaySince === null || m.awaySince > cutoff);
    if (!this.member(this.hostId)) this.passHost();
    this.tidyLobby();
    this.touch();
    this.broadcast();
    return done;
  }

  input(playerId: string, input: PlayerInput): void {
    if (this.phase !== 'playing' && this.phase !== 'suddenDeath' && this.phase !== 'countdown') return;
    const seat = this.seats.find((s) => s.player.id === playerId);
    // Old and repeated sequence numbers are ignored, so replaying a packet does nothing.
    if (!seat || input.seq <= seat.lastSeq) return;
    seat.lastSeq = input.seq;
    seat.queue.push(input);
    seat.lastInputAt = this.now();
    while (seat.queue.length > CONFIG.net.maxQueuedInputs) this.skipInput(seat);
  }

  /** Drop one waiting input, choosing one that repeats its neighbour so no press or release is lost. */
  private skipInput(seat: Seat): void {
    const { queue } = seat;
    const spare = queue.findIndex((q, i) => q.go === (queue[i - 1] ?? seat.lastInput).go);
    queue.splice(Math.max(0, spare), 1);
  }

  /** Called once per simulation tick by the manager. */
  tick(): void {
    const now = this.now();
    this.ticks++;
    this.checkAway(now);
    switch (this.phase) {
      case 'countdown':
        if (this.ticks % 6 === 0) this.sendSnapshot(true);
        if (now >= this.phaseEndsAt!) {
          this.sim!.start();
          for (const s of this.seats) s.lastInputAt = Math.max(s.lastInputAt, now);
          this.setPhase('playing', null);
          this.broadcast();
        }
        break;
      case 'playing':
      case 'suddenDeath':
        this.play(now);
        break;
      case 'curtain':
        if (now >= this.phaseEndsAt!) this.showResults();
        break;
      case 'roundResults':
        if (now >= this.phaseEndsAt!) this.afterRound();
        break;
      default:
    }
  }

  private play(now: number): void {
    const sim = this.sim!;
    this.seats.forEach((seat, i) => sim.setInput(i, this.inputFor(seat, sim, now)));
    const events = sim.step();
    if (events.length) this.out.toRoom('game:events', { t: Math.round(now), ev: events });
    if (this.ticks % (CONFIG.net.tickRate / CONFIG.net.snapshotRate) === 0) this.sendSnapshot(true);
    if (sim.phase === 'suddenDeath' && this.phase === 'playing') {
      this.setPhase('suddenDeath', null);
      this.broadcast();
    }
    if (sim.phase === 'over') {
      this.sendSnapshot(false);
      this.setPhase('curtain', now + CONFIG.flow.curtainMs);
      this.broadcast();
    }
  }

  /** Exactly one input per tick, however many arrive, so nobody can run faster than the clock. */
  private inputFor(seat: Seat, sim: Simulation, now: number): PlayerInput {
    const m = this.member(seat.player.id);
    // Devices send input every tick while playing, so silence means a dropped link or a locked phone.
    const silent = now - seat.lastInputAt >= CONFIG.room.standInAfterMs;
    const away = !m || m.isBot || (silent && seat.queue.length === 0 && this.settings.fillBots);
    if (away) return { seq: seat.lastInput.seq, ...seat.brain.think(sim, TICK_MS) };
    // A device whose clock runs fast leaves inputs waiting. Trim them or its actions land later and later.
    seat.backlog = seat.queue.length > 1 ? seat.backlog + 1 : 0;
    if (seat.backlog > CONFIG.net.tickRate) { this.skipInput(seat); seat.backlog = 0; }
    const fresh = seat.queue.shift();
    if (fresh) { seat.lastInput = fresh; return fresh; }
    const stale = m.awaySince !== null || now - seat.lastInputAt > CONFIG.net.inputHoldMs;
    return stale ? { ...NO_INPUT, seq: seat.lastInput.seq } : seat.lastInput;
  }

  private showResults(): void {
    const match = this.match!;
    const sim = this.sim!;
    if (this.tiebreak) { this.finishMatch(sim.winner!, true); return; }
    const card = match.recordRound(sim);
    if (match.settings.rounds === 1) { this.finishMatch(sim.winner!, sim.bySuddenDeath); return; }
    this.results = card;
    this.setPhase('roundResults', this.now() + CONFIG.flow.roundResultsMs);
    this.broadcast();
  }

  private afterRound(): void {
    const standing = this.match!.standing();
    if (standing === null) this.startRound(null);
    else if (standing.length === 1) this.finishMatch(standing[0]!, false);
    else this.startRound(standing);
  }

  private finishMatch(winner: string, bySudden: boolean): void {
    this.results = this.match!.finalCard(winner, bySudden, this.sim!.multipliers);
    this.setPhase('matchResults', null);
    this.touch();
    this.broadcast();
  }

  // --- Upkeep -------------------------------------------------------------

  private checkAway(now: number): void {
    const host = this.member(this.hostId);
    if (host?.awaySince != null && now - host.awaySince >= CONFIG.room.hostGraceMs && this.humans.some((h) => h.socketId)) {
      this.passHost();
      this.broadcast();
    }
    if (this.phase !== 'lobby') return;
    const expired = this.humans.filter((h) => h.awaySince !== null && now - h.awaySince >= CONFIG.room.lobbyReconnectMs);
    // An empty room is the manager's business, so whoever returns first still finds their seat.
    if (expired.length && this.humans.some((h) => h.socketId)) for (const m of expired) this.leave(m.id);
  }

  /** Whether the manager should throw this room away. */
  isDead(now: number): boolean {
    if (this.humans.length === 0) return true;
    if (this.emptySince !== null && now - this.emptySince >= CONFIG.room.abandonedMs) return true;
    const waiting = this.phase === 'lobby' || this.phase === 'matchResults';
    return waiting && now - this.lastActivity >= CONFIG.room.idleMs;
  }

  close(): void {
    this.out.toRoom('room:closed', { reason: 'expired' });
    for (const m of this.members) if (m.socketId) this.out.drop(m.socketId);
  }

  private touch(): void { this.lastActivity = this.now(); }
  private setPhase(p: RoomPhase, endsAt: number | null): void { this.phase = p; this.phaseEndsAt = endsAt; }

  private sendSnapshot(lossy: boolean): void {
    const snap = this.sim!.snapshot(this.now());
    if (lossy) this.out.toRoomLossy('game:snapshot', snap);
    else this.out.toRoom('game:snapshot', snap);
  }

  private broadcast(): void { this.out.toRoom('room:state', this.state()); }

  state(): RoomState {
    const seated = new Set(this.match?.players.map((p) => p.id));
    return {
      code: this.code,
      phase: this.phase,
      settings: this.settings,
      members: this.members.map((m) => ({
        id: m.id, nickname: m.nickname, avatar: m.avatar, isBot: m.isBot, isHost: m.id === this.hostId,
        ready: m.isBot || m.ready || (m.id === this.hostId && m.socketId !== null),
        connected: m.isBot || m.socketId !== null, team: m.team, inMatch: seated.has(m.id),
      })),
      round: this.match?.round ?? 0,
      phaseEndsAt: this.phaseEndsAt,
      roundWins: Object.fromEntries(this.match?.roundWins ?? []),
      results: this.results,
      startBlocker: this.phase === 'lobby' ? this.startBlocker() : null,
    };
  }
}
