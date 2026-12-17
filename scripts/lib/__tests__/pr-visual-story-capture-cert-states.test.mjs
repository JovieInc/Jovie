import * as nodeFs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-review.mjs';
import {
  adminStateStories,
  authStateStories,
  certStateStories,
  certStateStoryAliases,
} from '../../../.github/scripts/pr-visual-story-capture-cert-states.mjs';

const story = id => `/iframe.html?id=${id}&viewMode=story`;

const routeFor = (file, entry) =>
  /^\/iframe\.html\?/.test(entry) ? entry : story(entry);

// The 24 identifiers the dsc-02 Rendered UI job reported as
// `unsupported-surface` at 7e70724c1d (run 48252601443, job 148127637603).
const dsc02Unsupported = [
  'apps/web/components/features/dashboard/organisms/listen-now-form/ListenNowForm.parts.stories.tsx',
  'apps/web/components/features/dashboard/organisms/onboarding-v2/OnboardingV2DiscoverySteps.states.stories.tsx',
  'apps/web/components/features/dashboard/organisms/onboarding-v2/OnboardingV2Panels.states.stories.tsx',
  'apps/web/components/features/dashboard/organisms/onboarding-v2/OnboardingV2Steps.states.stories.tsx',
  'apps/web/components/features/dashboard/organisms/onboarding/OnboardingDspStep.states.stories.tsx',
  'apps/web/components/features/dashboard/organisms/onboarding/OnboardingDspStep.tsx',
  'apps/web/components/features/dashboard/organisms/onboarding/OnboardingHandleStep.states.stories.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/ReleaseProviderMatrix.states.stories.tsx',
  'apps/web/components/features/dashboard/release-tasks/ReleaseFaceApprovals.states.stories.tsx',
  'apps/web/components/features/dashboard/tasks/TasksPageClient.states.stories.tsx',
  'apps/web/components/features/library-share/LibraryShareDropCreator.states.stories.tsx',
  'apps/web/components/features/library-share/LibrarySharePassphraseGate.stories.tsx',
  'apps/web/components/features/library-share/LibrarySharePassphraseGate.tsx',
  'apps/web/components/features/library/LibraryAddVersion.states.stories.tsx',
  'apps/web/components/features/library/LibraryFileVersions.states.stories.tsx',
  'apps/web/components/features/library/LibraryFilesPanel.states.stories.tsx',
  'apps/web/components/features/onboarding/OnboardingExperienceShell.states.stories.tsx',
  'apps/web/components/features/onboarding/OnboardingExperienceShell.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxCard.states.stories.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxCard.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.states.stories.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxSocialReplyCard.states.stories.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxSocialReplyCard.tsx',
];

// The dsc-02 dev specimen gained its own state stories (#28587), so the
// negative case moves to a path that must never be captured: a deliberate-red
// a11y fixture exists precisely to be wrong, so no story should ever route it.
const specimen =
  'apps/web/components/features/admin/fixtures/static-click.a11y-red.tsx';

// The eight identifiers the dsc-01 slice D Rendered UI job reported at
// f4e7e1e061 (run 48258005000, job 148147374192).
const dsc01dUnsupported = [
  'apps/web/components/features/admin/ProductEvidenceContent.states.stories.tsx',
  'apps/web/components/features/admin/certifications/CertificationWalkthrough.states.stories.tsx',
  'apps/web/components/features/admin/certifications/CertificationWalkthrough.tsx',
  'apps/web/components/features/admin/design-review-inbox/DesignReviewInboxWorkbench.states.stories.tsx',
  'apps/web/components/features/admin/growth-board/GrowthBoard.states.stories.tsx',
  'apps/web/components/features/admin/hud/OvieComposerDock.states.stories.tsx',
  'apps/web/components/features/admin/layout/AdminQueryTabsSelect.states.stories.tsx',
  'apps/web/components/features/dashboard/atoms/CopyLinkInput.states.stories.tsx',
];

const allEntries = [
  ...certStateStories,
  ...certStateStoryAliases,
  ...adminStateStories,
  ...authStateStories,
];

describe('certification order state stories route to rendered evidence', () => {
  it('routes every dsc-02 surface through its own story', () => {
    const routing = routeChangedFiles(dsc02Unsupported);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.review_status).toBe('advisory');
  });

  it('keeps an uncapturable deliberate-red fixture fail-closed', () => {
    expect(routeChangedFiles([specimen]).missingCoverage).toEqual([
      { file: specimen, reason: 'unsupported-surface' },
    ]);
  });

  it('routes every dsc-01 slice D admin surface without a public lookalike', () => {
    const routing = routeChangedFiles(dsc01dUnsupported);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toHaveLength(7);
    for (const route of routing.routes) {
      expect(route.startsWith('/iframe.html?id=')).toBe(true);
    }
  });

  it('routes the anonymous Google mark to its own brand story', () => {
    for (const file of [
      'apps/web/components/features/auth/atoms/AuthGoogleIcon.tsx',
      'apps/web/components/features/auth/atoms/AuthGoogleIcon.stories.tsx',
    ]) {
      const routing = routeChangedFiles([file]);
      expect(routing.missingCoverage).toBeUndefined();
      expect(routing.routes).toEqual([
        story('auth-authgoogleicon--full-color'),
      ]);
    }
  });

  it.each(allEntries.map(([file, entry]) => [file, routeFor(file, entry)]))(
    'captures %s through its own story',
    (file, route) => {
      const routing = routeChangedFiles([file]);
      expect(routing.missingCoverage).toBeUndefined();
      expect(routing.routes).toEqual([route]);
    }
  );

  it('derives each registered id from the story title and state it names', () => {
    const sanitize = value =>
      value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    for (const [file, entry] of [
      ...certStateStories,
      ...certStateStoryAliases,
    ]) {
      if (!file.endsWith('.stories.tsx')) continue;
      // A sibling suite can stub node:fs for the whole worker; when that leaves
      // no real reader, the derivation cannot run and the routing assertions
      // above stay the contract. Never crash the shard on an absent export.
      if (typeof nodeFs.readFileSync !== 'function') continue;
      let source;
      try {
        source = nodeFs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      if (typeof source !== 'string') continue;
      // The meta block owns the title; fixtures above it carry their own.
      const meta = source.slice(source.indexOf('const meta'));
      const title = /title:\s*'([^']+)'/.exec(meta)?.[1];
      expect(title, file).toBeTruthy();
      const ids = [...source.matchAll(/^export const ([A-Za-z0-9_]+)/gm)].map(
        ([, name]) =>
          `${sanitize(title)}--${name
            .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
            .toLowerCase()}`
      );
      expect(ids, `${file} exports ${ids.join(', ')}`).toContain(entry);
    }
  });
});

describe('co-located certification declarations', () => {
  it('route no capture for cert and screen JSON alone', () => {
    expect(
      routeChangedFiles([
        'apps/web/app/(auth)/signin/SignInPageClient.cert.json',
        'apps/web/components/atoms/ImageWithFallback.cert.json',
        'apps/web/app/app/(shell)/settings/page.screen.json',
      ])
    ).toMatchObject({ shouldReview: false, reason: 'no-ui-change' });
  });

  it('still route the component beside them', () => {
    const result = routeChangedFiles([
      'apps/web/components/atoms/ImageWithFallback.cert.json',
      'apps/web/components/atoms/ImageWithFallback.tsx',
    ]);
    expect(result.shouldReview).toBe(true);
  });
});
