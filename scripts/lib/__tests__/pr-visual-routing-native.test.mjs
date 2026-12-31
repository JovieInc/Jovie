import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { nativeVisualSurfaces } from '../../../.github/scripts/pr-visual-native-surfaces.mjs';
import { SCREEN_REGISTRY } from '../../invariants/screen-registry.mjs';

// Split from pr-visual-routing-boundaries.test.mjs to stay under the size-500 guard.

// The offline, failed and blocked states have their own test file.
const plainScreens = result =>
  result.nativeScreens.filter(
    name => !nativeVisualSurfaces[name].test?.startsWith('StateVisualUITests/')
  );

test('iOS telemetry and its unit suites leave real native views subject to capture', () => {
  const files = [
    'apps/ios/Jovie/Core/Observability/Observability.swift',
    'apps/ios/Jovie/Core/Observability/ObservabilityTypes.swift',
    'apps/ios/JovieTests/AppStateTests.swift',
    'apps/ios/JovieTests/MobileChatContentParserTests.swift',
    'apps/ios/JovieTests/ObservabilityTests.swift',
    'apps/ios/JovieTests/PostIdentityChatMeasurementTests.swift',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const view = 'apps/ios/Jovie/Features/Dashboard/DashboardView.swift';
  assert.deepEqual(routeChangedFiles([...files, view]).missingCoverage, [
    { file: view, reason: 'unsupported-surface' },
  ]);
});

test('vlog recording-day changes require their native Work capture', () => {
  for (const file of [
    'apps/ios/Jovie/App/AppRouteManifest.swift',
    'apps/ios/Jovie/Features/Library/LibraryCollectionControls.swift',
  ]) {
    const routing = routeChangedFiles([file]);
    assert.deepEqual(
      routing.nativeScreens,
      ['ios-library-recording-day'],
      file
    );
    assert.equal(routing.missingCoverage, undefined);
    assert.deepEqual(routing.routes, []);
  }
});

// Exact reviewed HTTP, SQL and lease modules; neighboring renderers stay gated.
const NATIVE_TASK_BACKEND_FILES = [
  'apps/web/lib/actions/fleet/dispatcher.ts',
  'apps/web/lib/actions/fleet/worker-identity.ts',
  'apps/web/lib/actions/task-agents/authority.server.ts',
  'apps/web/lib/actions/task-agents/discovery.ts',
  'apps/web/lib/actions/task-agents/http.ts',
  'apps/web/lib/actions/task-agents/operations.server.ts',
  'apps/web/lib/db/fleet-task-scope.ts',
  'apps/web/lib/db/schema/enums.ts',
  'apps/web/lib/db/schema/tasks.ts',
  'apps/web/lib/tasks/agent-assignment-contract.ts',
  'apps/web/lib/tasks/agent-assignment-workflow.server.ts',
  'apps/web/lib/tasks/agent-assignment.server.ts',
  'apps/web/lib/tasks/agent-connection-state.server.ts',
  'apps/web/lib/tasks/agent-connections.server.ts',
  'apps/web/lib/tasks/agent-execution-state.server.ts',
  'apps/web/lib/tasks/agent-execution.server.ts',
  'apps/web/lib/tasks/agent-mutation-guard.server.ts',
  'apps/web/lib/tasks/agent-results.server.ts',
  'apps/web/lib/tasks/agent-retirement.server.ts',
  'apps/web/lib/tasks/task-move-helpers.server.ts',
  'apps/web/lib/tasks/task-update.ts',
];

test('native authority and task execution modules have no standalone rendered surface', () => {
  assert.deepEqual(routeChangedFiles(NATIVE_TASK_BACKEND_FILES), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

test('reviewed native backend paths do not exempt neighboring presentation', () => {
  for (const file of [
    'apps/web/lib/tasks/agent-execution-presentation.ts',
    'apps/web/lib/actions/task-agents/status-chip.tsx',
    'apps/web/lib/db/fleet-task-widget.tsx',
  ]) {
    assert.deepEqual(
      routeChangedFiles([...NATIVE_TASK_BACKEND_FILES, file]).missingCoverage,
      [{ file, reason: 'unsupported-surface' }]
    );
  }
});

test('native backend entries cannot suppress actual external-assignee renderers', () => {
  for (const file of [
    'apps/web/components/features/dashboard/tasks/task-presentation.ts',
    'apps/web/components/features/dashboard/release-tasks/ReleaseTaskAssigneeBadge.tsx',
  ]) {
    assert.equal(
      routeChangedFiles([...NATIVE_TASK_BACKEND_FILES, file]).shouldReview,
      true
    );
  }
});

// Exact unsupported input from PR26995 (JOV-13012): the send-block predicate
// for synthetic canary mailboxes. Pure string logic, no rendered surface.
test('email address predicates have no standalone rendered surface', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/lib/utils/email.ts',
      'apps/web/lib/auth/email-otp-sender.test.ts',
      'apps/web/tests/lib/utils/email.test.ts',
    ]),
    {
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    }
  );
  const neighbor = 'apps/web/lib/utils/email-preview.tsx';
  assert.deepEqual(
    routeChangedFiles(['apps/web/lib/utils/email.ts', neighbor])
      .missingCoverage,
    [{ file: neighbor, reason: 'unsupported-surface' }]
  );
});

// Exact unsupported input from PR27062: the test-account lease service, its
// cron-bearer routes and the scheduled cleanup job. HTTP and SQL only; the
// proof tests in lib/accounts/test-account-lease.test.ts certify behavior.
test('test-account lease and cleanup files have no rendered surface', () => {
  const files = [
    'apps/web/app/api/cron/cleanup-dogfood-accounts/route.ts',
    'apps/web/app/api/cron/frequent/route.ts',
    'apps/web/app/api/internal/test-accounts/release/route.ts',
    'apps/web/app/api/internal/test-accounts/route.ts',
    'apps/web/lib/accounts/dogfood-tmp-cleanup.ts',
    'apps/web/lib/accounts/test-account-cleanup-run.server.ts',
    'apps/web/lib/accounts/test-account-lease-access.ts',
    'apps/web/lib/accounts/test-account-lease-client.ts',
    'apps/web/lib/accounts/test-account-lease.ts',
    'apps/web/lib/api/cron-bearer-access.ts',
    'apps/web/lib/cron/outreach-batch-size.ts',
    'apps/web/lib/db/schema/test-account-leases.ts',
    'apps/web/lib/privacy/data-classes.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/web/lib/accounts/test-account-panel.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('test-account grant files and the admin expiry reads have no rendered surface', () => {
  const files = [
    'apps/web/app/api/cron/billing-reconciliation/route.ts',
    'apps/web/app/api/dashboard/retargeting/ad-creative/route.tsx',
    'apps/web/app/onboarding/actions/connect-spotify.ts',
    'apps/web/lib/accounts/test-account-grant-command.ts',
    'apps/web/lib/accounts/test-account-grant-revoke.ts',
    'apps/web/lib/accounts/test-account-grants.ts',
    'apps/web/lib/admin/effective-admin.ts',
    'apps/web/lib/admin/role-cache.ts',
    'apps/web/lib/admin/roles.ts',
    'apps/web/lib/auth/dev-test-auth.server.ts',
    'apps/web/lib/auth/proxy-state.ts',
    'apps/web/lib/db/queries/shared.ts',
    'apps/web/lib/db/schema/auth.ts',
    'apps/web/lib/db/schema/test-account-grants.ts',
    'apps/web/lib/stripe/customer-sync/types.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

// JOV-9959: fixture plans, SQL reconciliation and DB custody have no renderer.
// Their PGlite/guard suites and exact-deployment canary prove the behavior.
const STAGING_FIXTURE_BACKEND_FILES = [
  'apps/web/lib/synthetic/crawl-content-fixture.server.ts',
  'apps/web/lib/synthetic/crawl-content-fixture.ts',
  'apps/web/lib/synthetic/staging-release-fixture.ts',
];

test('staging fixture backend modules have no standalone rendered surface', () => {
  assert.deepEqual(routeChangedFiles(STAGING_FIXTURE_BACKEND_FILES), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

test('fixture classification retains failures for unknown neighboring presentation', () => {
  for (const file of [
    'apps/web/lib/synthetic/crawl-content-presentation.ts',
    'apps/web/lib/synthetic/staging-release-fixture-panel.tsx',
    'apps/web/lib/synthetic/staging-release-fixture.tsx',
  ]) {
    assert.deepEqual(
      routeChangedFiles([...STAGING_FIXTURE_BACKEND_FILES, file])
        .missingCoverage,
      [{ file, reason: 'unsupported-surface' }]
    );
  }
});

test('fixture classification cannot suppress the actual public profile renderer', () => {
  const result = routeChangedFiles([
    ...STAGING_FIXTURE_BACKEND_FILES,
    'apps/web/app/[username]/page.tsx',
  ]);
  assert.equal(result.shouldReview, true);
  assert.deepEqual(result.routes, ['/demo/showcase/public-profile']);
  assert.equal(result.missingCoverage, undefined);
});

test('MeetingNotes SPM library is non-rendering; macOS app Swift stays gated', () => {
  const library = [
    'apps/macos/MeetingNotes/Package.swift',
    'apps/macos/MeetingNotes/Sources/MeetingNotesCore/DualChannelMixer.swift',
    'apps/macos/MeetingNotes/Tests/MeetingNotesCoreTests/DualChannelMixerTests.swift',
  ];
  assert.deepEqual(routeChangedFiles(library), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  const neighbor = 'apps/macos/JovieMac/RootView.swift';
  assert.deepEqual(routeChangedFiles([...library, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('native test-target sources render nothing, app Swift stays gated', () => {
  const tests = [
    'apps/ios/JovieTests/ObservabilityTests.swift',
    'apps/ios/JovieUITests/JovieUITests.swift',
    'apps/macos/JovieMacTests/AppShellTests.swift',
  ];
  assert.equal(routeChangedFiles(tests).shouldReview, false);
  for (const file of [
    'apps/ios/Jovie/Features/AppShell/UnmappedView.swift',
    'apps/macos/JovieMac/RootView.swift',
    'apps/ios/JovieTests/../Jovie/RootView.swift',
  ]) {
    assert.deepEqual(routeChangedFiles([...tests, file]).missingCoverage, [
      { file, reason: 'unsupported-surface' },
    ]);
  }
});

test('the login harness and JovieKit login files require the login screenshot', () => {
  const kit = 'apps/ios/Packages/JovieKit';
  const files = [
    'apps/ios/Jovie/App/UITestHarnessViews.swift',
    `${kit}/Sources/JovieKit/GoogleMark.swift`,
    `${kit}/Sources/JovieKit/LoginModels.swift`,
    `${kit}/Sources/JovieKit/PhotoLoginScreen.swift`,
    `${kit}/Tests/JovieKitTests/PhotoLoginTests.swift`,
  ];
  for (const file of files) {
    const result = routeChangedFiles([file]);
    assert.deepEqual(result.nativeScreens, ['ios-login'], file);
    assert.equal(result.missingCoverage, undefined);
  }
  const surface = nativeVisualSurfaces['ios-login'];
  assert.equal(
    surface.test,
    'LoginUITests/testLoginRestingScreenOffersEveryMethod'
  );
  assert.equal(surface.attachment, 'login-rest');
  const neighbor = `${kit}/Sources/JovieKit/UnmappedView.swift`;
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('the transcript and video proposal require the in-chat video capture', () => {
  for (const source of [
    'Chat/MobileChatView',
    'Teleprompter/TeleprompterProposal',
  ]) {
    const result = routeChangedFiles([
      `apps/ios/Jovie/Features/${source}.swift`,
    ]);
    assert.deepEqual(
      plainScreens(result),
      source === 'Chat/MobileChatView'
        ? ['ios-approval-flow', 'ios-chat-video', 'ios-shared-bar']
        : ['ios-chat-video']
    );
    assert.equal(result.missingCoverage, undefined);
  }
});

test('the app shell drawer captures with the shell screen (JOV-17735)', () => {
  const result = routeChangedFiles([
    'apps/ios/Jovie/Features/AppShell/AppShellLeftDrawer.swift',
  ]);
  assert.deepEqual(result.nativeScreens, ['ios-shell']);
  assert.deepEqual(result.missingCoverage ?? [], []);
});

test('iOS app Swift selects native screenshots without starting browser capture', () => {
  const result = routeChangedFiles([
    'apps/ios/Jovie/Features/AppShell/AppShellView.swift',
    'apps/ios/Jovie/Features/Library/LibrarySurfaceView.swift',
    'apps/ios/Jovie/Features/Photos/PhotoSwipeView.swift',
  ]);
  assert.equal(result.shouldReview, true);
  assert.deepEqual(result.routes, []);
  assert.deepEqual(result.nativeScreens, [
    'ios-audience',
    'ios-audience-375',
    'ios-audience-large-text',
    'ios-audience-loading',
    'ios-audience-loading-375',
    'ios-audience-loading-large-text',
    'ios-empty-work',
    'ios-library',
    'ios-library-item',
    'ios-library-no-catalog',
    'ios-library-photos',
    'ios-search-miss',
    'ios-shell',
  ]);
  assert.equal(result.missingCoverage, undefined);
});

test('JOV-17976: Work without samples and the entity rail each show their screen', () => {
  const result = routeChangedFiles([
    'apps/ios/Jovie/App/LaunchFixtures.swift',
    'apps/ios/Jovie/App/RootView.swift',
    'apps/ios/Jovie/Features/AppShell/EntityContextSheet.swift',
  ]);
  assert.deepEqual(plainScreens(result), [
    'ios-approval-flow',
    'ios-audience',
    'ios-audience-375',
    'ios-audience-large-text',
    'ios-audience-loading',
    'ios-audience-loading-375',
    'ios-audience-loading-large-text',
    'ios-empty-audience',
    'ios-empty-calendar',
    'ios-empty-inbox',
    'ios-empty-work',
    'ios-entity-rail',
    'ios-failed-calendar',
    'ios-film-failed',
    'ios-film-together',
    'ios-library-no-catalog',
    'ios-locked',
    'ios-microphone-off',
    'ios-public-profile',
    'ios-public-profile-375',
    'ios-public-profile-large-text',
    'ios-public-profile-scrolled',
    'ios-search-miss',
    'ios-shared-bar',
  ]);
  assert.equal(result.missingCoverage, undefined);
});

test('vlog collaboration changes require a capture of the invitation sheet', () => {
  const routing = routeChangedFiles([
    'apps/ios/Jovie/Features/AppShell/VlogCollaborationSheet.swift',
  ]);
  assert.equal(routing.shouldReview, true);
  assert.deepEqual(routing.nativeScreens, [
    'ios-film-failed',
    'ios-film-together',
    'ios-vlog-collaboration',
  ]);
  assert.deepEqual(routing.routes, []);
  assert.equal(routing.missingCoverage, undefined);
});

// JOV-16988: the registered ios.settings screen (screen-registry.mjs) had no
// native visual-surface producer, so a SettingsView change routed to
// unsupported-surface and the fail-closed gate rejected a real iOS UI change.
test('Settings changes select the native settings screenshot', () => {
  const result = routeChangedFiles([
    'apps/ios/Jovie/Features/Settings/SettingsView.swift',
  ]);
  assert.equal(result.shouldReview, true);
  assert.deepEqual(result.routes, []);
  assert.deepEqual(plainScreens(result), ['ios-settings']);
  assert.equal(result.missingCoverage, undefined);
});

// The registry names each screen's capture owner. A screen whose owner has no
// surface routes to unsupported-surface, so the fail-closed visual gate rejects
// even a correct change to it. These four are still uncovered; registering a
// new iOS screen without a surface now fails here instead of at merge time.
const UNCAPPED_IOS_SCREENS = new Set([
  'ios.dashboard',
  'ios.chat',
  'ios.teleprompter',
  'ios.inbox',
]);

test('registered iOS screens name a native capture surface', () => {
  const captured = new Set(Object.keys(nativeVisualSurfaces));
  for (const entry of SCREEN_REGISTRY) {
    if (entry.platform !== 'ios' || entry.excluded) continue;
    if (!entry.owner.startsWith('ios-')) continue;
    if (UNCAPPED_IOS_SCREENS.has(entry.id)) continue;
    assert.ok(
      captured.has(entry.owner),
      `${entry.id} is registered with owner ${entry.owner}, which has no native capture surface`
    );
  }
});

test('capture surfaces name real iOS source files', () => {
  for (const [screen, surface] of Object.entries(nativeVisualSurfaces)) {
    if (surface.platform === 'macos') continue;
    for (const file of surface.files) {
      assert.ok(
        (file.startsWith('apps/ios/Packages/') && existsSync(file)) ||
          (/^apps\/ios\/Jovie(?:UI)?Tests\/[^/]+\.swift$/.test(file) &&
            existsSync(file)) ||
          existsSync(`apps/ios/Jovie/Features/${file}`) ||
          existsSync(`apps/ios/Jovie/${file}`),
        `${screen} names ${file}, which is not an iOS source file`
      );
    }
  }
});

test('Calendar changes select the native screenshot without a browser route', () => {
  const result = routeChangedFiles([
    'apps/ios/Jovie/Features/Calendar/CalendarSurfaceView.swift',
  ]);
  assert.equal(result.shouldReview, true);
  assert.deepEqual(result.routes, []);
  assert.deepEqual(plainScreens(result), [
    'ios-calendar',
    'ios-empty-calendar',
    'ios-failed-calendar',
  ]);
  assert.equal(result.missingCoverage, undefined);
});

test('Flash Gateway attribution uses functional proofs while adjacent UI still routes', () => {
  const files = [
    'apps/web/lib/ai/sdk.ts',
    'apps/web/lib/ai/telemetry.ts',
    'apps/web/lib/ai/web-ai-health.ts',
    'apps/web/lib/interviews/summarize.ts',
    'apps/web/lib/playlists/generate-concept.ts',
    'apps/web/lib/release-tasks/classify-task-cluster.ts',
  ];
  assert.equal(routeChangedFiles(files).shouldReview, false);
  const neighbor = 'apps/web/lib/ai/unregistered-presentation.ts';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('push-device enrollment is non-rendering while adjacent native views still require evidence', () => {
  const files = [
    'apps/ios/Jovie/Core/APIClient.swift',
    'apps/web/app/api/mobile/v1/push-devices/route.ts',
    'apps/web/lib/db/schema/ios-push-devices.ts',
    'apps/web/lib/notifications/ios-push-devices.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const view = 'apps/ios/Jovie/Features/Dashboard/DashboardView.swift';
  assert.deepEqual(routeChangedFiles([...files, view]).missingCoverage, [
    { file: view, reason: 'unsupported-surface' },
  ]);
});

test('the shared iOS theme requires a screenshot of the library item actions', () => {
  const routing = routeChangedFiles([
    'apps/ios/Jovie/DesignSystem/JovieTheme.swift',
  ]);
  assert.ok(routing.nativeScreens?.includes('ios-library-item'));
  assert.equal(routing.missingCoverage, undefined);
});
