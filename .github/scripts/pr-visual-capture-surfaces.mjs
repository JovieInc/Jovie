import { NON_RENDERING_FILES } from './pr-visual-non-rendering-files.mjs';

const UI_FILE =
  /^(apps\/web\/(app|components|features|lib|public|styles|tests\/visual-qa)|packages\/ui|apps\/console\/.*screenshot|apps\/ios\/.*(View|Screen|Snapshot)|.*\.(css|scss|tsx|jsx))\//;
export const PUBLIC_HOME_CAPTURE_ROUTE = '/';
const PUBLIC_CARD_CAPTURE_ROUTE = '/card';
const PUBLIC_CARD_CAPTURE_FILE =
  /^(?:apps\/web\/app\/\(marketing\)\/card\/|apps\/web\/data\/jovieCardCopy\.ts$)/;
const PUBLIC_BRAND_CAPTURE_ROUTE = '/brand';
const PUBLIC_BRAND_CAPTURE_FILE = /^apps\/web\/app\/brand\//;
export const PUBLIC_PROFILE_CAPTURE_ROUTE = '/demo/showcase/public-profile';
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

// Ordinary colocated tests are not a rendered surface. Stories and visual-QA
// specs remain candidates; this does not remove their actual component source.
const UNIT_TEST_FILE =
  /^(?:apps\/web\/(?:app|components|features|lib)\/|packages\/ui\/).*\.(?:test|spec)\.[cm]?[jt]sx?$/;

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
  'apps/web/lib/queries/keys.ts',
  'apps/web/lib/queries/task-mutation-cache.ts',
  'apps/web/lib/queries/task-readback.ts',
  'apps/web/lib/queries/useTaskMutations.ts',
  'apps/web/lib/queries/useTasksQuery.ts',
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

// App components the capture renders with explicit fixture state through
// /renders/surfaces/[surface] (lib/screen-cert/app-render-surfaces.ts).
const LIBRARY_CATALOG_CAPTURE_FILES = new Set([
  'apps/web/components/features/library/library-catalog-columns.tsx',
  'apps/web/lib/screen-cert/LibraryCatalogRenderFixture.tsx',
]);
const METADATA_AGENT_CAPTURE_FILES = new Set([
  'apps/web/components/features/dashboard/release-tasks/MetadataAgentPanel.tsx',
  'apps/web/lib/screen-cert/MetadataAgentRenderFixture.tsx',
]);
const APP_FIXTURE_SHARED_FILES = new Set([
  'apps/web/lib/screen-cert/AppRenderSurface.tsx',
  'apps/web/lib/screen-cert/app-render-surfaces.ts',
]);

// DashboardNav chrome is visible in the existing loaded /app/chat shell.
const DASHBOARD_NAV_FILE =
  'apps/web/components/features/dashboard/dashboard-nav/DashboardNav.tsx';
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

const GLOBAL_STYLE_SOURCE_FILES = new Set([
  'apps/web/app/globals.css',
  'apps/web/lib/brand/tokens.ts',
]);

// Exact shipped files, each certified on the one signed-in page it renders.
/** @type {Array<[Set<string>, string]>} */
const EXACT_CAPTURE_ROUTES = [
  [DASHBOARDS_CAPTURE_FILES, DASHBOARDS_CAPTURE_ROUTE],
  [ACCOUNT_CAPTURE_FILES, ACCOUNT_CAPTURE_ROUTE],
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
  [RELEASE_ASSIGNEE_CAPTURE_FILES, RELEASE_ASSIGNEE_CAPTURE_ROUTE],
];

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
    const exact = EXACT_CAPTURE_ROUTES.find(([files]) => files.has(file));
    if (exact) {
      routes.add(exact[1]);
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
    if (APP_FIXTURE_SHARED_FILES.has(file)) {
      routes.add(LIBRARY_CATALOG_CAPTURE_ROUTE);
      routes.add(METADATA_AGENT_CAPTURE_ROUTE);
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
    else if (file === DASHBOARD_NAV_FILE)
      routes.add(AUTHENTICATED_CHAT_CAPTURE_ROUTE);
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
      routes.add(PUBLIC_PROFILE_CAPTURE_ROUTE);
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

/** Prove the actual populated Contacts table and selected detail rail.
 * Uses the existing reserved screen-cert fixture served by the real app API;
 * this never intercepts a response or edits/saves a contact.
 */
export async function prepareContactsCapture(page, { timeout = 30_000 } = {}) {
  const visible = locator => locator.filter({ visible: true }).first();
  await visible(page.getByTestId('contacts-workspace')).waitFor({
    state: 'visible',
    timeout,
  });
  const table = visible(page.getByTestId('contacts-table'));
  await table.waitFor({ state: 'visible', timeout });
  await visible(
    table
      .getByTestId('contacts-toolbar-count')
      .filter({ hasText: /^[1-9]\d* contacts?$/ })
  ).waitFor({ state: 'visible', timeout });
  const row = table
    .getByRole('row')
    .filter({ has: page.getByRole('cell') })
    .first();
  const identity = row
    .locator('[data-table-person-cell] .system-b-table-primary-text')
    .first();
  await identity.waitFor({ state: 'visible', timeout });
  const selectedContact = (await identity.innerText()).trim();
  if (!selectedContact)
    throw new Error(
      'Contacts coverage unavailable: populated contact identity missing'
    );
  await row.click({ timeout });
  const header = visible(page.getByTestId('contact-detail-entity-header'));
  await header.waitFor({ state: 'visible', timeout });
  await header
    .getByText(selectedContact, { exact: true })
    .first()
    .waitFor({ state: 'visible', timeout });
  return { state: 'contacts-selected-detail', selectedContact };
}
