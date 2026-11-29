import { profileCaptureRoute } from './pr-visual-presence-route.mjs';
import { loadSurfaceRegistry } from './pr-visual-surface-registry.mjs';

const UI_FILE =
  /^(apps\/web\/(app|components|features|lib|public|styles|tests\/visual-qa)|packages\/ui|apps\/console\/.*screenshot|apps\/ios\/.*(View|Screen|Snapshot)|.*\.(css|scss|tsx|jsx))\/|^apps\/web\/data\/homepage\w*\.ts$/;
export const PUBLIC_HOME_CAPTURE_ROUTE = '/';
const PUBLIC_CARD_CAPTURE_ROUTE = '/card';
const PUBLIC_CARD_CAPTURE_FILE =
  /^(?:apps\/web\/app\/\(marketing\)\/card\/|apps\/web\/data\/jovieCardCopy\.ts$)/;
const PUBLIC_BRAND_CAPTURE_ROUTE = '/brand';
const PUBLIC_BRAND_CAPTURE_FILE = /^apps\/web\/app\/brand\//;
export const PUBLIC_PROFILE_CAPTURE_ROUTE = '/demo/showcase/public-profile';
const BOOK_FILE =
  /^apps\/web\/(?:components\/features\/book\/|lib\/book-discovery\/landing\.ts$|app\/demo\/book-landing\/)/;
export const AUTHENTICATED_CHAT_CAPTURE_ROUTE = '/app/chat';
export const CONTACTS_CAPTURE_ROUTE = '/app/contacts';
export const ACCOUNT_CAPTURE_ROUTE = '/app/settings/account';
export const TASKS_CAPTURE_ROUTE = '/app/tasks';
export const DASHBOARDS_CAPTURE_ROUTE = '/app/dashboards';
export const RECORDING_TASK_CAPTURE_ROUTE =
  '/app/tasks?capture=recording-prepared';
export const RECORDING_HOST_CAPTURE_ROUTE = '/app/tasks?capture=recording-host';
export const EXTERNAL_TASK_CAPTURE_ROUTE = '/app/tasks?capture=external-agent';
export const RELEASE_ASSIGNEE_CAPTURE_ROUTE =
  '/renders/surfaces/external-task-assignee';
export const RECORDING_TAKES_CAPTURE_ROUTE =
  '/renders/surfaces/task-recording-takes';
export const LIBRARY_CATALOG_CAPTURE_ROUTE =
  '/renders/surfaces/library-catalog';
export const METADATA_AGENT_CAPTURE_ROUTE = '/renders/surfaces/metadata-agent';
const CONTACTS_CAPTURE_FILE =
  /^(?:apps\/web\/app\/app\/\(shell\)\/(?:contacts\/|dashboard\/contacts\/)|apps\/web\/components\/features\/dashboard\/(?:organisms\/(?:contacts-table\/|ContactsManager\.)|hooks\/useContactsManager\.|molecules\/Contact(?:ListRow|DeleteConfirmDialog)\.))/;
// The public sign-in page renders every apps/web/components/features/auth/
// component a signed-out visitor sees (form, guard, branding). Capturing it
// signed out proves the form still renders after an auth-flow change.
export const SIGNIN_CAPTURE_ROUTE = '/signin';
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
// guard, not every page under the auth route group.
const AUTHENTICATED_SHELL_CAPTURE_FILE =
  /^(?:apps\/web\/(?:proxy|middleware)\.[cm]?[jt]s|apps\/web\/lib\/auth\/(?:gate|session|auth-session-cookies)\.[cm]?[jt]sx?|apps\/web\/app\/app(?:\/\(shell\))?\/layout\.[cm]?[jt]sx?)$/i;

// Exact shipped files, each certified on the pages its surface file names,
// and reviewed server-only paths. Both live one JSON file per surface or area
// (pr-visual-surface-registry.mjs) so parallel PRs don't edit the same lines.
const { nonRendering: NON_RENDERING_FILES, exactRoutes: EXACT_SURFACE_ROUTES } =
  loadSurfaceRegistry();

// Ordinary colocated tests are not a rendered surface. Stories and visual-QA
// specs remain candidates; this does not remove their actual component source.
const UNIT_TEST_FILE =
  /^(?:apps\/web\/(?:app|components|features|lib)\/|packages\/ui\/).*\.(?:test|spec)\.[cm]?[jt]sx?$/;

const DASHBOARD_NAV_ROW_FILE =
  /^apps\/web\/components\/features\/dashboard\/dashboard-nav\/[A-Z][\w-]*\.tsx$/;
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

export function routeChangedFiles(files) {
  const changed = files.filter(
    file =>
      !UNIT_TEST_FILE.test(file) &&
      !NON_RENDERING_FILES.has(file) &&
      (UI_FILE.test(file) ||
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
    const exact = EXACT_SURFACE_ROUTES.get(file);
    if (exact) {
      for (const route of exact) routes.add(route);
      continue;
    }
    // The dashboard nav's rows render inside the same loaded /app/chat sidebar.
    if (DASHBOARD_NAV_ROW_FILE.test(file)) {
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
      continue;
    }
    const requiredState = CHAT_PRESENTATION_STATES.get(file);
    if (requiredState) {
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
      missingCoverage.push({
        file,
        reason: 'missing-state-producer',
        requiredState,
      });
    } else if (SIGNIN_CAPTURE_FILE.test(file)) routes.add(SIGNIN_CAPTURE_ROUTE);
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
    else if (/dynamic|profile|username|artist|lib\/social-icons\//i.test(file))
      routes.add(profileCaptureRoute(file, PUBLIC_PROFILE_CAPTURE_ROUTE));
    else if (isAuthenticatedChatUiChange(file))
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
    else if (
      /^apps\/web\/(?:app\/(?!\((?:marketing|home)\)\/)|lib\/|components\/features\/)/.test(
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
