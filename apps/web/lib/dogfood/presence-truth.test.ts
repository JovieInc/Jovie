import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));

import { type PresenceTruthRow, presenceRowFindings } from './presence-truth';

const row = (overrides: Partial<PresenceTruthRow>): PresenceTruthRow => ({
  platform: 'beatport',
  kind: 'dsp',
  label: 'Tim White',
  handle: null,
  url: 'https://example.invalid/artist/1',
  providerName: 'Tim White',
  ...overrides,
});

describe('presenceRowFindings', () => {
  it('passes rows that show the artist, a real handle and a brand icon', () => {
    const findings = presenceRowFindings(
      [
        row({}),
        row({ platform: 'genius', label: 'Genius', providerName: null }),
        row({
          platform: 'netease',
          handle: '@artist',
          url: 'https://music.163.invalid/#/artist?id=12345',
        }),
        row({ platform: 'spotify', handle: 'timwhite' }),
      ],
      'Tim White'
    );
    expect(findings).toEqual([]);
  });

  it('flags a row whose title is only the platform name', () => {
    const findings = presenceRowFindings(
      [row({ platform: 'genius', label: 'Genius', providerName: null })],
      ''
    );
    expect(findings.map(f => f.key)).toEqual(['dogfood-presence-nameless']);
    expect(findings[0]?.evidence).toEqual({ platforms: ['genius'] });
  });

  it('flags a platform with no brand icon', () => {
    const findings = presenceRowFindings(
      [row({ platform: 'audius' })],
      'Tim White'
    );
    expect(findings.map(f => f.key)).toEqual(['dogfood-presence-icon-missing']);
  });

  it('flags a social row whose handle is a route word', () => {
    const findings = presenceRowFindings(
      [row({ platform: 'instagram', kind: 'social', handle: 'profile' })],
      'Tim White'
    );
    expect(findings.map(f => f.key)).toEqual(['dogfood-presence-route-handle']);
  });

  it('flags a DSP match that carries another artist name', () => {
    const findings = presenceRowFindings(
      [
        row({
          platform: 'deezer',
          label: 'Tim Whyte',
          providerName: 'Tim Whyte',
        }),
        row({ platform: 'spotify', providerName: 'TIM WHITE' }),
      ],
      'Tim White'
    );
    expect(findings.map(f => f.key)).toEqual([
      'dogfood-presence-name-mismatch',
    ]);
    expect(findings[0]?.evidence).toEqual({
      matches: [{ platform: 'deezer', name: 'Tim Whyte' }],
    });
  });
});
