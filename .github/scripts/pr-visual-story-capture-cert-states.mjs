/**
 * Design-certification order state stories (JOVI-41 / TIM-87).
 *
 * The cert orders add `<Component>.states.stories.tsx` companions so a
 * component's loading, empty, error, partial, offline, permission-denied, long
 * content and RTL states have rendered evidence. A story file, or the component
 * it evidences, has no app route of its own, so the Rendered UI lane fails
 * closed on it with `unsupported-surface` unless the exact story is registered
 * here.
 *
 * Each entry renders the composed state that carries the diff, not the loading
 * placeholder: a skeleton or spinner would satisfy the gate while showing none
 * of the changed UI. The story also owns its fixtures, so these captures need
 * no authenticated session or database; a protected surface must supply the
 * state through story args or it stays fail-closed.
 *
 * A dev-only specimen with no state contract (NoirIonSpecimen) is deliberately
 * absent: it keeps failing closed until its own state stories exist.
 */

const story = id => `/iframe.html?id=${id}&viewMode=story`;

const certStateStories = [
  [
    'apps/web/components/organisms/BlogPostPage.states.stories.tsx',
    'organisms-blogpostpage-states--loading',
  ],
  // Listen/now search form: the composed connected form.
  [
    'apps/web/components/features/dashboard/organisms/listen-now-form/ListenNowForm.parts.stories.tsx',
    'dashboard-organisms-listennowform-parts--default',
  ],
  // Onboarding v2: the populated step, panel and result list.
  [
    'apps/web/components/features/dashboard/organisms/onboarding-v2/OnboardingV2DiscoverySteps.states.stories.tsx',
    'features-dashboard-onboarding-onboardingv2discoverysteps-states--partial-match-without-url',
  ],
  [
    'apps/web/components/features/dashboard/organisms/onboarding-v2/OnboardingV2Panels.states.stories.tsx',
    'features-dashboard-onboarding-onboardingv2panels-states--partial-flat-panel',
  ],
  [
    'apps/web/components/features/dashboard/organisms/onboarding-v2/OnboardingV2Steps.states.stories.tsx',
    'features-dashboard-onboarding-onboardingv2steps-states--partial-search-result',
  ],
  // DSP step: the tagged search field plus the result list it paints.
  [
    'apps/web/components/features/dashboard/organisms/onboarding/OnboardingDspStep.states.stories.tsx',
    'features-dashboard-organisms-onboarding-onboardingdspstep-states--partial-result',
  ],
  // Handle step: the live CTA on an empty field is the change under test.
  [
    'apps/web/components/features/dashboard/organisms/onboarding/OnboardingHandleStep.states.stories.tsx',
    'features-dashboard-organisms-onboarding-onboardinghandlestep-states--empty-handle',
  ],
  // Release provider matrix: a populated release with its provider cells.
  [
    'apps/web/components/features/dashboard/organisms/release-provider-matrix/ReleaseProviderMatrix.states.stories.tsx',
    'dashboard-releases-releaseprovidermatrix-states--partial-release',
  ],
  // Face approvals: the densest labels state shows the approval row composition.
  [
    'apps/web/components/features/dashboard/release-tasks/ReleaseFaceApprovals.states.stories.tsx',
    'dashboard-release-tasks-releasefaceapprovals-states--long-content-labels',
  ],
  // Tasks workspace: a real task row rather than the first-read skeleton.
  [
    'apps/web/components/features/dashboard/tasks/TasksPageClient.states.stories.tsx',
    'features-dashboard-tasks-taskspageclient-states--partial-bare-task',
  ],
  // Library share drop: a single-asset drop ready to share.
  [
    'apps/web/components/features/library-share/LibraryShareDropCreator.states.stories.tsx',
    'library-librarysharedropcreator-states--partial-single-asset',
  ],
  // Passphrase gate: the submit control on an empty field is the change.
  [
    'apps/web/components/features/library-share/LibrarySharePassphraseGate.stories.tsx',
    'features-libraryshare-librarysharepassphrasegate-states--empty-passphrase',
  ],
  // Library stack surfaces: populated rows with real file names and roles.
  [
    'apps/web/components/features/library/LibraryAddVersion.states.stories.tsx',
    'library-libraryaddversion-states--partial-file-without-role',
  ],
  [
    'apps/web/components/features/library/LibraryFileVersions.states.stories.tsx',
    'library-libraryfileversions-states--partial-missing-file-names',
  ],
  [
    'apps/web/components/features/library/LibraryFilesPanel.states.stories.tsx',
    'library-libraryfilespanel-states--partial-artwork-only',
  ],
  // Onboarding shell: the only state besides RTL that composes content.
  [
    'apps/web/components/features/onboarding/OnboardingExperienceShell.states.stories.tsx',
    'onboarding-experienceshell-states--partial-content-only',
  ],
  // Opportunity inbox: composed cards with their actions.
  [
    'apps/web/components/features/opportunity-inbox/OpportunityInboxCard.states.stories.tsx',
    'features-opportunityinbox-card-states--partial-required-only',
  ],
  [
    'apps/web/components/features/opportunity-inbox/OpportunityInboxPageClient.states.stories.tsx',
    'dashboard-opportunity-inbox-page-client-states--long-content-card',
  ],
  [
    'apps/web/components/features/opportunity-inbox/OpportunityInboxSocialReplyCard.states.stories.tsx',
    'features-opportunity-inbox-social-reply-review-states--long-content-draft',
  ],
  // Route error recovery (TIM-216): the details card prints the error ref the
  // report quotes, so it captures that state rather than the public home. The
  // boundary's own error states log the caught exception by design, which the
  // capture lane reads as a runtime failure, so it keeps its route evidence.
  [
    'apps/web/components/features/feedback/ErrorDetails.states.stories.tsx',
    'features-feedback-errordetails-states--error-with-digest',
  ],
  // Page error recovery (JOV-17986): the fatal state with its one retry action.
  [
    'apps/web/components/features/feedback/PageErrorState.stories.tsx',
    'feedback-pageerrorstate--dashboard-fatal-error-desktop',
  ],
];

// dsc-01 slice D (book + admin): the same state-story shape on operator
// surfaces. These stories own their fixtures, so the capture stays inside the
// story contract and never asks the lane to mount a protected admin route.
const adminStateStories = [
  [
    'apps/web/components/features/admin/ProductEvidenceContent.states.stories.tsx',
    'admin-product-evidence-content-states--long-content',
  ],
  [
    'apps/web/components/features/admin/certifications/CertificationWalkthrough.states.stories.tsx',
    'features-admin-certifications-certificationwalkthrough-states--long-content',
  ],
  // The walkthrough has no other story; the state story is its only evidence.
  [
    'apps/web/components/features/admin/certifications/CertificationWalkthrough.tsx',
    'features-admin-certifications-certificationwalkthrough-states--long-content',
  ],
  [
    'apps/web/components/features/admin/design-review-inbox/DesignReviewInboxWorkbench.states.stories.tsx',
    'features-admin-designreviewinbox-designreviewinboxworkbench-states--long-content',
  ],
  [
    'apps/web/components/features/admin/growth-board/GrowthBoard.states.stories.tsx',
    'admin-growth-board-states--long-content',
  ],
  // The dock's state story carries only refusal states; the composed dock is
  // the pending-decision story the component already routes to.
  [
    'apps/web/components/features/admin/hud/OvieComposerDock.states.stories.tsx',
    'features-admin-hud-oviecomposerdock--pending',
  ],
  [
    'apps/web/components/features/admin/layout/AdminQueryTabsSelect.states.stories.tsx',
    'features-admin-layout-adminquerytabsselect-states--long-content',
  ],
  [
    'apps/web/components/features/dashboard/atoms/CopyLinkInput.states.stories.tsx',
    'dashboard-atoms-copylinkinput-states--partial-display-value',
  ],
];

// dsc-01 slice E (auth shell): the Google mark is an anonymous brand asset, so
// its own story is the whole evidence and it crosses no protected boundary.
const authStateStories = [
  [
    'apps/web/components/features/auth/atoms/AuthGoogleIcon.tsx',
    'auth-authgoogleicon--full-color',
  ],
  [
    'apps/web/components/features/auth/atoms/AuthGoogleIcon.stories.tsx',
    'auth-authgoogleicon--full-color',
  ],
];

// dsc-01 slice B (image annotation): the atom is a packages/ui primitive with
// no app route of its own, so without this entry `packages/ui/atoms/*` falls
// through to the public-home fallback and "certifies" on a `/` capture that
// never renders the component. Its own story is the whole evidence.
const dsc01bAtomStories = [
  [
    'packages/ui/atoms/image-annotation-surface.tsx',
    'ui-atoms-imageannotationsurface--default',
  ],
  [
    'packages/ui/atoms/image-annotation-surface.stories.tsx',
    'ui-atoms-imageannotationsurface--default',
  ],
];

// Components whose only state story is the companion above.
const certStateStoryAliases = [
  [
    'apps/web/components/features/dashboard/organisms/onboarding/OnboardingDspStep.tsx',
    'features-dashboard-organisms-onboarding-onboardingdspstep-states--partial-result',
  ],
  [
    'apps/web/components/features/library-share/LibrarySharePassphraseGate.tsx',
    'features-libraryshare-librarysharepassphrasegate-states--empty-passphrase',
  ],
  [
    'apps/web/components/features/onboarding/OnboardingExperienceShell.tsx',
    'onboarding-experienceshell-states--partial-content-only',
  ],
  [
    'apps/web/components/features/opportunity-inbox/OpportunityInboxCard.tsx',
    'features-opportunityinbox-card-states--partial-required-only',
  ],
  [
    'apps/web/components/features/opportunity-inbox/OpportunityInboxSocialReplyCard.tsx',
    'features-opportunity-inbox-social-reply-review-states--long-content-draft',
  ],
  [
    'apps/web/components/features/feedback/ErrorDetails.tsx',
    'features-feedback-errordetails-states--error-with-digest',
  ],
  [
    'apps/web/components/features/feedback/PageErrorState.tsx',
    'feedback-pageerrorstate--dashboard-fatal-error-desktop',
  ],
];

/** Exact story route for a registered cert surface, or undefined (fail closed). */
export function certStateRoute(file) {
  const id = certStateRouteById.get(file);
  return id ? story(id) : undefined;
}

/** @type {Map<string, string>} */
const certStateRouteById = new Map();
for (const [file, id] of [
  ...certStateStories,
  ...certStateStoryAliases,
  ...adminStateStories,
  ...authStateStories,
  ...dsc01bAtomStories,
]) {
  certStateRouteById.set(file, id);
}

export function registerCertStateStoryRoutes(storyRoutes) {
  for (const [file, id] of [
    ...certStateStories,
    ...certStateStoryAliases,
    ...adminStateStories,
    ...authStateStories,
    ...dsc01bAtomStories,
  ]) {
    storyRoutes.set(file, story(id));
  }
}

export {
  adminStateStories,
  authStateStories,
  certStateStories,
  certStateStoryAliases,
  dsc01bAtomStories,
};
