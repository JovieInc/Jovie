import { describe, expect, it } from 'vitest';
import { FEED_TIMEOUT_MS } from '../stage-collect-feed.mjs';

describe('stage feed collector budget', () => {
  it('allows a 60s budget for large summer-stage NDJSON feeds (JOV-16952)', () => {
    expect(FEED_TIMEOUT_MS).toBe(60_000);
  });
});
