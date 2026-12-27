import { describe, expect, it } from 'vitest';
import { buildWelcomeMessage } from '@/lib/services/onboarding/welcome-message';

describe('buildWelcomeMessage', () => {
  it('says what it found, then asks one question', () => {
    expect(
      buildWelcomeMessage({
        displayName: 'Night Ferry',
        releaseCount: 148,
        trackCount: 1243,
      })
    ).toBe(
      'Welcome to Jovie, Night Ferry. I found 1,243 of your tracks. What are you putting out next?'
    );
  });

  it.each([
    [0, 5, 'I found 5 of your releases.'],
    [0, 1, 'I found your release.'],
    [1, 1, 'I found your track.'],
  ])(
    'counts %i tracks and %i releases in plain words',
    (trackCount, releaseCount, line) => {
      expect(
        buildWelcomeMessage({ displayName: 'Ada', releaseCount, trackCount })
      ).toContain(line);
    }
  );

  it('never reports a zero, and greets without a name when there is none', () => {
    expect(
      buildWelcomeMessage({ displayName: ' ', releaseCount: 0, trackCount: 0 })
    ).toBe('Welcome to Jovie. What are you putting out next?');
  });
});
