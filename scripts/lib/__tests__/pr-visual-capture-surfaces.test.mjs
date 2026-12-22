import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load as loadYaml } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { prepareLaunchCapture } from '../../../.github/scripts/pr-visual-capture-launch.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { validateCaptureManifest } from '../../../.github/scripts/pr-visual-review.mjs';

describe('Contacts surface route', () => {
  it.each([
    'apps/web/app/(marketing)/card/JovieCardLanding.tsx',
    'apps/web/app/(marketing)/card/page.tsx',
    'apps/web/app/(marketing)/card/JovieCardInterestCapture.tsx',
    'apps/web/data/jovieCardCopy.ts',
  ])('captures the actual Card route for %s', file => {
    expect(routeChangedFiles([file])).toEqual({
      shouldReview: true,
      routes: ['/card'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('does not confuse unrelated card components with the Card route', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/molecules/ContentSurfaceCard.tsx',
      ]).routes
    ).toEqual(['/']);
    expect(
      routeChangedFiles(['apps/web/data/jovieCardCopy.ts.backup']).shouldReview
    ).toBe(false);
  });

  it('routes UI changes only to deterministic public surfaces', () => {
    expect(
      routeChangedFiles([
        'apps/web/app/(home)/page.tsx',
        'packages/ui/src/button.tsx',
        'docs/README.md',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('routes known profiles to the real fixture and never invents demo routes', () => {
    expect(
      routeChangedFiles(['apps/web/app/(dynamic)/[username]/page.tsx'])
    ).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/public-profile'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
    expect(routeChangedFiles(['apps/web/app/(admin)/page.tsx'])).toMatchObject({
      routes: [],
      review_status: 'unavailable',
      missingCoverage: [
        {
          file: 'apps/web/app/(admin)/page.tsx',
          reason: 'unsupported-surface',
        },
      ],
    });
    expect(routeChangedFiles(['scripts/format.mjs'])).toEqual({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });
    // The agent markdown homepage is text for crawlers, not a drawn surface.
    expect(
      routeChangedFiles(['apps/web/lib/agent/homepage-markdown.ts'])
    ).toMatchObject({ shouldReview: false, reason: 'no-ui-change' });
    // Speaker routing, Eve admission, and the chat HTTP handler return events,
    // not markup (JOV-14997, JOV-14998).
    expect(
      routeChangedFiles([
        'apps/web/app/api/chat/route.ts',
        'apps/web/lib/ovie/summer-eve-speaker.ts',
        'apps/web/lib/ovie/summer-failure.ts',
        'apps/web/lib/ovie/summer-forbidden-fallbacks.ts',
        'apps/web/lib/ovie/summer-fast-speaker.ts',
        'apps/web/lib/ovie/summer-stream.ts',
        'apps/web/lib/ovie/summer-transport.ts',
        'apps/web/lib/ovie/summer-turn-admission.ts',
      ])
    ).toMatchObject({ shouldReview: false, reason: 'no-ui-change' });
    // Stripe webhook and billing reconciliation server code (JOV-14727).
    expect(
      routeChangedFiles([
        'apps/web/app/api/cron/billing-reconciliation/route.ts',
        'apps/web/app/api/stripe/webhooks/route.ts',
        'apps/web/lib/env-server-schema.ts',
        'apps/web/lib/billing/webhook-replay.ts',
        'apps/web/lib/stripe/customer-sync/queries.ts',
        'apps/web/lib/stripe/customer-sync/types.ts',
        'apps/web/lib/stripe/customer-sync/update-status.ts',
        'apps/web/lib/stripe/webhooks/base-handler.ts',
        'apps/web/lib/stripe/webhooks/handlers/payment-handler.ts',
        'apps/web/lib/stripe/webhooks/handlers/subscription-handler.ts',
        'apps/web/lib/stripe/webhooks/reconciliation.ts',
        'apps/web/lib/stripe/webhooks/utils.ts',
        'apps/web/app/api/billing/status/route.ts',
        'apps/web/lib/billing/status-cache.ts',
      ])
    ).toMatchObject({ shouldReview: false, reason: 'no-ui-change' });
  });

  // Done-check: the exact PR26959 surface must show the selected contact rail,
  // never the homepage, at desktop and mobile capture widths.
  it('routes the Contacts detail cleanup to its actual workspace', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/dashboard/organisms/contacts-table/ContactDetailSidebar.tsx',
        'apps/web/components/features/dashboard/organisms/contacts-table/columns.tsx',
      ]).routes
    ).toEqual(['/app/contacts']);
  });

  it('routes Audience member detail rails to the existing Contacts capture', () => {
    const routing = routeChangedFiles([
      'apps/web/components/features/dashboard/organisms/audience-member-sidebar/AudienceMemberSidebar.tsx',
    ]);
    expect(routing.routes).toEqual(['/app/contacts']);
    expect(routing.missingCoverage).toBeUndefined();
  });
});

describe('Chat tool result capture', () => {
  const route = '/renders/surfaces/chat-tool-result';
  const card = 'apps/web/components/jovie/components/ChatOpsDataCard.tsx';

  it.each([
    card,
    'apps/web/components/jovie/tool-ui.tsx',
    'apps/web/lib/chat/tool-ui-registry.ts',
    'apps/web/lib/chat/tool-events.ts',
    'apps/web/lib/ovie/ops-card.ts',
    'apps/web/lib/ovie/summer-chart-cards.ts',
    'apps/web/lib/ovie/summer-chart-cards.server.ts',
  ])('captures a populated conversation for %s', file => {
    expect(routeChangedFiles([file])).toMatchObject({
      routes: [route],
      review_status: 'advisory',
    });
  });

  it('keeps unknown chat data and operator surfaces fail-closed', () => {
    const gaps = [
      'apps/web/lib/chat/unknown-card.ts',
      'apps/web/app/app/(shell)/admin/ExampleOpsPanel.tsx',
    ];
    expect(routeChangedFiles([card, ...gaps])).toMatchObject({
      routes: [route],
      review_status: 'unavailable',
      missingCoverage: gaps.map(file => ({
        file,
        reason: 'unsupported-surface',
      })),
    });
  });
});

it('admits Mac-only PRs, routes before Chromium, and preserves unavailable evidence without browser work', async () => {
  const workflow = /** @type {any} */ (
    loadYaml(readFileSync('.github/workflows/pr-visual-review.yml', 'utf8'))
  );
  const steps = workflow.jobs.capture.steps;
  const route = workflow.jobs.route.steps.find(step => step.id === 'route');
  const chromium = steps.find(
    step => step.name === 'Setup Playwright Chromium'
  );
  for (const folder of ['mac', 'macos']) {
    expect(workflow.on).toEqual({ workflow_call: null }); // every PR runs it
    expect(
      steps.findIndex(step => step.name === 'Restore changed files')
    ).toBeLessThan(steps.indexOf(chromium));
    const dir = await mkdtemp(join(tmpdir(), 'native-visual-admission-'));
    const out = join(dir, 'artifacts');
    const head = 'a'.repeat(40);
    const changed = `apps/${folder}/Jovie/ContactsView.swift`;
    const env = {
      ...process.env,
      RUNNER_TEMP: dir,
      PR_VISUAL_OUT: out,
      GITHUB_OUTPUT: join(dir, 'outputs'),
      MERGE_BASE_AVAILABLE: 'true',
      HEAD_SHA: head,
      BASE_REF: 'main',
      BASE_SHA: head,
    };
    try {
      await mkdir(out);
      await writeFile(join(dir, 'changed-files.txt'), `${changed}\n`);
      const script = route.run.match(
        /node --input-type=module - <<'NODE'\n([\s\S]*?)\nNODE/
      )[1];
      const routed = spawnSync(
        process.execPath,
        ['--input-type=module', '-e', script],
        { env, encoding: 'utf8', timeout: 10000 }
      );
      expect(routed.status, routed.stderr).toBe(0);
      const outputs = await readFile(env.GITHUB_OUTPUT, 'utf8');
      expect(outputs).toContain('has_routes=false');
      const routing = JSON.parse(
        await readFile(join(out, 'routing.json'), 'utf8')
      );
      expect(routing).toMatchObject({
        routes: [],
        review_status: 'unavailable',
        missingCoverage: [{ file: changed }],
      });
      for (const step of [
        chromium,
        ...steps.filter(step =>
          ['build', 'server', 'routed_capture'].includes(step.id)
        ),
      ]) {
        expect(step.if).toContain("needs.route.outputs.has_routes == 'true'");
      }
      const gate = steps.find(
        step => step.name === 'Enforce visual evidence (fail-closed)'
      );
      expect(gate.if).toBe('always()');
      expect(steps.find(step => step.id === 'upload').if).toBe('always()');
      const checked = spawnSync(
        process.execPath,
        ['.github/scripts/pr-visual-evidence-gate.mjs'],
        {
          env: {
            ...env,
            PR_VISUAL_EXPECTED_HEAD_SHA: head,
            BUILD_OUTCOME: 'skipped',
            SERVER_OUTCOME: 'skipped',
            CAPTURE_OUTCOME: 'skipped',
          },
          encoding: 'utf8',
          timeout: 10000,
        }
      );
      expect(checked.status).toBe(1);
      const outcome = JSON.parse(
        await readFile(join(out, 'advisory-outcome.json'), 'utf8')
      );
      expect(outcome.status).toBe('unavailable');
      expect(outcome.missingEvidence).toContain(
        `unsupported-surface:${changed}`
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('launch presentation producers', () => {
  function pageFixture({
    missing = '',
    document = '/app/library?document=00000000-0000-4000-8000-000000000203',
    takes = {},
  } = {}) {
    const events = [];
    const check = path => {
      if (missing && path.includes(missing))
        throw new Error(`Missing ${missing}`);
    };
    // What StudioTakesSheet renders per take: [enabled, aria-pressed, keepers].
    const rendered = {
      'Take 1': [true, 'true', 1],
      'Take 2': [true, 'false', 1],
      'Take 3': [false, 'false', 1],
      'Take 4': [true, null, 0],
      ...takes,
    };
    const take = path => rendered[/Take \d/.exec(path)?.[0]];
    const locator = path => ({
      filter: options =>
        locator(options?.hasText ? `${path}/${options.hasText}` : path),
      first: () => locator(path),
      count: async () => take(path)[2],
      locator: selector => locator(`${path}/${selector}`),
      getByTestId: id => locator(`${path}/${id}`),
      getByRole: (role, options) =>
        locator(`${path}/${role}:${options?.name ?? ''}`),
      getByText: text => locator(`${path}/${text}`),
      getByLabel: text => locator(`${path}/${text}`),
      waitFor: async () => check(path),
      click: async () => {
        check(path);
        events.push(path);
      },
      scrollIntoViewIfNeeded: async () => {},
      isEnabled: async () => take(path)?.[0] ?? true,
      getAttribute: async name => (name === 'href' ? document : take(path)[1]),
    });
    return { page: locator('page'), events };
  }
  it('requires the live Account identity and sessions without moving the viewport', async () => {
    const route = '/app/settings/account';
    const { page, events } = pageFixture();
    expect(await prepareLaunchCapture(page, route)).toEqual({
      state: 'account-signed-in',
      presentationOnly: true,
    });
    expect(events).toEqual([]);
    const required = ['account-identity-email', 'session-row'];
    for (const missing of required) {
      const pending = prepareLaunchCapture(
        pageFixture({ missing }).page,
        route
      );
      await expect(pending).rejects.toThrow(`Missing ${missing}`);
    }
  });

  it('selects the actual task and requires an enabled action and current document link', async () => {
    const { page, events } = pageFixture();
    expect(
      await prepareLaunchCapture(page, '/app/tasks?capture=recording-prepared')
    ).toMatchObject({
      state: 'task-recording-prepared',
      selectedTask: 'Record my release announcement',
      presentationOnly: true,
    });
    expect(events).toEqual([
      'page/tasks-workspace/Record my release announcement',
    ]);
    await expect(
      prepareLaunchCapture(
        pageFixture({ missing: 'Recording Action' }).page,
        '/app/tasks?capture=recording-prepared'
      )
    ).rejects.toThrow('Missing Recording Action');
    await expect(
      prepareLaunchCapture(
        pageFixture({
          document:
            'https://other.example/app/library?document=00000000-0000-4000-8000-000000000203',
        }).page,
        '/app/tasks?capture=recording-prepared'
      )
    ).rejects.toThrow('document link');
  });

  it('requires all takes decision states and never shows an unsaved take as settled', async () => {
    const route = '/renders/surfaces/task-recording-takes';
    const { page, events } = pageFixture();
    expect(await prepareLaunchCapture(page, route)).toEqual({
      state: 'recording-takes-decision-states',
      decisionStates: ['kept', 'saved', 'saving', 'failed'],
      presentationOnly: true,
    });
    expect(events).toEqual([]);
    for (const [take, state] of [
      ['Take 1', [true, 'false', 1]],
      ['Take 2', [true, 'true', 1]],
      ['Take 3', [true, 'false', 1]],
      ['Take 3', [false, 'true', 1]],
      ['Take 4', [false, null, 0]],
    ])
      await expect(
        prepareLaunchCapture(
          pageFixture({ takes: { [take]: state } }).page,
          route
        )
      ).rejects.toThrow(`Incorrect take decision control state: ${take}`);
    await expect(
      prepareLaunchCapture(
        pageFixture({ takes: { 'Take 4': [true, null, 1] } }).page,
        route
      )
    ).rejects.toThrow('Unsaved take was shown as a settled choice');
    for (const missing of [
      'Take 1',
      'Take 2',
      'Take 3',
      'Take 4',
      'Saving…',
      "Didn't save",
      'Retry',
    ])
      await expect(
        prepareLaunchCapture(pageFixture({ missing }).page, route)
      ).rejects.toThrow(`Missing ${missing}`);
  });

  it('does not substitute these fixtures for unrelated routes', async () => {
    const { page, events } = pageFixture();
    expect(await prepareLaunchCapture(page, '/app/chat')).toBeNull();
    expect(events).toEqual([]);
  });

  it('routes only the named account/task/studio inputs to their actual producers', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/dashboard/organisms/account-settings/ApiKeysCard.tsx',
        'apps/web/lib/queries/task-readback.ts',
        'apps/web/components/features/teleprompter-studio/StudioTakesSheet.tsx',
      ])
    ).toMatchObject({
      routes: [
        '/app/settings/account',
        '/app/tasks',
        '/renders/surfaces/task-recording-takes',
      ],
      review_status: 'advisory',
    });
    const unknown = 'apps/web/lib/tasks/new-recording-presentation.ts';
    expect(routeChangedFiles([unknown])).toMatchObject({
      review_status: 'unavailable',
      missingCoverage: [{ file: unknown, reason: 'unsupported-surface' }],
    });
  });

  it('skips reviewed server adapters but keeps neighboring client and unknown routes visible', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/auth/agent-api-key.ts',
        'apps/web/lib/actions/owner/dispatcher.ts',
        'apps/web/lib/tasks/recording-workflow.server.ts',
        'apps/web/lib/tasks/recording-attention.server.ts',
        'apps/web/lib/tasks/playbooks/materialize-release-plan.server.ts',
        'apps/web/lib/db/schema/api-keys.ts',
      ])
    ).toMatchObject({ shouldReview: false, review_status: 'skipped' });
    for (const file of [
      'apps/web/lib/auth/client.ts',
      'apps/web/lib/auth/api-key-policy.ts',
    ]) {
      expect(routeChangedFiles([file]).routes).toEqual([
        '/app/settings/account',
      ]);
    }
    const unknown = 'apps/web/app/api/auth/unreviewed/route.ts';
    expect(routeChangedFiles([unknown])).toMatchObject({
      review_status: 'unavailable',
      missingCoverage: [{ file: unknown, reason: 'unsupported-surface' }],
    });
  });

  it.each([
    '/app/settings/account',
    '/app/tasks?capture=recording-prepared',
    '/renders/surfaces/task-recording-takes',
  ])(
    'rejects an empty shell PNG for %s and accepts only its observed presentation state',
    async route => {
      const manifest = {
        routes: [route],
        viewports: { desktop: {} },
        captures: [
          {
            route,
            viewport: 'desktop',
            status: 'captured',
            path: 'actual.png',
          },
        ],
      };
      expect(validateCaptureManifest(manifest).ok).toBe(false);
      manifest.captures[0].observed = await prepareLaunchCapture(
        pageFixture().page,
        route
      );
      expect(validateCaptureManifest(manifest).ok).toBe(true);
      manifest.captures[0].observed.presentationOnly = false;
      expect(validateCaptureManifest(manifest).ok).toBe(false);
    }
  );
});

const backgroundWorkFiles = [
  'apps/web/lib/agent-os/design-reference-corpus/intake/guard.ts',
  'apps/web/lib/agent-os/design-reference-corpus/intake/run.ts',
  'apps/web/lib/agent-os/design-reference-corpus/intake/spend.ts',
  'apps/web/app/api/connectors/suggested-actions/[id]/approve/route.ts',
  'apps/web/app/api/connectors/suggested-actions/[id]/reject/route.ts',
  'apps/web/app/api/connectors/suggested-actions/[id]/revise/route.ts',
  'apps/web/app/api/dsp/catalog-scan/route.ts',
  'apps/web/app/api/dsp/matches/[id]/confirm/route.ts',
  'apps/web/app/api/link/[id]/route.ts',
  'apps/web/app/api/profile/pac-event/route.ts',
  'apps/web/app/api/promo-downloads/[id]/verify-otp/route.ts',
  'apps/web/app/api/webhooks/sms/route.ts',
  'apps/web/app/api/youtube-thumbnails/preview/route.ts',
  'apps/web/lib/blob-inspection.ts',
  'apps/web/lib/services/album-art/storage.ts',
];

it('server-side background work does not require visual capture', () => {
  expect(routeChangedFiles(backgroundWorkFiles)).toEqual({
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

it('a mixed diff still routes rendered UI and fails closed for unclassified files', () => {
  const unknown = 'apps/web/lib/services/album-art/unknown.ts';
  const result = routeChangedFiles([
    ...backgroundWorkFiles,
    'apps/web/components/features/onboarding/OnboardingChat.tsx',
    unknown,
  ]);
  expect(result.shouldReview).toBe(true);
  expect(result.routes).toEqual(['/start']);
  expect(result.missingCoverage).toEqual([
    { file: unknown, reason: 'unsupported-surface' },
  ]);
});

describe('dashboard shell profile payload capture', () => {
  it.each([
    'DashboardShellContent.tsx',
    'app-shell-route-context.tsx',
    'dashboard/actions.ts',
    'dashboard/actions/dashboard-data.ts',
    'dashboard/dashboard-shell-data.ts',
  ])('captures the loaded authenticated shell for %s', file => {
    expect(routeChangedFiles([`apps/web/app/app/(shell)/${file}`])).toEqual({
      shouldReview: true,
      routes: ['/app/chat', '/app/tasks'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});
