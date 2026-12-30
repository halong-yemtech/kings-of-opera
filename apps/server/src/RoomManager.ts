import { randomInt } from 'node:crypto';
import { CONFIG, TICK_MS } from '@spotlight/shared';
import { Room, type RoomOutput } from './Room.ts';

/** Owns every room, drives them all from one clock and clears out the dead ones. */
export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private timer: NodeJS.Timeout | null = null;
  private nextTick = 0;
  private lastSweep = 0;

  constructor(private readonly outputFor: (code: string) => RoomOutput, private readonly now: () => number = Date.now) {}

  get size(): number { return this.rooms.size; }
  get(code: string): Room | undefined { return this.rooms.get(code); }

  create(): Room | null {
    if (this.rooms.size >= CONFIG.room.maxRooms) return null;
    let code: string;
    do code = this.randomCode(); while (this.rooms.has(code));
    const room = new Room(code, this.outputFor(code), this.now);
    this.rooms.set(code, room);
    return room;
  }

  private randomCode(): string {
    const { codeAlphabet: abc, codeLength } = CONFIG.room;
    return Array.from({ length: codeLength }, () => abc[randomInt(abc.length)]).join('');
  }

  /** Step every room once. A fault in one room closes that room and no other. */
  tickAll(): void {
    const now = this.now();
    for (const room of this.rooms.values()) {
      try { room.tick(); } catch (err) {
        console.error(`[room ${room.code}] closed after an error`, err);
        this.remove(room);
      }
    }
    if (now - this.lastSweep >= CONFIG.room.sweepIntervalMs) { this.lastSweep = now; this.sweep(); }
  }

  sweep(): void {
    const now = this.now();
    for (const room of this.rooms.values()) if (room.isDead(now)) this.remove(room);
  }

  private remove(room: Room): void {
    this.rooms.delete(room.code);
    try { room.close(); } catch (err) { console.error(`[room ${room.code}] close failed`, err); }
  }

  /** Aim each tick at an absolute time so timer jitter never adds up to drift. */
  start(): void {
    if (this.timer) return;
    this.nextTick = performance.now() + TICK_MS;
    const loop = (): void => {
      const t = performance.now();
      let steps = 0;
      while (this.nextTick <= t && steps < 5) { this.tickAll(); this.nextTick += TICK_MS; steps++; }
      // After a long stall carry on from now instead of racing to catch up.
      if (this.nextTick <= t) this.nextTick = t + TICK_MS;
      this.timer = setTimeout(loop, Math.max(0, this.nextTick - performance.now()));
    };
    this.timer = setTimeout(loop, TICK_MS);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
