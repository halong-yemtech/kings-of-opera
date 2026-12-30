/** One button: the space bar, or anywhere on a touch screen. */
class Controls {
  private held = false;
  /** When the latest press came in, until it has been read. */
  private pressedAt = -Infinity;
  /** What the game was told last. */
  private told = false;
  /** Only swallow the space bar while a match is being played. */
  enabled = false;

  constructor() {
    addEventListener('keydown', (e) => {
      if (!this.enabled || e.code !== 'Space' || e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      if (!e.repeat) this.press();
    });
    addEventListener('keyup', (e) => {
      if (e.code !== 'Space') return;
      // A focused button would otherwise be clicked when the key comes up.
      if (this.enabled) e.preventDefault();
      this.release();
    });
    addEventListener('blur', () => this.release());
  }

  press(): void { this.held = true; this.pressedAt = performance.now(); }
  release(): void { this.held = false; }

  /** Read once per tick. However short a tap is, it is seen, and always as a new press. */
  go(): boolean {
    const tapped = performance.now() - this.pressedAt < 160;
    if (tapped && this.told) return this.told = false;
    this.pressedAt = -Infinity;
    return this.told = this.held || tapped;
  }
}
export const controls = new Controls();
