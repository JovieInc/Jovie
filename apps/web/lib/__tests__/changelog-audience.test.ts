import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEVELOPER_AUDIENCE_PATTERNS,
  isArtistCopy,
  isDeveloperOnlyCopy,
  normalizeChangelogAudience,
} from '../changelog-filter-rules';
import { parseChangelogDocument } from '../changelog-parser';
import {
  projectCustomerChangelogArchive,
  projectDeveloperChangelog,
} from '../customer-changelog';

const SCRIPT_FILTER_RULES_URL = pathToFileURL(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../scripts/lib/changelog-filter-rules.mjs'
  )
).href;

describe('changelog audience separation and parity', () => {
  it('keeps DEVELOPER_AUDIENCE_PATTERNS identical between TS and scripts/.mjs', async () => {
    const script = (await import(SCRIPT_FILTER_RULES_URL)) as {
      readonly DEVELOPER_AUDIENCE_PATTERNS: readonly RegExp[];
      readonly isDeveloperOnlyCopy: (entry: string) => boolean;
    };
    const serialize = (patterns: readonly RegExp[]) =>
      patterns.map(pattern => `${pattern.source}/${pattern.flags}`);

    expect(serialize(script.DEVELOPER_AUDIENCE_PATTERNS)).toEqual(
      serialize(DEVELOPER_AUDIENCE_PATTERNS)
    );
    expect(
      script.isDeveloperOnlyCopy('AI agents can discover Jovie tools.')
    ).toBe(isDeveloperOnlyCopy('AI agents can discover Jovie tools.'));
  });

  it('normalizes legacy public audience to artists and preserves developers', () => {
    expect(normalizeChangelogAudience('public')).toBe('artists');
    expect(normalizeChangelogAudience('artists')).toBe('artists');
    expect(normalizeChangelogAudience('developers')).toBe('developers');
    expect(normalizeChangelogAudience('internal')).toBeNull();
  });

  it('keeps developer/API copy out of artist copy while allowing artist copy', () => {
    expect(
      isArtistCopy('Play release previews right on a profile: Tap play.')
    ).toBe(true);
    expect(
      isArtistCopy(
        'Public tools listed for AI agents: Agent tools discover creator lookup.'
      )
    ).toBe(false);
    expect(
      isDeveloperOnlyCopy(
        'Public profile API returns stable platform IDs via OpenAPI.'
      )
    ).toBe(true);
  });

  it('routes receipted developer stories to projectDeveloperChangelog and excludes them from /changelog', () => {
    const sha = 'a'.repeat(40);
    const receipt = {
      schema: 'daily-changelog-receipt/v1',
      window: { key: '2026-12-09' },
      publicationHead: sha,
      sourceReceiptIds: [`JovieInc/Jovie#1@${sha}`, `JovieInc/Jovie#2@${sha}`],
      deployments: [{ sha, id: 'dpl_test123' }],
      runtimeEvidence: [{ passed: true, status: 200, sha256: 'b'.repeat(64) }],
      stories: [
        {
          id: 'artist-preview',
          entryId: 'customer-update:artist-preview',
          slug: 'update-artist-preview',
          aliases: [],
          section: 'Added',
          audience: 'artists',
          summary: 'Play previews inline: Tap play on any release.',
          sourceIds: [`JovieInc/Jovie#1@${sha}`],
          availability: { status: 'ga', prerequisites: [] },
        },
        {
          id: 'dev-api-fields',
          entryId: 'customer-update:dev-api-fields',
          slug: 'update-dev-api-fields',
          aliases: [],
          section: 'Added',
          audience: 'developers',
          summary:
            'Public profile API adds social links: OpenAPI v1 exposes social links.',
          sourceIds: [`JovieInc/Jovie#2@${sha}`],
          availability: { status: 'ga', prerequisites: [] },
        },
      ],
    };
    const markdown = [
      '## [2026-12-09]',
      '### Added',
      '- Play previews inline: Tap play on any release.',
      '- Public profile API adds social links: OpenAPI v1 exposes social links.',
      `<!-- daily-changelog-receipt/v1 ${JSON.stringify(receipt)} -->`,
    ].join('\n');

    const { sourceReleases } = parseChangelogDocument(markdown);
    const artistArchive = projectCustomerChangelogArchive(sourceReleases, {
      editorial: {},
    });
    const devEntries = projectDeveloperChangelog(sourceReleases, {
      editorial: {},
    });

    expect(artistArchive.entries.map(entry => entry.id)).toEqual([
      'customer-update:artist-preview',
    ]);
    expect(artistArchive.tombstones.map(item => item.id)).toEqual([
      'customer-update:dev-api-fields',
    ]);
    expect(devEntries.map(entry => entry.id)).toEqual([
      'customer-update:dev-api-fields',
    ]);
  });
});
