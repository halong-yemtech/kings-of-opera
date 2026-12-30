/** Merges keyboard and touch into one stick and one dash button. */
class Controls {
  private keys = new Set<string>();
  private touch = { x: 0, y: 0 };
  private dashAt = -Infinity;
  /** Only swallow keys while a match is being played. */
  enabled = false;

  constructor() {
    addEventListener('keydown', (e) => {
      if (!this.enabled || e.target instanceof HTMLInputElement) return;
      if (!MOVES[e.code] && e.code !== 'Space') return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'Space') this.pressDash();
      else this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
  }

  setStick(x: number, y: number): void { this.touch = { x, y }; }
  pressDash(): void { this.dashAt = performance.now(); }
  release(): void { this.keys.clear(); this.touch = { x: 0, y: 0 }; }

  /** A press just before the cooldown ends still counts. */
  dashWaiting(): boolean { return performance.now() - this.dashAt < 160; }
  dashUsed(): void { this.dashAt = -Infinity; }

  stick(): { x: number; y: number } {
    let { x, y } = this.touch;
    for (const k of this.keys) { x += MOVES[k]![0]; y += MOVES[k]![1]; }
    const m = Math.hypot(x, y);
    return m > 1 ? { x: x / m, y: y / m } : { x, y };
  }
}
const MOVES: Record<string, [number, number] | undefined> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
export const controls = new Controls();
