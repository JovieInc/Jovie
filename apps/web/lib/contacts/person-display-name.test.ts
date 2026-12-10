import { describe, expect, it } from 'vitest';
import {
  formatHandleForDisplay,
  personDisplayName,
  UNKNOWN_PERSON_DISPLAY_NAME,
} from './person-display-name';

describe('personDisplayName', () => {
  it('prefers displayName, then handle, then email', () => {
    expect(
      personDisplayName({
        displayName: 'Ari Lane',
        email: 'ari@example.com',
        handle: 'ari',
      })
    ).toBe('Ari Lane');
    expect(
      personDisplayName({
        displayName: null,
        email: 'ari@example.com',
        handle: 'ari',
      })
    ).toBe('@ari');
    expect(
      personDisplayName({
        displayName: null,
        email: 'ari@example.com',
        handle: null,
      })
    ).toBe('ari@example.com');
  });

  it('shows a handle for a lead with only linktreeHandle', () => {
    expect(
      personDisplayName({
        displayName: null,
        email: null,
        handle: 'midnightcollective',
      })
    ).toBe('@midnightcollective');
  });

  it('shows @username for waitlist rows that only carry a social URL handle', () => {
    expect(
      personDisplayName({
        displayName: null,
        email: null,
        handle: 'https://instagram.com/northernlights',
      })
    ).toBe('@northernlights');
  });

  it('falls back when identity is fully missing', () => {
    expect(
      personDisplayName({ displayName: null, email: null, handle: null })
    ).toBe(UNKNOWN_PERSON_DISPLAY_NAME);
  });
});

describe('formatHandleForDisplay', () => {
  it('prefixes plain handles with @', () => {
    expect(formatHandleForDisplay('artist')).toBe('@artist');
    expect(formatHandleForDisplay('@artist')).toBe('@artist');
  });
});
