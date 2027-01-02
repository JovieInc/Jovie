import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { declareFallbackArt } from '../changelog-fallback-art.mjs';
import {
  checkChangelogPictures,
  checkEditorialOverlay,
  publicationEditorialFindings,
} from '../customer-changelog-editorial.mjs';
import { planDailyPublication } from '../daily-changelog-publication.mjs';

const HEAD = 'a'.repeat(40),
  MERGE = 'b'.repeat(40);
const observedAt = '2026-10-02T12:00:00Z';
const note = {
  issueId: 'JOV-7447',
  outcomeKey: 'profile-claim',
  section: 'Added',
  audience: 'public',
  visibility: 'public',
  releaseWorthy: true,
  text: 'Choose your profile link: Start with a name on the homepage.',
  availability: { status: 'ga', prerequisites: [] },
  evidence: [{ url: 'https://jov.ie/', contains: 'Claim' }],
};
const body = value => `<!-- customer-changelog/v1 ${JSON.stringify(value)} -->`;
const marker = {
  sha: HEAD,
  deploymentId: 'dpl_1',
  controllerRun: '123',
  controllerAttempt: '1',
  authSmoke: 'passed',
  terminalReason: 'promoted',
  selectedLanes: ['web'],
};
const buildInfo = {
  commitSha: HEAD,
  deploymentId: 'dpl_1',
  environment: 'production',
};
const controller = { verified: true, runId: 123, attempt: 1 };
const candidate = (overrides = {}) => ({
  pr: {
    number: 1,
    state: 'MERGED',
    baseRefName: 'main',
    mergeCommit: { oid: MERGE },
    url: 'https://github.com/JovieInc/Jovie/pull/1',
    body: body(note),
  },
  ancestor: true,
  evidencePassed: true,
  ...overrides,
});
const input = overrides => ({
  markdown: '# Changelog\n\n## [Unreleased]\n',
  marker,
  buildInfo,
  controller,
  candidates: [candidate()],
  windowKey: '2026-10-02',
  observedAt,
  ...overrides,
});
describe('publication editorial preflight', () => {
  const migrations = { entries: [] };
  const empty = { schema: 'customer-changelog-editorial/v1', entries: {} };
  const check = (markdown, overlay) => [
    ...checkEditorialOverlay({ markdown, overlay, migrations }).errors,
    ...checkChangelogPictures({
      markdown,
      overlay,
      migrations,
      legacyIds: [],
      exists: () => false,
    }),
  ];

  it('declares announcement art for a new story so the unchanged picture check passes', () => {
    const plan = planDailyPublication(input());
    expect(check(plan.content, empty)).toEqual([
      expect.stringContaining('customer-update:profile-claim'),
    ]);
    const overlay = declareFallbackArt(empty, plan.result.stories);
    expect(overlay.entries).toEqual({
      'customer-update:profile-claim': {
        headline: 'Choose your profile link',
        fallback: 'sidebar-announcement',
      },
    });
    expect(check(plan.content, overlay)).toEqual([]);
    expect(empty.entries).toEqual({});
  });

  it('keeps an editor picture, so a broken one still fails', () => {
    const plan = planDailyPublication(input());
    const edited = {
      ...empty,
      entries: {
        'customer-update:profile-claim': {
          headline: 'Choose your profile link',
          media: {
            kind: 'image',
            src: '/images/changelog/missing.webp',
            alt: 'Profile link field',
          },
        },
      },
    };
    const overlay = declareFallbackArt(edited, plan.result.stories);
    expect(overlay).toEqual(edited);
    expect(check(plan.content, overlay)).toHaveLength(1);
  });

  it('leaves copy without a headline for the editorial check to reject', () => {
    expect(
      declareFallbackArt(empty, [
        { entryId: 'customer-update:plain', summary: 'No headline here' },
      ])
    ).toEqual(empty);
  });

  it('reports planned copy that would fail the published editorial guard, and accepts an overlay', () => {
    const legacyNote = {
      ...note,
      text: 'The Inbox is calmer: statuses are quieter.',
    };
    const plan = planDailyPublication(
      input({
        candidates: [
          candidate({ pr: { ...candidate().pr, body: body(legacyNote) } }),
        ],
      })
    );
    const overlay = { schema: 'customer-changelog-editorial/v1', entries: {} };
    const migrations = { entries: [] };
    expect(
      publicationEditorialFindings({
        content: plan.content,
        overlay,
        migrations,
      })
    ).toEqual([expect.stringContaining('followed by a lowercase explanation')]);
    overlay.entries['customer-update:profile-claim'] = {
      headline: 'The Inbox is calmer',
    };
    expect(
      publicationEditorialFindings({
        content: plan.content,
        overlay,
        migrations,
      })
    ).toEqual([]);
  });
});

describe('daily changelog writer runs its content checks before pushing (JOV-13111)', () => {
  const writer = readFileSync(
    new URL('../../publish-daily-changelog.mjs', import.meta.url),
    'utf8'
  );
  const publishGuard = writer.indexOf(
    "process.argv.includes('--write') && plan.status === 'publish'"
  );
  const changelogWrite = writer.indexOf(
    "writeFileSync('CHANGELOG.md', plan.content)",
    publishGuard
  );
  const editorialCheck = writer.indexOf(
    'check-customer-changelog-editorial.mjs'
  );

  it('checks draft text with the route detector before it can write a release', () => {
    const check = writer.indexOf('await inspectDigestCopy(');
    expect(check).toBeGreaterThan(writer.indexOf("plan.status === 'publish'"));
    expect(check).toBeLessThan(changelogWrite);
  });

  it('writes the overlay with the notes, and the workflow commits both', () => {
    const overlayWrite = writer.indexOf('writeFileSync(overlayPath');
    expect(overlayWrite).toBeGreaterThan(changelogWrite);
    expect(editorialCheck).toBeGreaterThan(overlayWrite);
    expect(
      readFileSync('.github/workflows/production-controller.yml', 'utf8')
    ).toContain(
      'git add CHANGELOG.md apps/web/data/customer-changelog-editorial.json\n'
    );
  });

  it('spawns the canonical editorial check inside the publish --write path', () => {
    expect(publishGuard).toBeGreaterThan(-1);
    expect(editorialCheck).toBeGreaterThan(publishGuard);
  });

  it('checks the bytes about to be pushed, after the CHANGELOG.md write', () => {
    expect(changelogWrite).toBeGreaterThan(publishGuard);
    expect(editorialCheck).toBeGreaterThan(changelogWrite);
    // The canonical check reads the committed CHANGELOG.md (the file just
    // written) and exits nonzero on a violation, so a failing writer blocks
    // the caller's push step instead of opening a PR that fails Source
    // Validation minutes in.
    expect(writer).toContain('fileURLToPath(');
    expect(writer).toContain('execFileSync(');
  });
});
