import { describe, expect, it } from 'vitest';
import {
  customerNoteCopyProblems,
  isArtistCopy,
  isDeveloperOnlyCopy,
  lintCustomerNoteCopy,
} from '../changelog-filter-rules.mjs';
import {
  DAILY_SOURCE_SCHEMA,
  evaluateDailyWindow,
  insertDailyDigest,
  renderDailyDigest,
} from '../daily-changelog.mjs';

const SHA_A = 'a'.repeat(40);
const CHANGELOG =
  '# Changelog\n\n## [Unreleased]\n\n## [26.12.0] - 2026-12-02\n';

function makeSource(overrides = {}) {
  return {
    schema: DAILY_SOURCE_SCHEMA,
    id: 'src-1',
    outcomeKey: 'outcome-1',
    firstPublicAt: '2026-12-04T12:00:00Z',
    pr: { number: 1, mergeSha: SHA_A },
    linear: {
      issueId: 'JOV-7777',
      audience: 'artists',
      visibility: 'public',
      releaseWorthy: true,
      approvedClaimIds: ['claim-1'],
      approvedFacts: ['Older artist update.'],
      sourceLinks: ['https://jov.ie/'],
    },
    controller: { status: 'succeeded', generationId: '1', sha: SHA_A },
    deployment: { id: 'dpl_1', sha: SHA_A },
    buildInfo: { sha: SHA_A, observedAt: '2026-12-04T12:05:00Z' },
    ...overrides,
  };
}

function makeDraft(overrides = {}) {
  return {
    id: 'story-1',
    entryId: 'customer-update:story-1',
    slug: 'update-story-1',
    aliases: [],
    section: 'Added',
    summary: 'Older artist update.',
    bullets: [],
    sourceIds: ['src-1'],
    claimIds: ['claim-1'],
    ...overrides,
  };
}

describe('changelog audience separation & chronological digest ordering', () => {
  it('blocks developer/API terms on audience "artists" and guides authors to "developers"', () => {
    expect(
      lintCustomerNoteCopy(
        'Public profile fields: Agent tools read platform IDs.'
      ).join('\n')
    ).toContain('developer term "Agent tools"');
    expect(
      customerNoteCopyProblems(
        {
          releaseWorthy: true,
          audience: 'artists',
          text: 'Public profile API includes social links: The GET endpoint returns social links for agent tools.',
        },
        '2026-12-09T00:00:00Z'
      ).join('\n')
    ).toContain('set "audience": "developers"');
    expect(isDeveloperOnlyCopy('OpenAPI v1 exposes profile fields.')).toBe(
      true
    );
    expect(isArtistCopy('OpenAPI v1 exposes profile fields.')).toBe(false);
  });

  it('allows public API/developer terms under audience "developers" while blocking internal leaks', () => {
    expect(
      customerNoteCopyProblems(
        {
          releaseWorthy: true,
          audience: 'developers',
          text: 'Public profile API includes social links: The GET endpoint returns social links for agent tools.',
        },
        '2026-12-09T00:00:00Z'
      )
    ).toEqual([]);
    expect(
      customerNoteCopyProblems(
        {
          releaseWorthy: true,
          audience: 'developers',
          text: 'Public profile API includes social links: Updated Redis middleware in this PR.',
        },
        '2026-12-09T00:00:00Z'
      ).join('\n')
    ).toContain('internal word "PR"');
  });

  it('inserts newer daily digests above older ones regardless of Unreleased position', () => {
    const older = evaluateDailyWindow({
      windowKey: '2026-12-04',
      sources: [makeSource()],
      drafts: [makeDraft()],
      evaluatedAt: '2026-12-04T12:15:00Z',
    });
    const newer = evaluateDailyWindow({
      windowKey: '2026-12-09',
      sources: [
        makeSource({
          id: 'src-2',
          outcomeKey: 'outcome-2',
          firstPublicAt: '2026-12-09T12:00:00Z',
          buildInfo: { sha: SHA_A, observedAt: '2026-12-09T12:05:00Z' },
          linear: {
            issueId: 'JOV-7778',
            audience: 'artists',
            visibility: 'public',
            releaseWorthy: true,
            approvedClaimIds: ['claim-2'],
            approvedFacts: ['Newer artist update.'],
            sourceLinks: ['https://jov.ie/'],
          },
        }),
      ],
      drafts: [
        makeDraft({
          id: 'story-2',
          entryId: 'customer-update:story-2',
          slug: 'update-story-2',
          summary: 'Newer artist update.',
          sourceIds: ['src-2'],
          claimIds: ['claim-2'],
        }),
      ],
      evaluatedAt: '2026-12-09T12:15:00Z',
    });

    let md = insertDailyDigest(
      CHANGELOG,
      renderDailyDigest(older),
      '2026-12-04'
    );
    md = insertDailyDigest(md, renderDailyDigest(newer), '2026-12-09');
    expect(md.indexOf('## [2026-12-09]')).toBeLessThan(
      md.indexOf('## [2026-12-04]')
    );
    expect(md.indexOf('## [2026-12-04]')).toBeLessThan(
      md.indexOf('## [Unreleased]')
    );
  });

  it('persists developer audience in evaluated daily stories', () => {
    const devResult = evaluateDailyWindow({
      windowKey: '2026-12-09',
      sources: [
        makeSource({
          firstPublicAt: '2026-12-09T12:00:00Z',
          buildInfo: { sha: SHA_A, observedAt: '2026-12-09T12:05:00Z' },
          linear: {
            issueId: 'JOV-7779',
            audience: 'developers',
            visibility: 'public',
            releaseWorthy: true,
            approvedClaimIds: ['claim-1'],
            approvedFacts: ['Public profile API returns social links.'],
            sourceLinks: ['https://jov.ie/developers'],
          },
        }),
      ],
      drafts: [
        makeDraft({
          audience: 'developers',
          summary: 'Public profile API returns social links.',
        }),
      ],
      evaluatedAt: '2026-12-09T12:15:00Z',
    });
    expect(devResult.passed).toBe(true);
    expect(devResult.noChange).toBe(false);
    expect(devResult.stories[0].audience).toBe('developers');
  });
});
