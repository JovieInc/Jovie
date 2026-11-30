import { describe, expect, it } from 'vitest';
import { buildWelcomeMessage } from '@/lib/services/onboarding/welcome-message';

describe('buildWelcomeMessage', () => {
  it('carries the saved goal into one private action on actual selected work', () => {
    const message = buildWelcomeMessage({
      displayName: 'Test Artist',
      outcome: 'Bring listeners to my new single',
      release: { id: 'owned-release', title: 'New Light' },
    });

    expect(message).toContain('Bring listeners to my new single');
    expect(message).toContain('New Light');
    expect(message).toContain(
      '[Draft a promotion](/app/library?promotion=owned-release)'
    );
    expect(message).toContain('private');
    expect(message).not.toContain('career highlights');
    expect(message).not.toContain('What would you like to work on first?');
    expect(message).not.toMatch(/is live|published|ready to share/i);
    expect(message.match(/\]\(/g)).toHaveLength(1);
  });

  it('asks for source choice when several releases are eligible', () => {
    const message = buildWelcomeMessage({
      displayName: 'Artist',
      hasMultipleReleases: true,
    });
    expect(message).toContain(
      '[Choose a release to promote](/app/library?preset=releases)'
    );
    expect(message).toContain('Draft Private Promotion');
    expect(message).not.toContain('?promotion=');
    expect(message.match(/\]\(/g)).toHaveLength(1);
  });

  it('offers the real Work surface when there is no usable release', () => {
    const message = buildWelcomeMessage({
      displayName: '',
      outcome: 'Build a readership for my essays',
      release: null,
    });

    expect(message).toContain('Build a readership for my essays');
    expect(message).toContain('[Open your work](/app/library)');
    expect(message).toContain('saved conversation');
    expect(message).not.toContain('?promotion=');
    expect(message).not.toContain('0 tracks');
    expect(message).not.toContain('Spotify');
  });

  it('keeps source titles and goals as text instead of new markdown actions', () => {
    const message = buildWelcomeMessage({
      displayName: '[Name](https://example.com)',
      outcome: '[Click](https://example.com)\n# Promote',
      release: { id: 'owned-release', title: '[Title](https://example.com)' },
    });

    expect(message).not.toContain('[Click](https://example.com)');
    expect(message).not.toContain('[Title](https://example.com)');
    expect(message).not.toContain('\n# Promote');
    expect(message).toContain(
      '[Draft a promotion](/app/library?promotion=owned-release)'
    );
  });
});
