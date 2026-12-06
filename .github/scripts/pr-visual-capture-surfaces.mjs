// Routes a PR's changed files to the screens that prove them. To give one
// file a capture route, or to mark it as rendering nothing, add an entry to
// the visual-capture.json in its own directory (see
// pr-visual-capture-declarations.mjs). The rules below cover path families.

import { loadCaptureDeclarations } from './pr-visual-capture-declarations.mjs';
import { routeNotFoundSurface } from './pr-visual-capture-not-found.mjs';
import { onboardingCaptureRoutes } from './pr-visual-capture-onboarding.mjs';
import { routeRootChromeSurface } from './pr-visual-capture-root-chrome.mjs';
import { CONTACTS_CAPTURE_ROUTE } from './pr-visual-contacts-capture.mjs';
import {
  NATIVE_UI_FILE,
  nativeVisualSurfaceForFile,
} from './pr-visual-native-surfaces.mjs';
import { peopleCaptureRoutes } from './pr-visual-people-capture.mjs';
import {
  presenceCaptureRoutes,
  profileCaptureRoute,
} from './pr-visual-presence-route.mjs';
import { storyCaptureRoute } from './pr-visual-story-capture.mjs';
import { workCaptureRouting } from './pr-visual-work-capture.mjs';

const UI_FILE =
  /^(apps\/web\/(app|components|features|lib|public|styles|tests\/visual-qa)|packages\/ui|apps\/console\/.*screenshot|apps\/ios\/.*(View|Screen|Snapshot)|.*\.(css|scss|tsx|jsx))\/|^apps\/web\/data\/homepage\w*\.ts$/;
export const PUBLIC_HOME_CAPTURE_ROUTE = '/';
export const FOUNDER_FUNNEL_CAPTURE_ROUTE = '/renders/surfaces/founder-funnel';
export const HOME_SURVEY_CAPTURE_ROUTE = '/renders/surfaces/home-survey';
const PUBLIC_CARD_CAPTURE_ROUTE = '/card';
const PUBLIC_CARD_CAPTURE_FILE =
  /^(?:apps\/web\/app\/\(marketing\)\/card\/|apps\/web\/data\/jovieCardCopy\.ts$)/;
export const VALUES_CAPTURE_ROUTE = '/values';
const PUBLIC_BRAND_CAPTURE_ROUTE = '/brand';
const PUBLIC_BRAND_CAPTURE_FILE = /^apps\/web\/app\/brand\//;
export const PUBLIC_PROFILE_CAPTURE_ROUTE = '/demo/showcase/public-profile';
const BOOK_FILE =
  /^apps\/web\/(?:components\/features\/book\/|lib\/book-discovery\/landing\.ts$|app\/demo\/book-landing\/|app\/app\/book-preview\/)/;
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
const SIGNIN_CAPTURE_FILE =
  /^apps\/web\/components\/features\/auth\/[^/]+\.[cm]?[jt]sx?$/;
const OPERATOR_SURFACE_FILE =
  /(?:^|[/._-])(?:admin|console|ops)(?=$|[/._-])|(?:^|[/._-])(?:Admin|Console|Ops)(?=[A-Z]|$|[/._-])|[a-z0-9](?:Admin|Console|Ops)(?=[A-Z]|$|[/._-])/;
const AUTHENTICATED_SHELL_CAPTURE_FILE =
  /^(?:apps\/web\/(?:proxy|middleware)\.[cm]?[jt]s|apps\/web\/lib\/auth\/(?:gate|session|auth-session-cookies)\.[cm]?[jt]sx?|apps\/web\/lib\/db\/server\.ts|apps\/web\/app\/app(?:\/\(shell\))?\/(?:layout|loading)\.[cm]?[jt]sx?)$/i;

const UNIT_TEST_FILE =
  /^(?:(?:apps\/web\/(?:app|components|features|lib)\/|packages\/ui\/).*\.(?:test|spec)\.[cm]?[jt]sx?|apps\/(?:ios|macos)\/[A-Za-z]+Tests\/[^.]+\.swift)$/;

const DASHBOARD_NAV_ROW_FILE =
  /^apps\/web\/components\/features\/dashboard\/dashboard-nav\/[A-Z][\w-]*(?:\.(?:states\.)?stories)?\.tsx$/;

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

// Exact file to route declarations and reviewed non-rendering files live in
// the visual-capture.json beside each file (pr-visual-capture-declarations.mjs).
const DECLARED = loadCaptureDeclarations();

export function routeChangedFiles(files) {
  const changed = files.filter(
    file =>
      !UNIT_TEST_FILE.test(file) &&
      !DECLARED.nonRendering.has(file) &&
      (UI_FILE.test(file) ||
        DECLARED.routes.has(file) ||
        NATIVE_UI_FILE.test(file) ||
        nativeVisualSurfaceForFile(file) ||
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
    const nativeScreen = nativeVisualSurfaceForFile(file);
    if (nativeScreen) {
      nativeScreens.add(nativeScreen);
      continue;
    }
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
    const declared = DECLARED.routes.get(file);
    if (declared) {
      for (const route of declared.routes) routes.add(route);
      if (declared.requiredState)
        missingCoverage.push({
          file,
          reason: 'missing-state-producer',
          requiredState: declared.requiredState,
        });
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
    // The dashboard nav's rows render inside the same loaded /app/chat sidebar.
    if (DASHBOARD_NAV_ROW_FILE.test(file)) {
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
      continue;
    }
    if (routeNotFoundSurface(file, routes)) continue;
    if (routeRootChromeSurface(file, routes)) continue;
    if (SIGNIN_CAPTURE_FILE.test(file)) routes.add(SIGNIN_CAPTURE_ROUTE);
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
    ...(nativeScreens.size ? { nativeScreens: [...nativeScreens].sort() } : {}),
    reason: 'ui-change',
    review_status: missingCoverage.length ? 'unavailable' : 'advisory',
    ...(missingCoverage.length ? { missingCoverage } : {}),
  };
}

export { prepareContactsCapture } from './pr-visual-contacts-capture.mjs';
export { prepareLinksCapture } from './pr-visual-links-capture.mjs';
