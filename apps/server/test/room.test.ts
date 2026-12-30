import { describe, expect, it } from 'vitest';
import { CONFIG, TICK_MS, teamSizes, type GameSettings, type RoomState } from '@spotlight/shared';
import { Room, type RoomOutput } from '../src/Room.ts';
import { RoomManager } from '../src/RoomManager.ts';

/** A room on a clock we control, recording everything it sends. */
function setup(patch: Partial<GameSettings> = {}) {
  let now = 1_000_000;
  const sent: { to: string; event: string; data: any }[] = [];
  const out: RoomOutput = {
    toRoom: (event, ...a) => { sent.push({ to: '*', event, data: structuredClone(a[0]) }); },
    toRoomLossy: (event, ...a) => { sent.push({ to: '*', event, data: a[0] }); },
    toSocket: (to, event, ...a) => { sent.push({ to, event, data: a[0] }); },
    drop: (id) => { sent.push({ to: id, event: 'drop', data: null }); },
  };
  const room = new Room('TESTAA', out, () => now, 7);
  const join = (name: string, avatar = 'dex') => {
    const r = room.join(name, avatar, `sock-${name}`);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };
  const advance = (ms: number) => { for (let t = 0; t < ms; t += TICK_MS) { now += TICK_MS; room.tick(); } };
  const host = join('Host', 'rosalba');
  expect(room.updateSettings(host.playerId, patch).ok).toBe(true);
  const state = (): RoomState => room.state();
  return { room, sent, join, advance, host, state, skip: (ms: number) => { now += ms; }, now: () => now };
}
const humans = (s: RoomState) => s.members.filter((m) => !m.isBot);
const bots = (s: RoomState) => s.members.filter((m) => m.isBot);

describe('lobby', () => {
  it('makes the creator host and fills empty slots with bots', () => {
    const t = setup({ playerCount: 6 });
    expect(humans(t.state())).toMatchObject([{ nickname: 'Host', isHost: true }]);
    expect(bots(t.state())).toHaveLength(5);
    expect(new Set(t.state().members.map((m) => m.avatar)).size).toBe(6);
  });

  it('swaps bots out for people and refuses anyone past capacity', () => {
    const t = setup({ playerCount: 3 });
    t.join('A', 'riff');
    t.join('B', 'bolt');
    expect(bots(t.state())).toHaveLength(0);
    expect(t.room.join('C', 'count', 'x')).toEqual({ ok: false, error: 'ROOM_FULL' });
    expect(t.room.updateSettings(t.host.playerId, { playerCount: 2 })).toEqual({ ok: false, error: 'TOO_MANY_PLAYERS' });
  });

  it('keeps names and performers unique', () => {
    const t = setup();
    const a = t.join('Host', 'rosalba');
    const m = t.state().members.find((x) => x.id === a.playerId)!;
    expect(m.nickname).toBe('Host 2');
    expect(m.avatar).not.toBe('rosalba');
    expect(t.room.setAvatar(a.playerId, 'rosalba')).toEqual({ ok: false, error: 'AVATAR_TAKEN' });
  });

  it('waits for everyone to be ready', () => {
    const t = setup({ playerCount: 2 });
    const a = t.join('A');
    expect(t.state().startBlocker).toContain('A');
    expect(t.room.start(t.host.playerId)).toEqual({ ok: false, error: 'NOT_READY' });
    t.room.setReady(a.playerId, true);
    expect(t.room.start(t.host.playerId).ok).toBe(true);
    expect(t.state().phase).toBe('countdown');
  });

  it('needs enough people when bots are off', () => {
    const t = setup({ playerCount: 2, fillBots: false });
    expect(t.room.start(t.host.playerId)).toEqual({ ok: false, error: 'NOT_READY' });
    expect(t.state().startBlocker).toContain('1 more');
  });

  it('lets only the host change settings, teams, people and the match', () => {
    const t = setup();
    const a = t.join('A').playerId;
    for (const r of [
      t.room.updateSettings(a, { mode: 'hold' }), t.room.shuffle(a), t.room.kick(a, t.host.playerId),
      t.room.assignTeam(a, a, 1), t.room.start(a),
    ]) expect(r).toEqual({ ok: false, error: 'NOT_HOST' });
  });

  it('removes a kicked player and voids their session', () => {
    const t = setup();
    const a = t.join('A');
    t.room.kick(t.host.playerId, a.playerId);
    expect(t.sent).toContainEqual({ to: 'sock-A', event: 'room:closed', data: { reason: 'kicked' } });
    expect(t.room.resume(a.playerId, a.token, 'new')).toEqual({ ok: false, error: 'BAD_SESSION' });
  });

  it.each([2, 3, 4, 6, 8] as const)('keeps teams legal for %i performers through every reassignment', (playerCount) => {
    const t = setup({ playerCount, competition: 'team' });
    for (const m of t.state().members) for (const team of [1, 0] as const) {
      expect(t.room.assignTeam(t.host.playerId, m.id, team).ok).toBe(true);
      const s = t.state();
      expect(s.members.find((x) => x.id === m.id)!.team).toBe(team);
      expect([...teamSizes(s.members.map((x) => x.team))].sort()).toEqual([Math.floor(playerCount / 2), Math.ceil(playerCount / 2)]);
    }
  });
});

describe('connection loss', () => {
  it('gives a returning player the same seat, once the token matches', () => {
    const t = setup();
    const a = t.join('A');
    t.room.disconnect(a.playerId, 'sock-A');
    expect(t.state().members.find((m) => m.id === a.playerId)!.connected).toBe(false);
    expect(t.room.resume(a.playerId, 'wrong', 's2').ok).toBe(false);
    expect(t.room.resume(a.playerId, a.token, 's2').ok).toBe(true);
    expect(t.state().members.find((m) => m.id === a.playerId)!.connected).toBe(true);
  });

  it('ignores a late disconnect from a connection that was already replaced', () => {
    const t = setup();
    const a = t.join('A');
    t.room.resume(a.playerId, a.token, 's2');
    t.room.disconnect(a.playerId, 'sock-A');
    expect(t.state().members.find((m) => m.id === a.playerId)!.connected).toBe(true);
  });

  it('hands the crown over after the grace period, not before', () => {
    const t = setup();
    const a = t.join('A');
    t.room.disconnect(t.host.playerId, 'sock-Host');
    t.advance(CONFIG.room.hostGraceMs - 500);
    expect(t.state().members.find((m) => m.isHost)!.id).toBe(t.host.playerId);
    t.advance(1000);
    expect(t.state().members.find((m) => m.isHost)!.id).toBe(a.playerId);
  });

  it('hands it over at once when the host leaves', () => {
    const t = setup();
    const a = t.join('A');
    t.room.leave(t.host.playerId);
    expect(t.state().members.find((m) => m.isHost)!.id).toBe(a.playerId);
  });

  it('has a bot stand in mid-match until the player returns', () => {
    const t = setup({ playerCount: 2 });
    const a = t.join('A');
    t.room.setReady(a.playerId, true);
    t.room.start(t.host.playerId);
    t.advance(CONFIG.flow.countdownMs + 100);
    const i = t.room.setup()!.players.findIndex((p) => p.id === a.playerId);
    const body = () => t.room.sim!.players[i]!.body;
    t.room.disconnect(a.playerId, 'sock-A');
    const before = { x: body().x, y: body().y };
    t.advance(CONFIG.room.standInAfterMs - 1000);
    expect(body().x).toBeCloseTo(before.x, 0);
    t.advance(3000);
    // A bot presses when its turn brings it round, so give it a few chances.
    let pressed = false;
    for (let n = 0; n < 200 && !pressed; n++) { t.advance(TICK_MS - 1); pressed = t.room.sim!.players[i]!.input.go; }
    expect(pressed).toBe(true);
    t.room.resume(a.playerId, a.token, 's2');
    t.advance(100);
    expect(t.room.sim!.players[i]!.input).toMatchObject({ go: false });
  });

  it('counts a room as dead only after everyone has been gone a while', () => {
    const t = setup();
    expect(t.room.isDead(t.now())).toBe(false);
    t.room.disconnect(t.host.playerId, 'sock-Host');
    expect(t.room.isDead(t.now())).toBe(false);
    t.skip(CONFIG.room.abandonedMs);
    expect(t.room.isDead(t.now())).toBe(true);
  });
});

describe('match flow', () => {
  const started = (patch: Partial<GameSettings>) => {
    const t = setup(patch);
    t.room.start(t.host.playerId);
    t.advance(CONFIG.flow.countdownMs + 50);
    expect(t.state().phase).toBe('playing');
    return t;
  };

  it('runs countdown, play, curtain and the final card', () => {
    const t = started({ durationSec: 30 });
    t.advance(CONFIG.flow.suddenDeathMaxMs + 40_000);
    const s = t.state();
    expect(s.phase).toBe('matchResults');
    expect(s.results!.ranking).toHaveLength(4);
    expect(s.results!.ranking[0]!.rank).toBe(1);
    expect(s.results!.winnerIds).toContain(s.results!.ranking[0]!.playerId);
  });

  it('plays best of 3 and ends with a majority', () => {
    const t = started({ durationSec: 30, rounds: 3, playerCount: 2 });
    const seen = new Set<number>();
    for (let i = 0; i < 500 && t.state().phase !== 'matchResults'; i++) { t.advance(1000); seen.add(t.state().round); }
    const s = t.state();
    expect(s.phase).toBe('matchResults');
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(Math.max(...Object.values(s.roundWins))).toBe(2);
  });

  it('starts a rematch from zero', () => {
    const t = started({ durationSec: 30 });
    t.advance(CONFIG.flow.suddenDeathMaxMs + 40_000);
    const first = t.room.sim;
    expect(t.room.start(t.host.playerId).ok).toBe(true);
    const s = t.state();
    expect(s).toMatchObject({ phase: 'countdown', round: 1, results: null });
    expect(Object.values(s.roundWins).every((n) => n === 0)).toBe(true);
    expect(t.room.sim).not.toBe(first);
    expect(t.room.sim!.players.every((p) => p.score === 0 && p.stats.captures === 0 && p.body.speedMs === 0)).toBe(true);
  });

  it('ignores settings changes once the match is running', () => {
    const t = started({});
    expect(t.room.updateSettings(t.host.playerId, { mode: 'hold' })).toEqual({ ok: false, error: 'WRONG_PHASE' });
  });

  it('runs at most one input per tick, however many arrive', () => {
    const t = started({ playerCount: 2, durationSec: 60 });
    const i = t.room.setup()!.players.findIndex((p) => p.id === t.host.playerId);
    const b = t.room.sim!.players[i]!.body;
    Object.assign(b, { x: -200, y: 0, vx: 0, vy: 0, fx: 1, fy: 0 });
    Object.assign(t.room.sim!.players[1 - i]!.body, { x: 0, y: 250 });
    let seq = 0;
    for (let k = 0; k < 15; k++) {
      for (let n = 0; n < 20; n++) t.room.input(t.host.playerId, { seq: ++seq, go: true });
      t.advance(TICK_MS - 1);
    }
    expect(b.x + 200).toBeGreaterThan(50);
    expect(b.x + 200).toBeLessThanOrEqual(CONFIG.player.maxSpeed * 0.5 + 10);
  });

  it('ignores repeated sequence numbers', () => {
    const t = started({ playerCount: 2 });
    const i = t.room.setup()!.players.findIndex((p) => p.id === t.host.playerId);
    t.room.input(t.host.playerId, { seq: 5, go: false });
    t.room.input(t.host.playerId, { seq: 5, go: true });
    t.room.input(t.host.playerId, { seq: 4, go: true });
    t.advance(150);
    expect(t.room.sim!.players[i]!.body.held).toBe(0);
  });

  it('never loses a tap or a second press when inputs pile up', () => {
    const t = started({ playerCount: 2 });
    const i = t.room.setup()!.players.findIndex((p) => p.id === t.host.playerId);
    let runs = 0;
    let before = 0;
    const watch = (): void => { t.advance(TICK_MS - 1); const { held } = t.room.sim!.players[i]!.body; if (held && !before) runs++; before = held; };
    [false, false, false, true, false, false, true, true].forEach((go, n) => t.room.input(t.host.playerId, { seq: n + 1, go }));
    for (let n = 0; n < 8; n++) watch();
    expect(runs).toBe(2);
  });

  it('seats someone who joined mid-match in the next one', () => {
    const t = started({ durationSec: 30 });
    const a = t.join('Late', 'count');
    expect(t.state().members.find((m) => m.id === a.playerId)!.inMatch).toBe(false);
    t.advance(CONFIG.flow.suddenDeathMaxMs + 40_000);
    t.room.start(t.host.playerId);
    expect(t.state().members.find((m) => m.id === a.playerId)!.inMatch).toBe(true);
    expect(t.room.setup()!.players).toHaveLength(4);
  });
});

describe('room manager', () => {
  const silent: RoomOutput = { toRoom() {}, toRoomLossy() {}, toSocket() {}, drop() {} };

  it('hands out unique six-character codes', () => {
    const m = new RoomManager(() => silent);
    const codes = Array.from({ length: 200 }, () => m.create()!.code);
    expect(new Set(codes).size).toBe(200);
    for (const c of codes) expect(c).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
  });

  it('sweeps abandoned rooms and leaves the others alone', () => {
    let now = 0;
    const m = new RoomManager(() => silent, () => now);
    const a = m.create()!;
    const b = m.create()!;
    const inA = a.join('A', 'dex', 's1');
    b.join('B', 'dex', 's2');
    if (inA.ok) a.disconnect(inA.value.playerId, 's1');
    now += CONFIG.room.abandonedMs;
    m.sweep();
    expect(m.get(a.code)).toBeUndefined();
    expect(m.get(b.code)).toBe(b);
  });

  it('closes only the room that fails', () => {
    const m = new RoomManager(() => silent);
    const bad = m.create()!;
    const good = m.create()!;
    bad.join('A', 'dex', 's1');
    good.join('B', 'dex', 's2');
    bad.tick = () => { throw new Error('test fault'); };
    const log = console.error;
    console.error = () => {};
    m.tickAll();
    console.error = log;
    expect(m.get(bad.code)).toBeUndefined();
    expect(m.get(good.code)).toBe(good);
  });
});
