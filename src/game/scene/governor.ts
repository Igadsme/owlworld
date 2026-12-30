/**
 * Lowers rendering resolution when frames run long and raises it when there is room. A raise that
 * immediately hurts is remembered, so the picture settles instead of pumping.
 */
export class ResolutionGovernor {
  scale = 1;
  private ceiling = 1;
  private samples: number[] = [];
  private calm = 0;
  private raisedRecently = false;
  private hitches = 0;

  constructor(
    private readonly min = 0.5,
    private readonly window = 30,
  ) {}

  /** Feeds one frame time in milliseconds. Returns true when the scale changed. */
  observe(frameMs: number, budgetMs: number): boolean {
    // A tab switch or a loading hitch says nothing about rendering cost. A run of them does: the
    // computer is that slow, and needs the lower resolution more than any other.
    this.hitches = frameMs > 400 ? this.hitches + 1 : 0;
    if (this.hitches > 0 && this.hitches < 4) return false;
    this.samples.push(frameMs);
    if (this.samples.length < (frameMs > 100 ? Math.min(this.window, 6) : this.window))
      return false;
    const sorted = this.samples.sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.samples = [];
    const before = this.scale;
    if (median > budgetMs * 1.18) {
      if (this.raisedRecently) this.ceiling = Math.max(this.min, this.scale - 0.1);
      this.scale = Math.max(this.min, this.scale - (median > budgetMs * 1.7 ? 0.2 : 0.1));
      this.calm = 0;
      this.raisedRecently = false;
    } else {
      this.calm += 1;
      if (this.calm >= 6 && this.scale < this.ceiling) {
        this.scale = Math.min(this.ceiling, this.scale + 0.1);
        this.calm = 0;
        this.raisedRecently = true;
      } else if (this.calm >= 3) this.raisedRecently = false;
    }
    return Math.abs(before - this.scale) > 1e-6;
  }

  reset(): void {
    this.scale = 1;
    this.ceiling = 1;
    this.samples = [];
    this.calm = 0;
  }
}

/** Decides which animation frames to draw so a frame limit holds without drifting. */
export class FrameLimiter {
  private due = 0;

  allow(now: number, limit: number): boolean {
    if (limit <= 0) return true;
    const interval = 1000 / limit;
    if (now < this.due - 1.5) return false;
    this.due = Math.max(this.due + interval, now - interval / 2 + 1);
    return true;
  }
}
