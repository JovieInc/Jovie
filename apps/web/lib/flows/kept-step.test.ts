import { afterEach, describe, expect, it, vi } from 'vitest';
import { forgetStep, keepStep, keptStep } from './kept-step';

describe('kept step (JOV-18361)', () => {
  afterEach(() => vi.useRealTimers());

  it('brings the step back after a reload, then lets go of it', () => {
    keepStep('sign-in-code', { email: 'maya@example.com' }, 60_000);
    expect(keptStep('sign-in-code')).toEqual({ email: 'maya@example.com' });
    expect(keptStep('another-flow')).toBeNull();
    forgetStep('sign-in-code');
    expect(keptStep('sign-in-code')).toBeNull();
  });

  it('drops the step once what it waits for has expired', () => {
    vi.useFakeTimers();
    keepStep('sign-in-code', { email: 'maya@example.com' }, 60_000);
    vi.advanceTimersByTime(60_001);
    expect(keptStep('sign-in-code')).toBeNull();
  });

  it('works without storage and ignores what it did not write', () => {
    sessionStorage.setItem('jovie:kept-step:x', 'not json');
    expect(keptStep('x')).toBeNull();
    const blocked = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    expect(() => keepStep('x', { a: 'b' }, 1000)).not.toThrow();
    blocked.mockRestore();
  });
});
