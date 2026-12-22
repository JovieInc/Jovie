import { renderingReviewPlan } from '../../scripts/lib/rendering-reachability.mjs';
import {
  ACCOUNT_CAPTURE_FILES,
  ACCOUNT_CAPTURE_ROUTE,
} from './pr-visual-account-capture-files.mjs';
import {
  APP_FIXTURE_SHARED_FILES,
  CHAT_TOOL_RESULT_CAPTURE_FILES,
  HOME_SURVEY_CAPTURE_FILES,
  LIBRARY_CATALOG_CAPTURE_FILES,
  METADATA_AGENT_CAPTURE_FILES,
  REFERRAL_LINK_CAPTURE_FILES,
  RELEASE_ASSIGNEE_CAPTURE_FILES,
  SETTINGS_CONNECTORS_CAPTURE_FILES,
} from './pr-visual-app-fixture-files.mjs';
import { AUTH_CAPTURE_ROUTES } from './pr-visual-auth-capture.mjs';
import { BILLING_CAPTURE_ROUTES } from './pr-visual-billing-routes.mjs';
import { routeNotFoundSurface } from './pr-visual-capture-not-found.mjs';
import { onboardingCaptureRoutes } from './pr-visual-capture-onboarding.mjs';
import { routeRootChromeSurface } from './pr-visual-capture-root-chrome.mjs';
import { routeSharedViewCapture } from './pr-visual-capture-shared-view.mjs';
import { CONTACTS_CAPTURE_ROUTE } from './pr-visual-contacts-capture.mjs';
import { DEVELOPER_CAPTURE_ROUTES } from './pr-visual-developer-routes.mjs';
import {
  FACE_APPROVALS_CAPTURE_FILES,
  FACE_APPROVALS_CAPTURE_ROUTE,
} from './pr-visual-face-approvals.mjs';
import { LINKS_CAPTURE_ROUTE } from './pr-visual-links-capture.mjs';
import { marketingLandingCaptureRoute } from './pr-visual-marketing-landing-capture.mjs';
import {
  NATIVE_UI_FILE,
  nativeVisualSurfacesForFile,
} from './pr-visual-native-surfaces.mjs';
import { NON_RENDERING_FILES } from './pr-visual-non-rendering-files.mjs';
import { peopleCaptureRoutes } from './pr-visual-people-capture.mjs';
import {
  PRESENCE_CONNECTIONS_CAPTURE_ROUTE,
  profileCaptureRoute,
  profileLinkRoutes,
} from './pr-visual-presence-route.mjs';
import { resolveStoryCaptureRoute } from './pr-visual-story-capture-resolve.mjs';
import { WAITLIST_CAPTURE_ROUTES } from './pr-visual-waitlist-capture.mjs';
import {
  LIBRARY_DOCUMENTS_CAPTURE_ROUTE,
  LIBRARY_WORK_CAPTURE_ROUTE,
  LIBRARY_WORK_SHARE_CAPTURE_ROUTE,
  workCaptureRouting,
} from './pr-visual-work-capture.mjs';
import {
  DEMO_EARNINGS_CAPTURE_FILES,
  DEMO_RELEASES_CAPTURE_FILES,
  RELEASE_TABLE_CAPTURE_FILES,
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
export const DEMO_RELEASES_CAPTURE_ROUTE = '/demo/showcase/releases';
export const AUTHENTICATED_CHAT_CAPTURE_ROUTE = '/app/chat';
export const CHAT_TOOL_RESULT_CAPTURE_ROUTE =
  '/renders/surfaces/chat-tool-result';
export { ACCOUNT_CAPTURE_ROUTE } from './pr-visual-account-capture-files.mjs';
export { CONTACTS_CAPTURE_ROUTE } from './pr-visual-contacts-capture.mjs';
export { LINKS_CAPTURE_ROUTE } from './pr-visual-links-capture.mjs';
export const TASKS_CAPTURE_ROUTE = '/app/tasks';
export const DASHBOARDS_CAPTURE_ROUTE = '/app/dashboards';
export const RECORDING_TASK_CAPTURE_ROUTE =
  '/app/tasks?capture=recording-prepared';
export const RECORDING_HOST_CAPTURE_ROUTE = '/app/tasks?capture=recording-host';
export const EXTERNAL_TASK_CAPTURE_ROUTE = '/app/tasks?capture=external-agent';
export const RELEASE_ASSIGNEE_CAPTURE_ROUTE =
  '/renders/surfaces/external-task-assignee';
export const RELEASES_CAPTURE_ROUTE = '/app/library?view=releases';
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
const OPERATOR_SURFACE_FILE =
  /(?:^|[/._-])(?:admin|console|ops)(?=$|[/._-])|(?:^|[/._-])(?:Admin|Console|Ops)(?=[A-Z]|$|[/._-])|[a-z0-9](?:Admin|Console|Ops)(?=[A-Z]|$|[/._-])/;
const AUTHENTICATED_SHELL_CAPTURE_FILE =
  /^(?:apps\/web\/(?:proxy|middleware)\.[cm]?[jt]s|apps\/web\/lib\/auth\/(?:gate|session|auth-session-cookies)\.[cm]?[jt]sx?|apps\/web\/lib\/db\/server\.ts|apps\/web\/app\/app(?:\/\(shell\))?\/(?:layout|loading)\.[cm]?[jt]sx?)$/i;
// Co-located certification declarations are data for the DS gates; the
// component beside them carries the pixels.
const CERTIFICATION_DATA_FILE = /^apps\/web\/.*\.(?:cert|screen)\.json$/;
const UNIT_TEST_FILE =
  /^(?:(?:apps\/web\/(?:app|components|features|lib)\/|packages\/ui\/).*\.(?:test|spec)\.[cm]?[jt]sx?|apps\/web\/(?:app|components|features|lib)\/.*\.test-(?:helpers|utils)\.[cm]?[jt]sx?|apps\/(?:ios|macos)\/[A-Za-z]+Tests\/[^.]+\.swift)$/;

const DASHBOARDS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/dashboards/page.tsx',
  'apps/web/components/features/views/DashboardsTable.stories.tsx',
  'apps/web/components/features/views/DashboardsTable.tsx',
]);
const TASKS_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture.ts',
  'apps/web/app/app/(shell)/tasks/TasksRoute.tsx',
  'apps/web/components/features/dashboard/tasks/TaskWorkspaceHeaderBar.tsx',
  'apps/web/components/features/dashboard/tasks/TasksPageClient.tsx',
  'apps/web/lib/entitlements/tasks-gate.ts',
  'apps/web/lib/queries/keys.ts',
  'apps/web/lib/queries/task-mutation-cache.ts',
  'apps/web/lib/queries/task-readback.ts',
  'apps/web/lib/queries/useTaskMutations.ts',
  'apps/web/lib/queries/useTasksQuery.ts',
]);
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
  'apps/web/components/features/dashboard/tasks/task-editor-feedback.ts',
]);
const RECORDING_HOST_CAPTURE_FILES = new Set([
  'apps/web/components/features/teleprompter-studio/StudioDock.stories.tsx',
  'apps/web/components/features/teleprompter-studio/StudioDock.tsx',
  'apps/web/components/features/teleprompter-studio/TeleprompterStudio.stories.tsx',
  'apps/web/components/features/teleprompter-studio/TeleprompterStudio.tsx',
  'apps/web/components/features/teleprompter-studio/TeleprompterStudioHost.tsx',
  'apps/web/components/features/teleprompter-studio/use-studio-takes.ts',
  'apps/web/lib/tasks/recording-contract.ts',
  'apps/web/lib/teleprompter/ring-light.ts',
  'apps/web/lib/teleprompter/takes/contract.ts',
  'apps/web/lib/teleprompter/types.ts',
]);
// The Host capture opens this panel to check its place, then closes it, so the
// story is what shows it.
const STUDIO_LIGHT_CAPTURE_FILES = new Set([
  'apps/web/components/features/teleprompter-studio/StudioLightPanel.stories.tsx',
  'apps/web/components/features/teleprompter-studio/StudioLightPanel.tsx',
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

// DashboardNav chrome is visible in the existing loaded /app/chat shell.
const DASHBOARD_NAV_FILE =
  'apps/web/components/features/dashboard/dashboard-nav/DashboardNav.tsx';
const DASHBOARD_NAV_FILES = new Set([
  DASHBOARD_NAV_FILE,
  ...WORK_IA_NAV_CAPTURE_FILES,
  'apps/web/components/features/dashboard/dashboard-nav/types.ts',
]);
const DASHBOARD_NAV_ROW_FILE =
  /^apps\/web\/components\/features\/dashboard\/dashboard-nav\/[A-Z][\w-]*(?:\.(?:states\.)?stories)?\.tsx$/;
const CHAT_PRESENTATION_STATES = new Map([
  ['apps/web/lib/chat/message-text.ts', 'chat-populated-thread'],
  ['apps/web/lib/chat/new-chat-intent.ts', 'chat-conversation-reset'],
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

const PRODUCT_SHOTS = 'apps/web/lib/screenshots/product-shots';
/** @type {Array<[Set<string>, string | string[]]>} */
const EXACT_CAPTURE_ROUTES = [
  ...AUTH_CAPTURE_ROUTES,
  ...BILLING_CAPTURE_ROUTES,
  ...WAITLIST_CAPTURE_ROUTES,
  ...DEVELOPER_CAPTURE_ROUTES,
  [
    new Set(['apps/web/lib/featureFlags.ts']),
    ['/artist-profiles', '/solutions/artists'],
  ],
  [
    new Set([`${PRODUCT_SHOTS}.ts`, `${PRODUCT_SHOTS}.manifest.json`]),
    '/artist-profiles',
  ],
  [DEMO_EARNINGS_CAPTURE_FILES, '/demo/showcase/earnings'],
  [
    // The releases showcase serves the same shell as the development-only hero.
    DEMO_RELEASES_CAPTURE_FILES,
    DEMO_RELEASES_CAPTURE_ROUTE,
  ],
  [
    new Set(['apps/web/app/(auth)/auth/native-complete/page.tsx']),
    NATIVE_SIGNIN_COMPLETION_CAPTURE_ROUTE,
  ],
  [
    // These files provide the loaded shell chrome and its profile payload.
    new Set([
      'apps/web/components/organisms/AppShellFrame.tsx',
      'apps/web/components/features/dashboard/organisms/DashboardHeader.tsx',
      'apps/web/app/app/(shell)/DashboardShellContent.tsx',
      'apps/web/app/app/(shell)/app-shell-route-context.tsx',
      'apps/web/app/app/(shell)/dashboard/actions.ts',
      'apps/web/app/app/(shell)/dashboard/actions/dashboard-data.ts',
      'apps/web/app/app/(shell)/dashboard/dashboard-shell-data.ts',
    ]),
    [AUTHENTICATED_CHAT_CAPTURE_ROUTE, TASKS_CAPTURE_ROUTE],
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
  [CHAT_TOOL_RESULT_CAPTURE_FILES, CHAT_TOOL_RESULT_CAPTURE_ROUTE],
  [
    new Set(['apps/web/lib/utils/date-formatting.ts']),
    [CHAT_TOOL_RESULT_CAPTURE_ROUTE, SETTINGS_CONNECTORS_CAPTURE_ROUTE],
  ],
  [
    new Set(['apps/web/lib/design-studio/registry.tsx']),
    '/demo/showcase/music-ai-command',
  ],
  [ONBOARDING_ENTRY_CAPTURE_FILES, ONBOARDING_ENTRY_CAPTURE_ROUTE],
  [DASHBOARDS_CAPTURE_FILES, DASHBOARDS_CAPTURE_ROUTE],
  [
    new Set([
      'apps/web/app/[username]/[slug]/page.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.stories.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.states.stories.tsx',
      'apps/web/app/r/[slug]/ReleaseLandingPage.surface.css',
      'apps/web/components/organisms/ReleaseLandingPage.stories.tsx',
      'apps/web/app/l/[code]/page.tsx',
      'apps/web/app/l/[code]/claim/page.tsx',
      // Storybook covers the claim list states; this route covers the shared chrome.
      'apps/web/components/features/smart-links/SmartLinkClaimView.tsx',
      'apps/web/components/features/smart-links/SmartLinkClaimView.stories.tsx',
      'apps/web/components/features/release/SmartLinkPagePrimitives.tsx',
      'apps/web/lib/growth/loop-links.ts',
    ]),
    '/jovie-screen-fixture/screen-cert-release',
  ],
  [ACCOUNT_CAPTURE_FILES, ACCOUNT_CAPTURE_ROUTE],
  [RECORDING_TASK_CAPTURE_FILES, RECORDING_TASK_CAPTURE_ROUTE],
  [RECORDING_HOST_CAPTURE_FILES, RECORDING_HOST_CAPTURE_ROUTE],
  [
    STUDIO_LIGHT_CAPTURE_FILES,
    [
      RECORDING_HOST_CAPTURE_ROUTE,
      '/iframe.html?id=features-teleprompterstudio-studiolightpanel--edges&viewMode=story',
    ],
  ],
  [RECORDING_TAKES_CAPTURE_FILES, RECORDING_TAKES_CAPTURE_ROUTE],
  [
    new Set([
      'apps/web/components/features/dashboard/tasks/task-presentation.ts',
    ]),
    EXTERNAL_TASK_CAPTURE_ROUTE,
  ],
  [LIBRARY_CATALOG_CAPTURE_FILES, LIBRARY_CATALOG_CAPTURE_ROUTE],
  [
    // The Share menu capture branches off the Work page capture, so a change to
    // it shows both the closed page and the open menu.
    new Set(['.github/scripts/pr-visual-capture-library-share.mjs']),
    [LIBRARY_WORK_CAPTURE_ROUTE, LIBRARY_WORK_SHARE_CAPTURE_ROUTE],
  ],
  [METADATA_AGENT_CAPTURE_FILES, METADATA_AGENT_CAPTURE_ROUTE],
  [REFERRAL_LINK_CAPTURE_FILES, REFERRAL_LINK_CAPTURE_ROUTE],
  [SETTINGS_CONNECTORS_CAPTURE_FILES, SETTINGS_CONNECTORS_CAPTURE_ROUTE],
  [RELEASE_TABLE_CAPTURE_FILES, RELEASES_CAPTURE_ROUTE],
  [RELEASE_ASSIGNEE_CAPTURE_FILES, RELEASE_ASSIGNEE_CAPTURE_ROUTE],
  [FACE_APPROVALS_CAPTURE_FILES, FACE_APPROVALS_CAPTURE_ROUTE],
];

// `root` exempts files no rendering root can reach; without it, nothing is.
export function routeChangedFiles(
  files,
  { fallback = true, root = null } = {}
) {
  const changed = files.filter(
    file =>
      !UNIT_TEST_FILE.test(file) &&
      !CERTIFICATION_DATA_FILE.test(file) &&
      !NON_RENDERING_FILES.has(file) &&
      (UI_FILE.test(file) ||
        EXACT_CAPTURE_ROUTES.some(([captureFiles]) => captureFiles.has(file)) ||
        NATIVE_UI_FILE.test(file) ||
        nativeVisualSurfacesForFile(file).length > 0 ||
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
  const nativeScreens = new Set();
  const missingCoverage = [];
  for (const file of changed) {
    const fileNativeScreens = nativeVisualSurfacesForFile(file);
    if (fileNativeScreens.length) {
      for (const screen of fileNativeScreens) nativeScreens.add(screen);
      continue;
    }
    const story = resolveStoryCaptureRoute(file, changed);
    if (story) {
      routes.add(story);
      if (FACE_APPROVALS_CAPTURE_FILES.has(file))
        routes.add(FACE_APPROVALS_CAPTURE_ROUTE);
      continue;
    }
    const onboarding = onboardingCaptureRoutes(file);
    if (onboarding) {
      for (const route of onboarding) routes.add(route);
      continue;
    }
    const profiles = profileLinkRoutes(file, PUBLIC_PROFILE_CAPTURE_ROUTE);
    if (profiles) {
      for (const route of profiles) routes.add(route);
      continue;
    }
    const people = peopleCaptureRoutes(file);
    if (people) {
      for (const route of people) routes.add(route);
      continue;
    }
    const exact = EXACT_CAPTURE_ROUTES.find(([files]) => files.has(file));
    if (exact) {
      for (const route of [exact[1]].flat()) routes.add(route);
      continue;
    }
    const work = workCaptureRouting(file, changed);
    if (work) {
      routes.add(work.route);
      if (work.additionalRoute) routes.add(work.additionalRoute);
      if (work.requiredState)
        missingCoverage.push({
          file,
          reason: 'missing-state-producer',
          requiredState: work.requiredState,
        });
      continue;
    }
    if (GLOBAL_STYLE_SOURCE_FILES.has(file)) {
      routes.add(PUBLIC_HOME_CAPTURE_ROUTE);
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
      continue;
    }
    if (TASKS_CAPTURE_FILES.has(file)) {
      routes.add(TASKS_CAPTURE_ROUTE);
      continue;
    }
    if (routeSharedViewCapture(file, routes)) continue;
    if (LINKS_CAPTURE_FILES.has(file)) {
      routes.add(LINKS_CAPTURE_ROUTE);
      continue;
    }
    if (VALUES_CAPTURE_FILES.has(file)) {
      routes.add(VALUES_CAPTURE_ROUTE);
      continue;
    }
    if (APP_FIXTURE_SHARED_FILES.has(file)) {
      routes.add(CHAT_TOOL_RESULT_CAPTURE_ROUTE);
      routes.add(HOME_SURVEY_CAPTURE_ROUTE);
      routes.add(LIBRARY_CATALOG_CAPTURE_ROUTE);
      routes.add(LIBRARY_DOCUMENTS_CAPTURE_ROUTE);
      routes.add(LIBRARY_WORK_CAPTURE_ROUTE);
      routes.add(METADATA_AGENT_CAPTURE_ROUTE);
      routes.add(REFERRAL_LINK_CAPTURE_ROUTE);
      routes.add(PRESENCE_CONNECTIONS_CAPTURE_ROUTE);
      routes.add(SETTINGS_CONNECTORS_CAPTURE_ROUTE);
      routes.add(RECORDING_TAKES_CAPTURE_ROUTE);
      continue;
    }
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
    else if (marketingLandingCaptureRoute(file))
      routes.add(marketingLandingCaptureRoute(file));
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
    else if (
      file === 'apps/web/components/molecules/FooterBranding.tsx' ||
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
    else if (fallback) routes.add(PUBLIC_HOME_CAPTURE_ROUTE);
    else missingCoverage.push({ file, reason: 'unsupported-surface' });
  }
  return renderingReviewPlan(root, missingCoverage, routes, nativeScreens);
}

export { prepareContactsCapture } from './pr-visual-contacts-capture.mjs';
export { prepareLinksCapture } from './pr-visual-links-capture.mjs';
