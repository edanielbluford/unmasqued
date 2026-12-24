import { describe, expect, it } from 'vitest';
import { RateLimiter } from './rate-limiter.js';

describe('RateLimiter', () => {
  it('allows the limit, then says how long to wait', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 60_000, () => now);

    expect(limiter.hit('a')).toBe(0);
    expect(limiter.hit('a')).toBe(0);
    now = 15_000;
    expect(limiter.hit('a')).toBe(45);
    expect(limiter.hit('b')).toBe(0);
  });

  it('starts a new window once the old one has passed', () => {
    let now = 0;
    const limiter = new RateLimiter(1, 1_000, () => now);

    expect(limiter.hit('a')).toBe(0);
    expect(limiter.hit('a')).toBe(1);
    now = 1_000;
    expect(limiter.hit('a')).toBe(0);
  });
});
