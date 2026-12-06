import {
  APP_FIXTURE_SHARED_FILES,
  HOME_SURVEY_CAPTURE_FILES,
  LIBRARY_CATALOG_CAPTURE_FILES,
  METADATA_AGENT_CAPTURE_FILES,
  REFERRAL_LINK_CAPTURE_FILES,
  SETTINGS_CONNECTORS_CAPTURE_FILES,
} from './pr-visual-app-fixture-files.mjs';
import {
  BILLING_SUCCESS_CAPTURE_FILES,
  BILLING_SUCCESS_CAPTURE_ROUTE,
} from './pr-visual-capture-billing-success.mjs';
import { routeNotFoundSurface } from './pr-visual-capture-not-found.mjs';
import { onboardingCaptureRoutes } from './pr-visual-capture-onboarding.mjs';
import { routeRootChromeSurface } from './pr-visual-capture-root-chrome.mjs';
import { CONTACTS_CAPTURE_ROUTE } from './pr-visual-contacts-capture.mjs';
import { LINKS_CAPTURE_ROUTE } from './pr-visual-links-capture.mjs';
import { NON_RENDERING_FILES } from './pr-visual-non-rendering-files.mjs';
import { peopleCaptureRoutes } from './pr-visual-people-capture.mjs';
import {
  PRESENCE_CONNECTIONS_CAPTURE_ROUTE,
  presenceCaptureRoutes,
  profileCaptureRoute,
} from './pr-visual-presence-route.mjs';
import { storyCaptureRoute } from './pr-visual-story-capture.mjs';
import {
  LIBRARY_WORK_CAPTURE_ROUTE,
  workCaptureRouting,
} from './pr-visual-work-capture.mjs';
import {
  DEMO_RELEASES_CAPTURE_FILES,
  WORK_IA_NAV_CAPTURE_FILES,
} from './pr-visual-work-ia-capture.mjs';

const UI_FILE =
  /^(apps\/web\/(app|components|features|lib|public|styles|tests\/visual-qa)|packages\/ui|apps\/console\/.*screenshot|apps\/ios\/.*(View|Screen|Snapshot)|.*\.(css|scss|tsx|jsx))\/|^apps\/web\/data\/homepage\w*\.ts$/;
export const PUBLIC_HOME_CAPTURE_ROUTE = '/';
export const FOUNDER_FUNNEL_CAPTURE_ROUTE = '/renders/surfaces/founder-funnel';
export const HOME_SURVEY_CAPTURE_ROUTE = '/renders/surfaces/home-survey';
const PUBLIC_CARD_CAPTURE_ROUTE = '/card';
const PUBLIC_CARD_CAPTURE_FILE =
  /^(?:apps\/web\/app\/\(marketing\)\/card\/|apps\/web\/data\/jovieCardCopy\.ts$)/;
export const VALUES_CAPTURE_ROUTE = '/values';
const VALUES_CAPTURE_FILES = new Set([
  'apps/web/app/(marketing)/values/page.tsx',
  'apps/web/components/organisms/ValuesPageContent.tsx',
  'apps/web/data/valuesCopy.ts',
  'apps/web/lib/desktop/desktop-marketing-guard.ts',
  'apps/web/lib/routing/static-top-level-route-segments.ts',
  'apps/web/lib/seo/sitemap-publication.ts',
  'apps/web/lib/seo/geo-certification.ts',
  'apps/web/lib/theme/route-policy.ts',
  'apps/web/lib/validation/username-core.ts',
]);
const PUBLIC_BRAND_CAPTURE_ROUTE = '/brand';
const PUBLIC_BRAND_CAPTURE_FILE = /^apps\/web\/app\/brand\//;
export const PUBLIC_PROFILE_CAPTURE_ROUTE = '/demo/showcase/public-profile';
const BOOK_FILE =
  /^apps\/web\/(?:components\/features\/book\/|lib\/book-discovery\/landing\.ts$|app\/demo\/book-landing\/|app\/app\/book-preview\/)/;
const DEMO_RELEASES_CAPTURE_ROUTE = '/demo/showcase/releases';
export const AUTHENTICATED_CHAT_CAPTURE_ROUTE = '/app/chat';
export { CONTACTS_CAPTURE_ROUTE } from './pr-visual-contacts-capture.mjs';
export { LINKS_CAPTURE_ROUTE } from './pr-visual-links-capture.mjs';
export const ACCOUNT_CAPTURE_ROUTE = '/app/settings/account';
export const TASKS_CAPTURE_ROUTE = '/app/tasks';
export const DASHBOARDS_CAPTURE_ROUTE = '/app/dashboards';
export const RECORDING_TASK_CAPTURE_ROUTE =
  '/app/tasks?capture=recording-prepared';
export const RECORDING_HOST_CAPTURE_ROUTE = '/app/tasks?capture=recording-host';
export const EXTERNAL_TASK_CAPTURE_ROUTE = '/app/tasks?capture=external-agent';
export const RELEASE_ASSIGNEE_CAPTURE_ROUTE =
  '/renders/surfaces/external-task-assignee';
export const RELEASES_CAPTURE_ROUTE = '/app/dashboard/releases';
export const RECORDING_TAKES_CAPTURE_ROUTE =
  '/renders/surfaces/task-recording-takes';
export const LIBRARY_CATALOG_CAPTURE_ROUTE =
  '/renders/surfaces/library-catalog';
export const METADATA_AGENT_CAPTURE_ROUTE = '/renders/surfaces/metadata-agent';
export const REFERRAL_LINK_CAPTURE_ROUTE = '/renders/surfaces/referral-link';
export const SETTINGS_CONNECTORS_CAPTURE_ROUTE =
  '/renders/surfaces/settings-connectors';
const CONTACTS_CAPTURE_FILE =
  /^(?:apps\/web\/app\/app\/\(shell\)\/(?:contacts\/|dashboard\/contacts\/)|apps\/web\/components\/features\/dashboard\/(?:organisms\/(?:contacts-table\/|ContactsManager\.)|hooks\/useContactsManager\.|molecules\/Contact(?:ListRow|DeleteConfirmDialog)\.))/;
// The public sign-in page renders every apps/web/components/features/auth/
// component a signed-out visitor sees (form, guard, branding). Capturing it
// signed out proves the form still renders after an auth-flow change.
export const SIGNIN_CAPTURE_ROUTE = '/signin';
export const NATIVE_SIGNIN_COMPLETION_CAPTURE_ROUTE = '/auth/native-complete';
export const ONBOARDING_ENTRY_CAPTURE_ROUTE = '/start';
const ONBOARDING_ENTRY_CAPTURE_FILES = new Set([
  'apps/web/components/features/onboarding/OnboardingChat.tsx',
  'apps/web/components/features/onboarding/OnboardingChatEmptyIntro.tsx',
  'apps/web/components/features/onboarding/OnboardingToolArtifacts.tsx',
  'apps/web/components/features/onboarding/onboardingConversationChunks.ts',
  'apps/web/components/features/onboarding/onboardingConversationWarm.ts',
  'apps/web/lib/onboarding/tool-artifact-format.ts',
]);
const SIGNIN_CAPTURE_FILE =
  /^apps\/web\/components\/features\/auth\/[^/]+\.[cm]?[jt]sx?$/;
const NATIVE_UI_FILE =
  /^apps\/(?:ios|mac|macos)\/.*\.(?:swift|xib|storyboard)$/;
// Operator surfaces (admin, console, ops) have no deterministic capture. Match
// the word as a path segment, a file-name part ("admin-panel.tsx") or a
// CamelCase word ("AdminTable.tsx", "DevConsole.tsx"), never as letters inside
// another word: "ProfileDesktopSurface.tsx" contains "ops" and is not one.
const OPERATOR_SURFACE_FILE =
  /(?:^|[/._-])(?:admin|console|ops)(?=$|[/._-])|(?:^|[/._-])(?:Admin|Console|Ops)(?=[A-Z]|$|[/._-])|[a-z0-9](?:Admin|Console|Ops)(?=[A-Z]|$|[/._-])/;
// Changes to the session boundary can leave a public route perfectly healthy
// while making every authenticated surface unusable. Keep this deliberately
// narrow: these are the files that establish the app-shell session and route
// guard, including raw profile readiness, not every page under the auth group.
const AUTHENTICATED_SHELL_CAPTURE_FILE =
  /^(?:apps\/web\/(?:proxy|middleware)\.[cm]?[jt]s|apps\/web\/lib\/auth\/(?:gate|session|auth-session-cookies)\.[cm]?[jt]sx?|apps\/web\/lib\/db\/server\.ts|apps\/web\/app\/app(?:\/\(shell\))?\/layout\.[cm]?[jt]sx?)$/i;

// Ordinary colocated tests are not a rendered surface. Stories and visual-QA
// specs remain candidates; this does not remove their actual component source.
// Web unit tests and native test targets (JovieTests, JovieUITests) never ship.
const UNIT_TEST_FILE =
  /^(?:(?:apps\/web\/(?:app|components|features|lib)\/|packages\/ui\/).*\.(?:test|spec)\.[cm]?[jt]sx?|apps\/(?:ios|macos)\/[A-Za-z]+Tests\/[^.]+\.swift)$/;

// Exact shipped components and their state dependencies; unknown neighbors
// remain unsupported. These producers certify presentation, not execution.
const DASHBOARDS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/dashboards/page.tsx',
  'apps/web/components/features/views/DashboardsTable.stories.tsx',
  'apps/web/components/features/views/DashboardsTable.tsx',
]);
const ACCOUNT_CAPTURE_FILES = new Set([
  'apps/web/app/api/auth/[...all]/route.ts',
  'apps/web/app/app/(shell)/settings/account/page.tsx',
  'apps/web/components/features/dashboard/organisms/account-settings/AccountSettingsSection.tsx',
  'apps/web/components/features/dashboard/organisms/account-settings/ApiKeysCard.stories.tsx',
  'apps/web/components/features/dashboard/organisms/account-settings/ApiKeysCard.tsx',
  'apps/web/lib/auth/api-key-policy.ts',
  'apps/web/lib/auth/client.ts',
  'apps/web/lib/screen-cert/account-read-fixture.server.ts',
]);
const TASKS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture.ts',
  'apps/web/app/app/(shell)/tasks/TasksRoute.tsx',
  'apps/web/lib/entitlements/tasks-gate.ts',
  'apps/web/lib/queries/keys.ts',
  'apps/web/lib/queries/task-mutation-cache.ts',
  'apps/web/lib/queries/task-readback.ts',
  'apps/web/lib/queries/useTaskMutations.ts',
  'apps/web/lib/queries/useTasksQuery.ts',
]);
// JOV-16085: signed-in Links workspace — Capture changed UI must route these
// to /app/links instead of unsupported-surface.
const LINKS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/links/_lib/screen-cert-fixture.ts',
  'apps/web/app/app/(shell)/links/LinksPageClient.tsx',
  'apps/web/app/app/(shell)/links/LinksRouteSkeleton.tsx',
  'apps/web/app/app/(shell)/links/links-columns.tsx',
  'apps/web/app/app/(shell)/links/links-data.ts',
  'apps/web/app/app/(shell)/links/links-model.ts',
  'apps/web/app/app/(shell)/links/links-stewardship-actions.ts',
  'apps/web/app/app/(shell)/links/links-tracked.ts',
  'apps/web/app/app/(shell)/links/page.tsx',
  'apps/web/app/app/(shell)/dashboard/links/page.tsx',
]);
const RECORDING_TASK_CAPTURE_FILES = new Set([
  'apps/web/components/features/dashboard/tasks/TaskRecordingAction.stories.tsx',
  'apps/web/components/features/dashboard/tasks/TaskRecordingAction.tsx',
  'apps/web/components/features/dashboard/tasks/TasksPageClient.tsx',
  'apps/web/components/features/dashboard/tasks/task-editor-feedback.ts',
]);
const RECORDING_HOST_CAPTURE_FILES = new Set([
  'apps/web/components/features/teleprompter-studio/TeleprompterStudioHost.tsx',
  'apps/web/components/features/teleprompter-studio/use-studio-takes.ts',
  'apps/web/lib/tasks/recording-contract.ts',
  'apps/web/lib/teleprompter/takes/contract.ts',
  'apps/web/lib/teleprompter/types.ts',
]);
const FOUNDER_FUNNEL_CAPTURE_FILES = new Set([
  'apps/web/app/(dynamic)/renders/surfaces/founder-funnel/page.tsx',
  'apps/web/components/features/admin/hud/FounderFunnelBand.tsx',
  'apps/web/lib/screen-cert/FounderFunnelRenderFixture.tsx',
  'apps/web/lib/screen-cert/founder-funnel-data.ts',
  'apps/web/app/app/(shell)/admin/_components/AdminConversionFunnelSection.tsx',
]);
const RECORDING_TAKES_CAPTURE_FILES = new Set([
  'apps/web/app/(marketing)/renders/surfaces/task-recording-takes/page.tsx',
  'apps/web/components/features/teleprompter-studio/StudioTakesSheet.stories.tsx',
  'apps/web/components/features/teleprompter-studio/StudioTakesSheet.tsx',
  'apps/web/lib/screen-cert/RecordingTakesRenderFixture.tsx',
  'apps/web/lib/teleprompter/takes/client.ts',
]);

const RELEASE_ASSIGNEE_CAPTURE_FILES = new Set([
  'apps/web/app/(marketing)/renders/surfaces/external-task-assignee/page.tsx',
  'apps/web/components/features/dashboard/release-tasks/ReleaseTaskAssigneeBadge.stories.tsx',
  'apps/web/components/features/dashboard/release-tasks/ReleaseTaskAssigneeBadge.tsx',
  'apps/web/lib/release-tasks/types.ts',
  'apps/web/lib/screen-cert/ExternalAssigneeRenderFixture.tsx',
]);

// DashboardNav chrome is visible in the existing loaded /app/chat shell.
const DASHBOARD_NAV_FILE =
  'apps/web/components/features/dashboard/dashboard-nav/DashboardNav.tsx';
// The props type that switches its chrome shows in the same shell.
const DASHBOARD_NAV_FILES = new Set([
  DASHBOARD_NAV_FILE,
  ...WORK_IA_NAV_CAPTURE_FILES,
  'apps/web/components/features/dashboard/dashboard-nav/types.ts',
]);
const DASHBOARD_NAV_ROW_FILE =
  /^apps\/web\/components\/features\/dashboard\/dashboard-nav\/[A-Z][\w-]*(?:\.(?:states\.)?stories)?\.tsx$/;
// These client dependencies affect states the empty-shell producer cannot
// prove. Select the real route, but retain an explicit missing-state failure
// until a stateful producer exists; a generic screenshot must not clear it.
const CHAT_PRESENTATION_STATES = new Map([
  ['apps/web/lib/chat/message-text.ts', 'chat-populated-thread'],
  ['apps/web/lib/chat/new-chat-intent.ts', 'chat-conversation-reset'],
  ['apps/web/lib/chat/tool-ui-registry.ts', 'chat-tool-result'],
]);

/**
 * Authenticated `/app/chat` capture is for visual chat/shell surfaces.
 * API handlers, server turn execution, and onboarding helpers share the
 * "chat" path token but are not the workspace chrome the fixture proves.
 * App Router `(shell)` is a route group, not chat chrome; real chat pages
 * under that group still match `/chat/i`.
 */
function isAuthenticatedChatUiChange(file) {
  if (!/chat|shell/i.test(file)) return false;
  if (/onboarding/i.test(file)) return false;
  if (/^apps\/web\/(app\/api\/|lib\/)/.test(file)) return false;
  if (/\(shell\)/.test(file) && !/chat/i.test(file)) return false;
  return true;
}

const GLOBAL_STYLE_SOURCE_FILES = new Set([
  'apps/web/app/globals.css',
  'apps/web/lib/brand/tokens.ts',
]);

// Exact shipped files, each certified on the one signed-in page it renders.
/** @type {Array<[Set<string>, string]>} */
const EXACT_CAPTURE_ROUTES = [
  [BILLING_SUCCESS_CAPTURE_FILES, BILLING_SUCCESS_CAPTURE_ROUTE],
  [
    // Reads the product-shot manifest and sizes <ProductShot>; the shots render
    // on the artist-profiles marketing page (see each spec's placements).
    new Set(['apps/web/lib/screenshots/product-shots.ts']),
    '/artist-profiles',
  ],
  [
    // The demo Work list renders in the releases showcase surface (the same
    // shell the hero capture route uses; /dev/hero-shell is development-only).
    DEMO_RELEASES_CAPTURE_FILES,
    DEMO_RELEASES_CAPTURE_ROUTE,
  ],
  [
    new Set(['apps/web/app/(auth)/auth/native-complete/page.tsx']),
    NATIVE_SIGNIN_COMPLETION_CAPTURE_ROUTE,
  ],
  [
    // These modules build and project the profile payload used by the loaded shell.
    new Set([
      'apps/web/app/app/(shell)/DashboardShellContent.tsx',
      'apps/web/app/app/(shell)/app-shell-route-context.tsx',
      'apps/web/app/app/(shell)/dashboard/actions.ts',
      'apps/web/app/app/(shell)/dashboard/actions/dashboard-data.ts',
      'apps/web/app/app/(shell)/dashboard/dashboard-shell-data.ts',
    ]),
    AUTHENTICATED_CHAT_CAPTURE_ROUTE,
  ],
  [
    // Chat starts these catalog reads on mount. Capture the loaded shell so a
    // background response that changes the route cannot certify another page.
    new Set([
      'apps/web/app/app/(shell)/dashboard/tour-dates/actions.ts',
      'apps/web/lib/queries/prefetch-dashboard.ts',
      'apps/web/lib/queries/useEventsQuery.ts',
      'apps/web/lib/queries/useReleaseEntityQuery.ts',
      'apps/web/lib/queries/useReleasesQuery.ts',
      'apps/web/lib/releases/release-matrix-loader.ts',
      'apps/web/lib/tour-dates/active-profile.ts',
      'apps/web/lib/tour-dates/queries.ts',
    ]),
    AUTHENTICATED_CHAT_CAPTURE_ROUTE,
  ],
  // Contacts renders the shared sidebar, Audience root, and segmented views.
  [
    new Set([
      'apps/web/components/organisms/UnifiedSidebar.tsx',
      'apps/web/components/organisms/UnifiedSidebar.stories.tsx',
      'apps/web/components/features/dashboard/dashboard-nav/navigation-state.ts',
      'packages/ui/atoms/segment-control.tsx',
      'packages/ui/atoms/segment-control.stories.tsx',
    ]),
    CONTACTS_CAPTURE_ROUTE,
  ],
  [FOUNDER_FUNNEL_CAPTURE_FILES, FOUNDER_FUNNEL_CAPTURE_ROUTE],
  [HOME_SURVEY_CAPTURE_FILES, HOME_SURVEY_CAPTURE_ROUTE],
  [ONBOARDING_ENTRY_CAPTURE_FILES, ONBOARDING_ENTRY_CAPTURE_ROUTE],
  [DASHBOARDS_CAPTURE_FILES, DASHBOARDS_CAPTURE_ROUTE],
  [
    new Set([
      'apps/web/app/r/[slug]/ReleaseLandingPage.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.stories.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.states.stories.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.surface.css',
      'apps/web/components/organisms/ReleaseLandingPage.stories.tsx',
      'apps/web/app/l/[code]/page.tsx',
      // Flag-off claim paints 404; when on it shares release-landing chrome.
      // Gated 404 proof stays in jovie-link-404-visual.spec.ts.
      'apps/web/app/l/[code]/claim/page.tsx',
      // JOV-16580: the claim list the claim page renders. Its Storybook
      // story is the per-state visual proof; this route proves the shared
      // free-link chrome around it.
      'apps/web/components/features/smart-links/SmartLinkClaimView.tsx',
      'apps/web/components/features/smart-links/SmartLinkClaimView.stories.tsx',
      'apps/web/components/features/release/SmartLinkPagePrimitives.tsx',
    ]),
    '/jovie-screen-fixture/screen-cert-release',
  ],
  [
    new Set([
      'apps/web/components/features/dashboard/organisms/DashboardHeader.tsx',
    ]),
    AUTHENTICATED_CHAT_CAPTURE_ROUTE,
  ],
  [
    new Set([
      ...ACCOUNT_CAPTURE_FILES,
      'apps/web/components/features/dashboard/organisms/SettingsSection.tsx',
    ]),
    ACCOUNT_CAPTURE_ROUTE,
  ],
  [RECORDING_TASK_CAPTURE_FILES, RECORDING_TASK_CAPTURE_ROUTE],
  [RECORDING_HOST_CAPTURE_FILES, RECORDING_HOST_CAPTURE_ROUTE],
  [RECORDING_TAKES_CAPTURE_FILES, RECORDING_TAKES_CAPTURE_ROUTE],
  [
    new Set([
      'apps/web/components/features/dashboard/tasks/task-presentation.ts',
    ]),
    EXTERNAL_TASK_CAPTURE_ROUTE,
  ],
  [LIBRARY_CATALOG_CAPTURE_FILES, LIBRARY_CATALOG_CAPTURE_ROUTE],
  [METADATA_AGENT_CAPTURE_FILES, METADATA_AGENT_CAPTURE_ROUTE],
  [REFERRAL_LINK_CAPTURE_FILES, REFERRAL_LINK_CAPTURE_ROUTE],
  [SETTINGS_CONNECTORS_CAPTURE_FILES, SETTINGS_CONNECTORS_CAPTURE_ROUTE],
  [
    new Set([
      'apps/web/components/features/dashboard/organisms/release-provider-matrix/ReleaseStateBanners.tsx',
      'apps/web/components/features/dashboard/organisms/release-provider-matrix/ReleaseStateBanners.stories.tsx',
    ]),
    RELEASES_CAPTURE_ROUTE,
  ],
  [RELEASE_ASSIGNEE_CAPTURE_FILES, RELEASE_ASSIGNEE_CAPTURE_ROUTE],
];

export function routeChangedFiles(files) {
  const changed = files.filter(
    file =>
      !UNIT_TEST_FILE.test(file) &&
      !NON_RENDERING_FILES.has(file) &&
      (UI_FILE.test(file) ||
        EXACT_CAPTURE_ROUTES.some(([captureFiles]) => captureFiles.has(file)) ||
        NATIVE_UI_FILE.test(file) ||
        PUBLIC_CARD_CAPTURE_FILE.test(file) ||
        AUTHENTICATED_SHELL_CAPTURE_FILE.test(file) ||
        /(^|\/)DESIGN\.md$/.test(file))
  );
  if (changed.length === 0)
    return {
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    };
  const routes = new Set();
  const missingCoverage = [];
  for (const file of changed) {
    const story = storyCaptureRoute(file);
    if (story) {
      routes.add(story);
      continue;
    }
    const onboarding = onboardingCaptureRoutes(file);
    if (onboarding) {
      for (const route of onboarding) routes.add(route);
      continue;
    }
    const presence = presenceCaptureRoutes(file);
    if (presence) {
      for (const route of presence) routes.add(route);
      continue;
    }
    const people = peopleCaptureRoutes(file);
    if (people) {
      for (const route of people) routes.add(route);
      continue;
    }
    // Both rendered API guides read examples, links, and version from this contract.
    if (file === 'apps/web/lib/api/v1/contract.ts') {
      routes.add('/api-versioning');
      routes.add('/developers');
      continue;
    }
    const exact = EXACT_CAPTURE_ROUTES.find(([files]) => files.has(file));
    if (exact) {
      routes.add(exact[1]);
      continue;
    }
    const work = workCaptureRouting(file);
    if (work) {
      routes.add(work.route);
      if (work.requiredState)
        missingCoverage.push({
          file,
          reason: 'missing-state-producer',
          requiredState: work.requiredState,
        });
      continue;
    }
    // Global style sources paint every surface: the public home and the
    // loaded app shell cover both themes' marketing and product chrome.
    if (GLOBAL_STYLE_SOURCE_FILES.has(file)) {
      routes.add(PUBLIC_HOME_CAPTURE_ROUTE);
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
      continue;
    }
    if (TASKS_CAPTURE_FILES.has(file)) {
      routes.add(TASKS_CAPTURE_ROUTE);
      // Product B/C change this shared fixture together with their real UI.
      if (
        file ===
        'apps/web/app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture.ts'
      ) {
        routes.add(RECORDING_TASK_CAPTURE_ROUTE);
        routes.add(EXTERNAL_TASK_CAPTURE_ROUTE);
      }
      continue;
    }
    if (LINKS_CAPTURE_FILES.has(file)) {
      routes.add(LINKS_CAPTURE_ROUTE);
      continue;
    }
    if (VALUES_CAPTURE_FILES.has(file)) {
      routes.add(VALUES_CAPTURE_ROUTE);
      continue;
    }
    if (APP_FIXTURE_SHARED_FILES.has(file)) {
      routes.add(HOME_SURVEY_CAPTURE_ROUTE);
      routes.add(LIBRARY_CATALOG_CAPTURE_ROUTE);
      routes.add(LIBRARY_WORK_CAPTURE_ROUTE);
      routes.add(METADATA_AGENT_CAPTURE_ROUTE);
      routes.add(REFERRAL_LINK_CAPTURE_ROUTE);
      routes.add(PRESENCE_CONNECTIONS_CAPTURE_ROUTE);
      routes.add(SETTINGS_CONNECTORS_CAPTURE_ROUTE);
      continue;
    }
    // The dashboard nav's rows render inside the same loaded /app/chat sidebar.
    if (DASHBOARD_NAV_ROW_FILE.test(file)) {
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
      continue;
    }
    if (routeNotFoundSurface(file, routes)) continue;
    if (routeRootChromeSurface(file, routes)) continue;
    const requiredState = CHAT_PRESENTATION_STATES.get(file);
    if (requiredState) {
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
      missingCoverage.push({
        file,
        reason: 'missing-state-producer',
        requiredState,
      });
    } else if (SIGNIN_CAPTURE_FILE.test(file)) routes.add(SIGNIN_CAPTURE_ROUTE);
    else if (DASHBOARD_NAV_FILES.has(file))
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
    else if (BOOK_FILE.test(file)) routes.add('/demo/book-landing');
    else if (PUBLIC_CARD_CAPTURE_FILE.test(file))
      routes.add(PUBLIC_CARD_CAPTURE_ROUTE);
    else if (PUBLIC_BRAND_CAPTURE_FILE.test(file))
      routes.add(PUBLIC_BRAND_CAPTURE_ROUTE);
    else if (CONTACTS_CAPTURE_FILE.test(file))
      routes.add(CONTACTS_CAPTURE_ROUTE);
    else if (AUTHENTICATED_SHELL_CAPTURE_FILE.test(file))
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
    else if (NATIVE_UI_FILE.test(file) || OPERATOR_SURFACE_FILE.test(file))
      missingCoverage.push({ file, reason: 'unsupported-surface' });
    // DSP image routing decides how profile art is sized and served.
    else if (
      /dynamic|profile|username|artist|lib\/social-icons\/|lib\/utils\/dsp-images\.ts$/i.test(
        file
      )
    )
      routes.add(profileCaptureRoute(file, PUBLIC_PROFILE_CAPTURE_ROUTE));
    else if (isAuthenticatedChatUiChange(file))
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
    else if (
      /^apps\/web\/(?:app\/(?!\((?:marketing|home)\)\/)|lib\/(?!content-records\/marketing-page\.ts$)|components\/features\/)/.test(
        file
      )
    )
      missingCoverage.push({ file, reason: 'unsupported-surface' });
    else routes.add(PUBLIC_HOME_CAPTURE_ROUTE);
  }
  return {
    shouldReview: true,
    routes: [...routes].sort((a, b) => a.localeCompare(b)),
    reason: 'ui-change',
    review_status: missingCoverage.length ? 'unavailable' : 'advisory',
    ...(missingCoverage.length ? { missingCoverage } : {}),
  };
}

export { prepareContactsCapture } from './pr-visual-contacts-capture.mjs';
export { prepareLinksCapture } from './pr-visual-links-capture.mjs';
