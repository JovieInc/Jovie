import { describe, expect, it } from 'vitest';
import { decision, parseAnswer, resolveAnswer } from './decision.fixture';

describe('setup placement contract', () => {
  const request = { ...decision, answer: 'profile' };
  it('accepts only exact answers in the frozen order', () => {
    expect(decision.options.map(({ id }) => id)).toEqual(['music', 'profile']);
    expect(parseAnswer(' MY PROFILE ')).toBe('profile');
    expect(parseAnswer('my')).toBeUndefined();
    expect(parseAnswer('music or profile')).toBeUndefined();
    expect(resolveAnswer(null, request)).toBe('accept');
    expect(resolveAnswer('profile', request)).toBe('replay');
    expect(resolveAnswer('music', request)).toBe('conflict');
  });
  it('refuses unauthorized, expired and invented choices', () => {
    expect(resolveAnswer('denied', request)).toBe('denied');
    expect(resolveAnswer(null, { ...request, scope: 'elsewhere' })).toBe(
      'denied'
    );
    expect(resolveAnswer('superseded', request)).toBe('stale');
    expect(resolveAnswer(null, { ...request, revision: 0 })).toBe('stale');
    expect(resolveAnswer(null, { ...request, answer: 'admin' })).toBe('stale');
  });
});
