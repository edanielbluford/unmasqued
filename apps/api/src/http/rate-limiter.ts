/**
 * Counts events per key in fixed windows, in memory. Enough for one API
 * process; several processes would each keep their own counts.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetsAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Records an attempt. Returns 0 when it is allowed, or the number of seconds
   * until the key may try again.
   */
  hit(key: string): number {
    const now = this.now();
    this.forgetExpired(now);
    const window = this.windows.get(key);
    if (window === undefined) {
      this.windows.set(key, { count: 1, resetsAt: now + this.windowMs });
      return 0;
    }
    if (window.count >= this.limit) {
      return Math.max(1, Math.ceil((window.resetsAt - now) / 1000));
    }
    window.count += 1;
    return 0;
  }

  private forgetExpired(now: number): void {
    // Maps iterate in insertion order and every window has the same length, so
    // the oldest windows come first.
    for (const [key, window] of this.windows) {
      if (window.resetsAt > now) break;
      this.windows.delete(key);
    }
  }
}
