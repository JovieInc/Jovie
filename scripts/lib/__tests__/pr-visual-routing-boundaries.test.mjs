import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepareExternalCapture } from '../../../.github/scripts/pr-visual-capture-external.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { evaluateVisualEvidence } from '../../../.github/scripts/pr-visual-evidence-gate.mjs';
import { validateCaptureManifest } from '../../../.github/scripts/pr-visual-review.mjs';
import { CHAT_REGRESSION } from './pr-visual-routing-boundaries.fixtures.mjs';

test('profile readiness and shared header changes require the authenticated shell capture', () => {
  for (const files of [
    ['apps/web/lib/db/server.ts', 'apps/web/lib/db/server.test.ts'],
    ['apps/web/components/features/dashboard/organisms/DashboardHeader.tsx'],
  ]) {
    assert.deepEqual(routeChangedFiles(files), {
      shouldReview: true,
      routes: ['/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  }
});
test('Avatar and enrichment transport uses functional checks and preserves UI capture', () => {
  const backend = [
    'apps/web/app/onboarding/actions/avatar.ts',
    'apps/web/lib/ai/tools/safe-fetch-public-html.ts',
    'apps/web/lib/ingestion/avatar/http-client.ts',
    'apps/web/lib/ingestion/avatar/network-safety.ts',
    'apps/web/lib/ingestion/flows/avatar-hosting.ts',
    'apps/web/lib/ingestion/safe-fetch.ts',
    'apps/web/lib/ingestion/strategies/base/fetch.ts',
  ];
  assert.equal(routeChangedFiles(backend).shouldReview, false);
  const ui = 'apps/web/lib/ingestion/avatar/Preview.tsx';
  assert.deepEqual(routeChangedFiles([...backend, ui]).missingCoverage, [
    { file: ui, reason: 'unsupported-surface' },
  ]);
});

test('profile readiness mapping leaves unknown siblings and TSX unsupported', () => {
  for (const file of [
    'apps/web/lib/db/server.tsx',
    'apps/web/lib/db/other-server.ts',
  ]) {
    const result = routeChangedFiles(['apps/web/lib/db/server.ts', file]);
    assert.equal(result.review_status, 'unavailable');
    assert.deepEqual(result.routes, ['/app/chat']);
    assert.deepEqual(result.missingCoverage, [
      { file, reason: 'unsupported-surface' },
    ]);
  }
});

test('signup entry changes require the actual /start surface', () => {
  const files = [
    'apps/web/components/features/onboarding/OnboardingChat.tsx',
    'apps/web/components/features/onboarding/OnboardingChatEmptyIntro.tsx',
    'apps/web/components/features/onboarding/OnboardingToolArtifacts.tsx',
    'apps/web/components/features/onboarding/onboardingConversationChunks.ts',
    'apps/web/components/features/onboarding/onboardingConversationWarm.ts',
    'apps/web/lib/onboarding/tool-artifact-format.ts',
  ];
  for (const file of files) {
    assert.deepEqual(
      routeChangedFiles([file]),
      {
        shouldReview: true,
        routes: ['/start'],
        reason: 'ui-change',
        review_status: 'advisory',
      },
      file
    );
  }
});

// Non-rendering contracts, including regressions from PR #26973 (run 45972255704).
const NON_RENDERING_REGRESSION = [
  'apps/ios/Jovie/Core/ChatRepository.swift',
  'apps/ios/Jovie/Core/VoiceCaptureContracts.swift',
  'apps/ios/JovieTests/ChatRepositoryTests.swift',
  'apps/web/app/api/mobile/v1/approvals/route.ts', // JOV-16860
  'apps/web/app/api/onboarding/welcome-chat/route.ts', // JOV-16282
  'apps/web/lib/youtube-library/classify.ts', // PR27328
  'apps/web/app/app/(shell)/dashboard/tasks/task-actions.test.ts',
  'apps/web/app/app/(shell)/dashboard/tasks/task-actions.ts',
  'apps/web/lib/chat/tool-schemas.ts',
  'apps/web/lib/chat/tools/tasks.test.ts',
  'apps/web/lib/chat/tools/tasks.ts',
  'apps/web/lib/db/client/connection.ts',
  'apps/web/lib/db/client/schema-db.ts',
  'apps/web/lib/tasks/errors.ts',
  'apps/web/lib/tasks/mutation-validation.server.ts',
  'apps/web/lib/tasks/mutations.server.ts',
  'apps/web/lib/tasks/task-view.ts',
  'apps/web/lib/tasks/types.ts',
  'apps/web/lib/utils/pii-encryption.ts',
  'apps/web/lib/services/retouching/provider-gemini.ts',
];
test('non-rendering server and iOS readback changes do not request screenshots', () => {
  assert.deepEqual(routeChangedFiles(NON_RENDERING_REGRESSION), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

test('lead qualification is non-rendering and neighboring UI still fails closed', () => {
  const files = [
    'apps/web/lib/leads/buyer-signals.ts',
    'apps/web/lib/leads/public-link-observation.test.ts',
    'apps/web/lib/leads/public-link-observation.ts',
    'apps/web/lib/leads/public-link-page-parsers.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const neighbor = 'apps/web/lib/leads/LeadPreview.tsx';
  assert.deepEqual(routeChangedFiles([...files, neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
});

test('query README is repository guidance without exempting neighboring UI', () => {
  const guide = 'apps/web/lib/queries/README.md';
  assert.deepEqual(routeChangedFiles([guide]), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  assert.deepEqual(
    routeChangedFiles([guide, 'apps/web/lib/queries/useTasksQuery.ts']),
    {
      shouldReview: true,
      routes: ['/app/tasks'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
  for (const file of [
    'apps/web/lib/queries/UnknownPanel.tsx',
    'apps/web/lib/queries/OTHER.md',
  ]) {
    const routed = routeChangedFiles([guide, file]);
    assert.equal(routed.review_status, 'unavailable');
    assert.deepEqual(routed.missingCoverage, [
      { file, reason: 'unsupported-surface' },
    ]);
  }
});

test('ordinary unit tests have no independent rendered surface', () => {
  assert.equal(
    routeChangedFiles(CHAT_REGRESSION.filter(file => file.includes('.test.')))
      .shouldReview,
    false
  );
  assert.equal(
    routeChangedFiles([
      'apps/web/components/features/chat/ChatMessage.stories.tsx',
      'apps/web/tests/visual-qa/chat.spec.ts',
    ]).shouldReview,
    true
  );
});

test('mixed chat changes keep their real surface and name the unavailable interactive states', () => {
  const actual = routeChangedFiles(CHAT_REGRESSION);
  assert.deepEqual(actual.routes, [
    '/app/chat',
    '/renders/surfaces/chat-tool-result',
  ]);
  assert.equal(actual.shouldReview, true);
  assert.equal(actual.review_status, 'unavailable');
  assert.deepEqual(actual.missingCoverage, [
    {
      file: 'apps/web/lib/chat/message-text.ts',
      reason: 'missing-state-producer',
      requiredState: 'chat-populated-thread',
    },
    {
      file: 'apps/web/lib/chat/new-chat-intent.ts',
      reason: 'missing-state-producer',
      requiredState: 'chat-conversation-reset',
    },
  ]);
});

test('DashboardNav chrome uses the existing authenticated loaded shell producer', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/dashboard-nav/DashboardNav.tsx',
      'apps/web/components/features/dashboard/dashboard-nav/types.ts',
      'apps/web/app/api/chat/confirm-edit/route.ts',
    ]),
    {
      shouldReview: true,
      routes: ['/app/chat'],
      reason: 'ui-change',
      review_status: 'advisory',
    }
  );
});

test('known data modules do not create a blanket library or neighboring-file exemption', () => {
  for (const file of [
    'apps/web/lib/tasks/unknown-renderer.ts',
    'apps/web/lib/tasks/types.tsx',
    'apps/web/lib/chat/system-prompt.tsx',
    'apps/web/lib/db/client/connection-widget.tsx',
    'apps/web/lib/youtube-library/VideoPreview.tsx',
    'apps/web/app/api/unmapped/route.ts',
  ]) {
    assert.deepEqual(routeChangedFiles([file]).missingCoverage, [
      { file, reason: 'unsupported-surface' },
    ]);
  }
});

// JOV-14411 inputs render nothing: the beacon stores a sample and returns
// 204, while the Statsig lazy-load returns server-side flag decisions.
test('server-side flag decision modules are not a rendered surface', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/lib/flags/registry.ts',
      'apps/web/lib/flags/server.ts',
      'apps/web/tests/unit/lib/flags-statsig-lazy.test.ts',
    ]).reason,
    'no-ui-change'
  );
});

test('the first-dashboard beacon handler is not a rendered surface', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/api/dashboard/first-ready/route.test.ts',
      'apps/web/app/api/dashboard/first-ready/route.ts',
    ]).reason,
    'no-ui-change'
  );
});

test('the golden-path evidence ingest route is not a rendered surface', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/api/internal/ovie/golden-path-evidence/route.ts',
    ]).reason,
    'no-ui-change'
  );
});

test('certificate data modules do not exempt Ovie UI or unknown neighbors', () => {
  const files = [
    'golden-path-funnel',
    'golden-path-status',
    'prod-golden-path-ledger',
    'prod-golden-path-projection',
    'prod-golden-path-carry',
    'quality-scoreboard-producer',
  ].map(name => `apps/web/lib/ovie/certifications/${name}.ts`);
  files.push('apps/web/lib/ovie/home/company-tiles.ts');
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
  for (const file of [
    'apps/web/lib/ovie/company-history/shipping-chart.tsx',
    'apps/web/lib/ovie/certifications/golden-path-status.tsx',
    'apps/web/lib/ovie/certifications/unknown-presentation.ts',
    'apps/web/lib/ovie/home/company-tiles.tsx',
    'apps/web/lib/ovie/home/unknown-presentation.ts',
  ]) {
    const routed = routeChangedFiles([...files, file]);
    assert.equal(routed.shouldReview, true, file);
    assert.equal(routed.review_status, 'unavailable', file);
    assert.deepEqual(routed.missingCoverage, [
      { file, reason: 'unsupported-surface' },
    ]);
  }
});

test('non-rendering inputs cannot hide unsupported admin or native surfaces', () => {
  const unsupported = [
    'apps/web/app/(admin)/page.tsx',
    'apps/ios/Jovie/ContactsView.swift',
    'apps/macos/Jovie/ContactsView.swift',
  ];
  const actual = routeChangedFiles([
    ...NON_RENDERING_REGRESSION,
    ...unsupported,
    'apps/web/app/(home)/page.tsx',
  ]);
  assert.deepEqual(actual.routes, ['/']);
  assert.equal(actual.review_status, 'unavailable');
  assert.deepEqual(
    actual.missingCoverage,
    unsupported.map(file => ({
      file,
      reason: 'unsupported-surface',
    }))
  );
});

test('a successful empty-shell artifact cannot satisfy a populated-chat requirement', () => {
  const artifactDir = mkdtempSync(join(tmpdir(), 'visual-state-boundary-'));
  try {
    const head = 'a'.repeat(40);
    writeFileSync(
      join(artifactDir, 'routing.json'),
      JSON.stringify({
        ...routeChangedFiles(['apps/web/lib/chat/message-text.ts']),
        head_sha: head,
      })
    );
    writeFileSync(
      join(artifactDir, 'manifest.json'),
      JSON.stringify({
        sourceSha: head,
        routes: ['/app/chat'],
        captures: ['desktop', 'mobile'].map(viewport => ({
          route: '/app/chat',
          viewport,
          status: 'captured',
          observed: { state: 'chat-empty' },
        })),
      })
    );
    const actual = evaluateVisualEvidence({
      artifactDir,
      expectedHeadSha: head,
      stages: { build: 'success', server: 'success', capture: 'success' },
    });
    assert.equal(actual.ok, false);
    assert.equal(actual.advisory, false);
    assert.equal(actual.status, 'unavailable');
    assert.deepEqual(actual.missingEvidence, [
      'unsupported-surface:apps/web/lib/chat/message-text.ts',
    ]);
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

function externalPage({
  missingAgent = false,
  working = false,
  overflow = false,
} = {}) {
  const actions = [];
  const locator = path => ({
    filter: () => locator(path),
    first: () => locator(path),
    or: () => locator(path),
    getByTestId: id => locator(`${path}/${id}`),
    getByRole: (role, options) =>
      locator(`${path}/${role}:${String(options?.name ?? '')}`),
    getByText: text => locator(`${path}/${String(text)}`),
    waitFor: async () => {
      if (missingAgent && path.endsWith('/Agent'))
        throw new Error('Agent label missing');
    },
    isVisible: async () => !overflow,
    click: async () => actions.push(path),
    scrollIntoViewIfNeeded: async () => {},
    count: async () => (working ? 1 : 0),
  });
  return { page: locator('page'), actions };
}

const externalRoute = '/app/tasks?capture=external-agent';
const releaseAssigneeRoute = '/renders/surfaces/external-task-assignee';
test('external-assignee routing keeps the task and release renderers distinct', () => {
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/components/features/dashboard/tasks/task-presentation.ts',
      'apps/web/components/features/dashboard/release-tasks/ReleaseTaskAssigneeBadge.tsx',
    ]).routes,
    [externalRoute, releaseAssigneeRoute]
  );
  assert.deepEqual(
    routeChangedFiles([
      'apps/web/app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture.ts',
    ]).routes,
    ['/app/tasks', externalRoute, '/app/tasks?capture=recording-prepared']
  );
  assert.equal(
    routeChangedFiles([
      'apps/web/lib/tasks/agent-execution.server.ts',
      'apps/web/lib/actions/task-agents/http.ts',
    ]).shouldReview,
    false
  );
  assert.equal(
    routeChangedFiles(['apps/web/lib/tasks/agent-execution-presentation.ts'])
      .review_status,
    'unavailable'
  );
});

test('actual All task consumers must show Agent and Not Started without a working claim', async () => {
  const fixture = externalPage();
  const observed = await prepareExternalCapture(fixture.page, externalRoute);
  assert.equal(observed.state, 'task-external-assignee');
  assert.equal(observed.assignee, 'Agent');
  assert.equal(observed.execution, 'not-started');
  assert.equal(fixture.actions.length, 1);
  assert.match(fixture.actions[0], /tab:/);
  await assert.rejects(
    prepareExternalCapture(
      externalPage({ missingAgent: true }).page,
      externalRoute
    ),
    /Agent label missing/
  );
  await assert.rejects(
    prepareExternalCapture(externalPage({ working: true }).page, externalRoute),
    /Assignment alone/
  );
});

test('narrow task headers select All through the existing overflow menu', async () => {
  const fixture = externalPage({ overflow: true });
  await prepareExternalCapture(fixture.page, externalRoute);
  assert.equal(fixture.actions.length, 2);
  assert.match(fixture.actions[0], /More tabs/);
  assert.match(fixture.actions[1], /menuitemradio:/);
});

test('release badge presentation is read-only and does not imply task execution', async () => {
  const fixture = externalPage();
  const observed = await prepareExternalCapture(
    fixture.page,
    releaseAssigneeRoute
  );
  assert.deepEqual(observed, {
    state: 'release-external-assignee',
    assignee: 'Agent',
    presentationOnly: true,
  });
  assert.deepEqual(fixture.actions, []);
  assert.equal(await prepareExternalCapture(fixture.page, '/app/chat'), null);
});

test('external captures cannot be certified by empty-shell PNGs or a wrong assignee', async () => {
  for (const route of [externalRoute, releaseAssigneeRoute]) {
    const manifest = {
      routes: [route],
      viewports: { desktop: {} },
      captures: [
        { route, viewport: 'desktop', status: 'captured', path: 'actual.png' },
      ],
    };
    assert.equal(validateCaptureManifest(manifest).ok, false);
    manifest.captures[0].observed = await prepareExternalCapture(
      externalPage().page,
      route
    );
    assert.equal(validateCaptureManifest(manifest).ok, true);
    manifest.captures[0].observed.assignee = 'Me';
    assert.equal(validateCaptureManifest(manifest).ok, false);
  }
});

test('the dialog focus trap hook is behavior, not paint', () => {
  const files = ['apps/web/lib/a11y/modal-focus-boundary.ts'];
  assert.equal(routeChangedFiles(files).shouldReview, false);
});

test('other content-record files stay unsupported surfaces', () => {
  assert.deepEqual(
    routeChangedFiles(['apps/web/lib/content-records/kind.ts']).missingCoverage,
    [
      {
        file: 'apps/web/lib/content-records/kind.ts',
        reason: 'unsupported-surface',
      },
    ]
  );
});

test('runtime database proof modules do not exempt nearby presentation', () => {
  const files = [
    'apps/web/app/api/health/db/route.ts',
    'apps/web/lib/startup/db-host-guard.ts',
    'apps/web/lib/startup/database-isolation-proof.ts',
  ];
  assert.equal(routeChangedFiles(files).reason, 'no-ui-change');
  for (const file of [
    'apps/web/lib/startup/database-status.tsx',
    'apps/web/lib/startup/unknown-presentation.ts',
  ]) {
    const result = routeChangedFiles([...files, file]);
    assert.equal(result.shouldReview, true);
    const expected = [{ file, reason: 'unsupported-surface' }];
    assert.deepEqual(result.missingCoverage, expected);
  }
});

test('comp card storage has no rendered surface', () => {
  const route = routeChangedFiles([
    'apps/web/lib/db/schema/creator-comp-cards.ts',
  ]);
  assert.equal(route.shouldReview, false);
  assert.equal(route.review_status, 'skipped');
});
