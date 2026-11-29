import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const h = vi.hoisted(() => ({ results: [] as unknown[][] }));

// Every select chain resolves to the next queued result, wherever it ends.
const chain = (): unknown => {
  const node: Record<string, unknown> = {};
  for (const step of ['from', 'where', 'limit']) node[step] = () => node;
  node.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
    Promise.resolve(h.results.shift() ?? []).then(ok, bad);
  return node;
};
vi.mock('@/lib/db', () => ({ db: { select: () => chain() } }));

import type { AccountTruthFinding } from './account-truth';
import {
  checkPresenceRows,
  type PresenceTruthRow,
  presenceRowFindings,
} from './presence-truth';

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

  it('flags a platform with no brand icon, once', () => {
    const findings = presenceRowFindings(
      [row({ platform: 'mystery_store' }), row({ platform: 'mystery_store' })],
      'Tim White'
    );
    expect(findings.map(f => [f.key, f.evidence])).toEqual([
      ['dogfood-presence-icon-missing', { platforms: ['mystery_store'] }],
    ]);
  });

  it('passes platforms whose monogram is by design, and the new icons', () => {
    const findings = presenceRowFindings(
      [
        'audius',
        'kkbox',
        'seven_digital',
        'amazon',
        'shazam',
        'songkick',
        'jovie',
      ].map(platform => row({ platform })),
      'Tim White'
    );
    expect(findings).toEqual([]);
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

describe('checkPresenceRows', () => {
  it('labels rows the way the Presence page does and reports them', async () => {
    h.results = [
      [{ displayName: 'Tim White' }],
      [
        {
          kind: 'dsp',
          platform: 'deezer',
          displayName: null,
          handle: null,
          url: 'https://example.invalid/artist/1',
          externalId: '1',
        },
        {
          kind: 'dsp',
          platform: 'mystery_store',
          displayName: 'Tim White',
          handle: 'Tim White',
          url: 'https://example.invalid/timwhite',
          externalId: null,
        },
        {
          kind: 'dsp',
          platform: 'genius',
          displayName: null,
          handle: null,
          url: 'https://example.invalid/artists/Tim-white',
          externalId: null,
        },
      ],
      [
        {
          providerId: 'deezer',
          externalArtistId: '1',
          externalArtistUrl: null,
          externalArtistName: 'Tim Whyte',
        },
      ],
    ];
    const findings: AccountTruthFinding[] = [];
    await checkPresenceRows('profile-1', findings);
    expect(findings.map(f => [f.key, f.evidence])).toEqual([
      ['dogfood-presence-icon-missing', { platforms: ['mystery_store'] }],
      [
        'dogfood-presence-name-mismatch',
        { matches: [{ platform: 'deezer', name: 'Tim Whyte' }] },
      ],
    ]);
  });

  it('reports a nameless row when the profile has no display name', async () => {
    h.results = [
      [],
      [
        {
          kind: 'dsp',
          platform: 'mystery_store',
          displayName: null,
          handle: null,
          url: 'https://example.invalid/x',
          externalId: null,
        },
      ],
      [],
    ];
    const findings: AccountTruthFinding[] = [];
    await checkPresenceRows('profile-1', findings);
    expect(findings.map(f => f.key)).toContain('dogfood-presence-nameless');
  });
});
