import { describe, expect, it } from 'vitest';

import {
  createCassetteStore,
  keyForCassetteRequest,
  validateCassette,
} from './cassette';
import { cassetteKey } from './cassette-key';

const request = {
  method: 'GET',
  url: 'https://itunes.apple.com/lookup?isrc=USRC17607839&country=us&entity=song',
};

function cassette(overrides: Record<string, unknown> = {}) {
  return {
    schema: 'dsp-cassette/1',
    key: keyForCassetteRequest(request),
    request,
    response: {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body_encoding: 'json',
      body: { resultCount: 1, results: [{ trackId: 1440857781 }] },
    },
    meta: { provider: 'apple', probe_source: 'synthetic' },
    ...overrides,
  };
}

describe('cassette schema', () => {
  it('accepts a well-formed cassette', () => {
    const result = validateCassette(cassette());
    expect(result.problems).toEqual([]);
    expect(result.cassette?.key).toBe(keyForCassetteRequest(request));
  });

  it('rejects a key that does not match its own request', () => {
    const result = validateCassette(
      cassette({ key: cassetteKey({ url: 'https://itunes.apple.com/lookup' }) })
    );
    expect(result.cassette).toBeNull();
    expect(result.problems.join(' ')).toMatch(/key mismatch/);
  });

  it('refuses a recorded rate limit or outage', () => {
    const result = validateCassette(
      cassette({ response: { status: 429, body_encoding: 'json', body: {} } })
    );
    expect(result.problems.join(' ')).toMatch(/outages are simulated/);
  });

  it('rejects an oversized body', () => {
    const result = validateCassette(
      cassette({
        response: {
          status: 200,
          body_encoding: 'text',
          body: 'x'.repeat(300 * 1024),
        },
      })
    );
    expect(result.problems.join(' ')).toMatch(/exceeds/);
  });

  it('finds a cassette by key and refuses a conflicting duplicate', () => {
    const store = createCassetteStore([cassette() as never]);
    expect(store.size).toBe(1);
    expect(store.get(keyForCassetteRequest(request))).toBeTruthy();
    expect(store.has('v1:apple:sha256:nope')).toBe(false);
    expect(() =>
      createCassetteStore([
        cassette() as never,
        cassette({
          response: { status: 404, body_encoding: 'json', body: {} },
        }) as never,
      ])
    ).toThrow(/Duplicate cassette/);
  });
});
