/** Token bucket: `burst` actions at once, refilled at `perSecond`. */
export class TokenBucket {
  private tokens: number;
  private updated: number;

  constructor(
    private readonly burst: number,
    private readonly perSecond: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = burst;
    this.updated = now();
  }

  take(cost = 1): boolean {
    const time = this.now();
    this.tokens = Math.min(
      this.burst,
      this.tokens + ((time - this.updated) / 1000) * this.perSecond,
    );
    this.updated = time;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

/** Sliding-window counter keyed by string, used for login and per-account limits. */
export class WindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((time) => time > cutoff);
    if (recent.length > 0) this.hits.set(key, recent);
    else this.hits.delete(key);
    return recent;
  }

  blocked(key: string): boolean {
    return this.recent(key).length >= this.limit;
  }

  hit(key: string): void {
    const recent = this.recent(key);
    recent.push(this.now());
    this.hits.set(key, recent);
    if (this.hits.size > 20_000) this.sweep();
  }

  /** Records the attempt and reports whether it was allowed. */
  allow(key: string): boolean {
    if (this.blocked(key)) return false;
    this.hit(key);
    return true;
  }

  clear(key: string): void {
    this.hits.delete(key);
  }

  private sweep(): void {
    for (const key of [...this.hits.keys()]) this.recent(key);
  }
}
