import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEVELOPER_AUDIENCE_PATTERNS,
  INTERNAL_PATTERNS,
  isDeveloperOnlyCopy,
  isInternalEntry,
  VENDOR_NAMES,
} from '../changelog-filter-rules';
import {
  changelogAnchorId,
  changelogInlineText,
  changelogVersionLabel,
  parseChangelog,
  parseChangelogDocument,
  parseChangelogInline,
} from '../changelog-parser';

// The email/stamp pipeline keeps a plain-JS mirror of the filter rules at
// scripts/lib/changelog-filter-rules.mjs (the Next.js build must not reach
// outside apps/web, and plain Node cannot import TS, so neither side can
// import the other). These tests pin the two copies rule-for-rule.
const SCRIPT_FILTER_RULES_URL = pathToFileURL(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../scripts/lib/changelog-filter-rules.mjs'
  )
).href;

interface ScriptFilterRulesModule {
  readonly VENDOR_NAMES: readonly string[];
  readonly INTERNAL_PATTERNS: readonly RegExp[];
  readonly DEVELOPER_AUDIENCE_PATTERNS: readonly RegExp[];
  readonly isInternalEntry: (entry: string) => boolean;
  readonly isDeveloperOnlyCopy: (entry: string) => boolean;
}

function loadScriptFilterRules(): Promise<ScriptFilterRulesModule> {
  return import(SCRIPT_FILTER_RULES_URL);
}

function serializePatterns(patterns: readonly RegExp[]): string[] {
  return patterns.map(pattern => `${pattern.source}/${pattern.flags}`);
}

const BASIC_CHANGELOG = `# Changelog

## [2.0.0] - 2026-03-20

> Big update with new features and improvements.

### Added

- New dashboard widget
- [internal] Added migration for widget table

### Fixed

- Profile page loads faster
- [internal] Fixed N+1 query in profile loader

## [1.0.0] - 2026-03-17

> Initial launch.

### Added

- User profiles
- Smart links
`;

describe('parseChangelog', () => {
  it('keeps the scripts/.mjs filter rules identical to this copy', async () => {
    const script = await loadScriptFilterRules();
    expect([...script.VENDOR_NAMES]).toEqual([...VENDOR_NAMES]);
    expect(serializePatterns(script.INTERNAL_PATTERNS)).toEqual(
      serializePatterns(INTERNAL_PATTERNS)
    );
    expect(serializePatterns(script.DEVELOPER_AUDIENCE_PATTERNS)).toEqual(
      serializePatterns(DEVELOPER_AUDIENCE_PATTERNS)
    );
    expect(
      script.isDeveloperOnlyCopy('AI agents can discover Jovie tools.')
    ).toBe(isDeveloperOnlyCopy('AI agents can discover Jovie tools.'));
  });

  it('classifies the safety corpus identically in both languages', async () => {
    const script = await loadScriptFilterRules();
    const entries = [
      'Local waits for localhost:3100 while Chromium compiles the server.',
      'SwiftUI retries invalidAuthURL when no window is available.',
      'Ovie opens /hud with the kiosk token.',
      'The connector writes lib/connectors/enrichment and context_facts.',
      'SMS uses OUTBOUND_SMS_ENABLED to enable the provider.',
      'The merge queue reuses a worktree for its runner.',
      'Your profile keeps your privacy choices.',
      'Team admins can now manage subscription billing.',
      'Users can now revoke personal API tokens.',
      'Your agent can help plan a release.',
      'The conductor can preview a turbo mix.',
    ];
    const expected = [
      true,
      true,
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      false,
    ];
    expect(entries.map(isInternalEntry)).toEqual(expected);
    expect(entries.map(script.isInternalEntry)).toEqual(expected);
  });
  it.each([
    'Local waits for localhost:3100 while Chromium compiles the server.',
    'SwiftUI retries invalidAuthURL when no window is available.',
    'Ovie opens /hud with the kiosk token.',
    'The connector writes lib/connectors/enrichment and context_facts.',
    'SMS uses OUTBOUND_SMS_ENABLED to enable the provider.',
    'The merge queue reuses a worktree for its runner.',
  ])('filters operational bullets and summaries: %s', internal => {
    const releases = parseChangelog(
      `## [1.0.0] - 2026-03-20\n> ${internal}\n### Fixed\n- ${internal}\n- Your profile keeps your privacy choices.\n`
    );
    expect(releases).toHaveLength(1);
    expect(releases[0].summary).toBe('');
    expect(releases[0].sections.fixed).toEqual([
      'Your profile keeps your privacy choices.',
    ]);
  });
  it.each([
    'Merch confirmation actions use a neutral System B primary button surface.',
    'Infra train version bump for desktop release guard.',
    'VERSION: bumps train integration so desktop security ships with DMG handling.',
  ])(
    'filters implementation copy observed in the rendered timeline: %s',
    internal => {
      const releases = parseChangelog(
        `## [1.0.0] - 2026-03-20\n> ${internal}\n### Fixed\n- ${internal}\n- Your profile keeps your privacy choices.\n`
      );
      expect(releases[0].summary).toBe('');
      expect(releases[0].sections.fixed).toEqual([
        'Your profile keeps your privacy choices.',
      ]);
    }
  );
  it('parses releases with version and date', () => {
    const releases = parseChangelog(BASIC_CHANGELOG);
    expect(releases).toHaveLength(2);
    expect(releases[0].version).toBe('2.0.0');
    expect(releases[0].date).toBe('2026-03-20');
    expect(releases[1].version).toBe('1.0.0');
    expect(releases[1].date).toBe('2026-03-17');
  });

  it('captures summary blockquotes', () => {
    const releases = parseChangelog(BASIC_CHANGELOG);
    expect(releases[0].summary).toBe(
      'Big update with new features and improvements.'
    );
    expect(releases[1].summary).toBe('Initial launch.');
  });

  it('filters out [internal] entries', () => {
    const releases = parseChangelog(BASIC_CHANGELOG);
    expect(releases[0].sections.added).toEqual(['New dashboard widget']);
    expect(releases[0].sections.fixed).toEqual(['Profile page loads faster']);
  });

  it('does not include [internal] entries in any section', () => {
    const releases = parseChangelog(BASIC_CHANGELOG);
    for (const release of releases) {
      for (const entries of Object.values(release.sections)) {
        for (const entry of entries) {
          expect(entry).not.toMatch(/^\[internal\]/);
        }
      }
    }
  });

  it('hides releases where all entries are internal', () => {
    const md = `# Changelog

## [2.0.0] - 2026-03-20

> Internal only release.

### Fixed

- [internal] CI pipeline fix
- [internal] Migration cleanup

## [1.0.0] - 2026-03-17

### Added

- User profiles
`;
    const releases = parseChangelog(md);
    expect(releases).toHaveLength(1);
    expect(releases[0].version).toBe('1.0.0');
  });

  it('keeps empty source headings available for a truthful freshness notice', () => {
    const md = `# Changelog

## [2.0.0] - 2026-03-20

## [1.0.0] - 2026-03-17

### Added

- Public launch
`;

    const parsed = parseChangelogDocument(md);
    expect(parsed.releases.map(release => release.version)).toEqual(['1.0.0']);
    expect(parsed.sourceReleases.map(release => release.version)).toEqual([
      '2.0.0',
      '1.0.0',
    ]);
    expect(parsed.unpublishedReleases.map(release => release.version)).toEqual([
      '2.0.0',
    ]);
  });

  it('skips [Unreleased] section', () => {
    const md = `# Changelog

## [Unreleased]

### Added

- Upcoming feature

## [1.0.0] - 2026-03-17

### Added

- Launched
`;
    const releases = parseChangelog(md);
    expect(releases).toHaveLength(1);
    expect(releases[0].version).toBe('1.0.0');
  });

  it('handles release with no summary', () => {
    const md = `## [1.0.0] - 2026-03-17

### Added

- Feature one
`;
    const releases = parseChangelog(md);
    expect(releases[0].summary).toBe('');
    expect(releases[0].sections.added).toEqual(['Feature one']);
  });

  it('handles version without date', () => {
    const md = `## [1.0.0]

### Added

- Feature
`;
    const releases = parseChangelog(md);
    expect(releases[0].date).toBe('');
  });

  it('omits impossible calendar dates', () => {
    const releases = parseChangelog(`## [1.0.0] - 2026-99-99

### Fixed

- A safe fallback
`);
    expect(releases[0].date).toBe('');
  });

  it('returns empty array for empty input', () => {
    expect(parseChangelog('')).toEqual([]);
  });

  it('handles all five section types', () => {
    const md = `## [1.0.0] - 2026-01-01

### Featured

- Featured thing

### Added

- New thing

### Changed

- Updated thing

### Fixed

- Broken thing

### Removed

- Old thing
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.featured).toEqual(['Featured thing']);
    expect(releases[0].sections.added).toEqual(['New thing']);
    expect(releases[0].sections.changed).toEqual(['Updated thing']);
    expect(releases[0].sections.fixed).toEqual(['Broken thing']);
    expect(releases[0].sections.removed).toEqual(['Old thing']);
  });

  it('only captures the first blockquote as summary', () => {
    const md = `## [1.0.0] - 2026-01-01

> First summary line.

### Added

- Feature
`;
    const releases = parseChangelog(md);
    expect(releases[0].summary).toBe('First summary line.');
  });

  it('handles mixed public and internal entries in same section', () => {
    const md = `## [1.0.0] - 2026-01-01

### Added

- Public feature A
- [internal] Secret internal thing
- Public feature B
- [internal] Another internal thing
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.added).toEqual([
      'Public feature A',
      'Public feature B',
    ]);
  });

  it('auto-filters entries with vendor names', () => {
    const md = `## [1.0.0] - 2026-01-01

### Fixed

- Fixed sign-in page loading
- Fix auth not loading by reverting Clerk proxy from SDK
- Reduced Sentry error noise by filtering non-actionable errors
- Upgraded Biome 2.3.11 → 2.4.8
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.fixed).toEqual(['Fixed sign-in page loading']);
  });

  it('auto-filters entries with dev tooling keywords', () => {
    const md = `## [1.0.0] - 2026-01-01

### Added

- New dashboard feature
- Golden path E2E test coverage for onboarding
- Screenshot spec uses demo route
- Dev toolbar toggle for service worker
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.added).toEqual(['New dashboard feature']);
  });

  it('auto-filters entries with infrastructure patterns', () => {
    const md = `## [1.0.0] - 2026-01-01

### Fixed

- Improved page load speed
- OAuth login on staging redirecting to staging.jov.ie/__clerk
- Bump connection pool from 10 to 20
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.fixed).toEqual(['Improved page load speed']);
  });

  it('does not auto-filter legitimate user-facing entries', () => {
    const md = `## [1.0.0] - 2026-01-01

### Added

- New dashboard widget
- Spotify import shows real progress
- Your profile now shows your top 3 genres

### Fixed

- Tips now process correctly
- Sign-in page loads faster
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.added).toEqual([
      'New dashboard widget',
      'Spotify import shows real progress',
      'Your profile now shows your top 3 genres',
    ]);
    expect(releases[0].sections.fixed).toEqual([
      'Tips now process correctly',
      'Sign-in page loads faster',
    ]);
  });

  it('hides releases where all entries are auto-filtered', () => {
    const md = `## [2.0.0] - 2026-03-20

### Fixed

- Upgraded Biome 2.3.11 → 2.4.8
- Fix Clerk proxy on staging

## [1.0.0] - 2026-03-17

### Added

- User profiles
`;
    const releases = parseChangelog(md);
    expect(releases).toHaveLength(1);
    expect(releases[0].version).toBe('1.0.0');
  });

  it('filters entries tagged internal even when the marker is suffix-cased', () => {
    const md = `## [1.0.0] - 2026-01-01

### Changed

- Public improvement
- Shared cron auth helper with timing-safe bearer verification [INTERNAL]
- Better pricing copy
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.changed).toEqual([
      'Public improvement',
      'Better pricing copy',
    ]);
  });

  it('filters admin and control-plane route disclosures', () => {
    const md = `## [1.0.0] - 2026-01-01

### Added

- New pricing comparison page
- Admin releases table at /app/admin/releases
- Test-only /api/changelog/subscribe debugging endpoint
- Public profile analytics are easier to understand
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.added).toEqual([
      'New pricing comparison page',
      'Public profile analytics are easier to understand',
    ]);
  });

  it('filters internal summaries while preserving public entries', () => {
    const md = `## [1.0.0] - 2026-01-01

> Hardened webhook dispatch with Redis-backed dedupe [internal]

### Fixed

- Sign-in page loads faster
`;
    const releases = parseChangelog(md);
    expect(releases[0].summary).toBe('');
    expect(releases[0].sections.fixed).toEqual(['Sign-in page loads faster']);
  });

  it('does not promote a later blockquote when the first summary is internal', () => {
    const md = `## [1.0.0] - 2026-01-01

> Hardened webhook dispatch with Redis-backed dedupe [internal]
> Customer-facing summary that should stay hidden

### Fixed

- Sign-in page loads faster
`;
    const releases = parseChangelog(md);
    expect(releases[0].summary).toBe('');
  });

  it('filters internal cost and budget disclosures', () => {
    const md = `## [1.0.0] - 2026-01-01

### Changed

- Lowered checkout friction for fans
- Reduced outreach cost from $400 to $250 per week
- Budget cap now enforced at $1000 for internal testing
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.changed).toEqual([
      'Lowered checkout friction for fans',
    ]);
  });

  it('keeps public admin-role and token entries visible', () => {
    const md = `## [1.0.0] - 2026-01-01

### Changed

- Team admins can now manage subscription billing
- Users can now revoke personal API tokens
- Design tokens now support accent overrides
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.changed).toEqual([
      'Team admins can now manage subscription billing',
      'Users can now revoke personal API tokens',
      'Design tokens now support accent overrides',
    ]);
  });

  it('does not treat lowercase common words as vendor leaks', () => {
    const md = `## [1.0.0] - 2026-01-01

### Changed

- Added turbo mode for playlist cleanup
- conductor notes now show in exported setlists
- Reduced Sentry error noise
`;
    const releases = parseChangelog(md);
    expect(releases[0].sections.changed).toEqual([
      'Added turbo mode for playlist cleanup',
      'conductor notes now show in exported setlists',
    ]);
    expect(releases[0].sections.changed).not.toContain(
      'Reduced Sentry error noise'
    );
  });
});

describe('parseChangelogInline', () => {
  it('normalizes supported inline Markdown to plain text', () => {
    expect(changelogInlineText('**Public pitch at `/pitch`** is live.')).toBe(
      'Public pitch at /pitch is live.'
    );
  });
  it('parses code nested inside strong changelog copy', () => {
    expect(
      parseChangelogInline('**Public pitch deck route at `/pitch`** is live.')
    ).toEqual([
      {
        type: 'strong',
        children: [
          { type: 'text', value: 'Public pitch deck route at ' },
          { type: 'code', value: '/pitch' },
        ],
      },
      { type: 'text', value: ' is live.' },
    ]);
  });

  it('supports matching multi-backtick fences', () => {
    expect(parseChangelogInline('Use ``release:`status` `` safely.')).toEqual([
      { type: 'text', value: 'Use ' },
      { type: 'code', value: 'release:`status` ' },
      { type: 'text', value: ' safely.' },
    ]);
  });

  it('removes unmatched backtick delimiters from public copy', () => {
    expect(parseChangelogInline('Visit `/pitch today')).toEqual([
      { type: 'text', value: 'Visit /pitch today' },
    ]);
  });
});

describe('### Dogfood section', () => {
  const DOGFOOD_CHANGELOG = `# Changelog

## [3.0.0] - 2026-09-01

### Fixed

- Sign-in recovers after a canceled prompt

### Dogfood

- Open the Mac app and wait for the What's New banner
- [internal] Check the staging flag

## [2.9.0] - 2026-08-01

### Dogfood

- Only a hint, no customer entries
`;

  it('collects public dogfood bullets without adding customer entries', () => {
    const [release] = parseChangelog(DOGFOOD_CHANGELOG);
    expect(release?.version).toBe('3.0.0');
    expect(release?.sections.fixed).toEqual([
      'Sign-in recovers after a canceled prompt',
    ]);
    expect(release?.dogfood).toEqual([
      "Open the Mac app and wait for the What's New banner",
    ]);
  });

  it('never publishes a release that only has dogfood bullets', () => {
    expect(parseChangelog(DOGFOOD_CHANGELOG).map(r => r.version)).toEqual([
      '3.0.0',
    ]);
  });

  it('keeps dogfood bullets out of the email parser sections', async () => {
    const script = (await import(
      pathToFileURL(
        resolve(
          dirname(fileURLToPath(import.meta.url)),
          '../../../../scripts/lib/changelog-parser.mjs'
        )
      ).href
    )) as {
      parseChangelog: (markdown: string) => {
        releases: { sections: Record<string, string[]> }[];
      };
    };
    const [release] = script.parseChangelog(DOGFOOD_CHANGELOG).releases;
    expect(release?.sections).toEqual({
      fixed: ['Sign-in recovers after a canceled prompt'],
    });
  });
});

describe('daily digest headings (JOV-5762)', () => {
  const DAILY_CHANGELOG = `# Changelog

## [2026-09-27]

> You can find artists by searching your name.

### Added

- Open the homepage and search.

<!-- daily-changelog-receipt/v1 {"schema":"daily-changelog-receipt/v1"} -->

## [Unreleased]

- [internal] pending note.

## [26.9.15] - 2026-09-21

### Fixed

- Sign-in recovers after a canceled prompt.
`;

  it('parses a date-keyed digest as a public daily record, not a CalVer', () => {
    const [digest, release] = parseChangelog(DAILY_CHANGELOG);
    expect(digest).toMatchObject({
      version: '2026-09-27',
      kind: 'daily',
      date: '2026-09-27',
      summary: 'You can find artists by searching your name.',
    });
    expect(digest?.sections.added).toEqual(['Open the homepage and search.']);
    expect(release?.kind).toBe('release');
    expect(release?.version).toBe('26.9.15');
  });

  it('labels daily permalinks without a fake v prefix', () => {
    expect(changelogVersionLabel('2026-09-27')).toBe('2026-09-27');
    expect(changelogVersionLabel('26.9.15')).toBe('v26.9.15');
    expect(changelogAnchorId('2026-09-27')).toBe('2026-09-27');
    expect(changelogAnchorId('26.9.15')).toBe('v26.9.15');
  });
});
