import { describe, expect, it } from 'vitest';

import { DEFAULT_START_MS, installDeterminism } from './determinism';

describe('deterministic time, randomness and identifiers', () => {
  it('freezes the clock, advances only forward, and restores', () => {
    // The clock under test is the virtual one; the identity of the real
    // constructor proves the patch and its restore without reading it.
    const realDate = Date;
    const clock = installDeterminism({ seed: 'unit' });
    try {
      const first = clock.now();
      expect(first).toBe(DEFAULT_START_MS);
      const patchedDate = Date;
      expect(patchedDate).not.toBe(realDate);
      expect(patchedDate.now()).toBe(first);
      expect(clock.advance(250)).toBe(first + 250);
      expect(clock.advanceTo(first)).toBe(first + 250);
      expect(clock.advanceTo(first + 900)).toBe(first + 900);
      expect(patchedDate.now()).toBe(first + 900);
      expect(new patchedDate().getTime()).toBe(first + 900);
      expect(clock.patched).toContain('Date');
      expect(clock.patched).toContain('Math.random');
      expect(clock.patched).toContain('crypto.randomUUID');
    } finally {
      clock.restore();
    }
    expect(Date).toBe(realDate);
  });

  it('produces the same sequence for the same seed and a different one otherwise', () => {
    const run = (seed: string) => {
      const clock = installDeterminism({ seed });
      try {
        return [clock.random(), clock.random(), clock.uuid(), clock.uuid()];
      } finally {
        clock.restore();
      }
    };
    expect(run('a')).toEqual(run('a'));
    expect(run('a')[0]).not.toBe(run('b')[0]);
  });

  it('mints RFC 4122 version 4 identifiers from the seed', () => {
    const clock = installDeterminism({ seed: 'uuid' });
    try {
      const value = clock.uuid();
      expect(value).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      );
      expect(clock.uuid()).not.toBe(value);
      expect(clock.randomBytes(8)).toHaveLength(8);
    } finally {
      clock.restore();
    }
  });

  it('rejects a negative advance', () => {
    const clock = installDeterminism({ seed: 'bounds' });
    try {
      expect(() => clock.advance(-1)).toThrow(/finite/);
      expect(() => clock.nextInt(0)).toThrow(/positive integer/);
    } finally {
      clock.restore();
    }
  });
});
