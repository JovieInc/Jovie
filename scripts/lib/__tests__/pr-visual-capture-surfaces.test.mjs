import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareLaunchCapture } from '../../../.github/scripts/pr-visual-capture-launch.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { loadNonRenderingFiles } from '../../../.github/scripts/pr-visual-non-rendering-files.mjs';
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

describe('launch presentation producers', () => {
  function pageFixture({
    missing = '',
    document = '/app/library?document=00000000-0000-4000-8000-000000000203',
  } = {}) {
    const events = [];
    const check = path => {
      if (missing && path.includes(missing))
        throw new Error(`Missing ${missing}`);
    };
    const locator = path => ({
      path,
      filter: () => locator(path),
      first: () => locator(path),
      or: other => locator(`${path}|${other.path}`),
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
      isEnabled: async () => true,
      getAttribute: async name => (name === 'href' ? document : null),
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
    // The row is in the page list, or in the sidebar on desktop (JOV-17988).
    expect(events).toEqual([
      'page/tasks-workspace/Record my release announcement|page/tasks-contextual-index/Record my release announcement',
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

  it('skips listed database schemas but still reports a new one (JOV-17895)', () => {
    expect(
      routeChangedFiles([
        'apps/web/lib/db/schema/analytics.ts',
        'apps/web/lib/db/schema/content.ts',
        'apps/web/lib/db/schema/youtube-library.ts',
      ])
    ).toMatchObject({ shouldReview: false, review_status: 'skipped' });
    const unknown = 'apps/web/lib/db/schema/unreviewed.ts';
    expect(routeChangedFiles([unknown])).toMatchObject({
      review_status: 'unavailable',
      missingCoverage: [{ file: unknown, reason: 'unsupported-surface' }],
    });
  });

  it.each(['/app/settings/account', '/app/tasks?capture=recording-prepared'])(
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
    'dashboard/DashboardDataContext.tsx',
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

describe('non-rendering area lists', () => {
  it('keeps paths out of the shared loader', () => {
    const loader = readFileSync(
      join(
        import.meta.dirname,
        '../../../.github/scripts/pr-visual-non-rendering-files.mjs'
      ),
      'utf8'
    );
    expect(loader).not.toMatch(/['"](?:apps|packages)\//);
  });

  it('discovers every sibling list and rejects a malformed one', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'non-rendering-'));
    const area = (name, source) =>
      writeFileSync(
        join(directory, `pr-visual-non-rendering-${name}.mjs`),
        source
      );
    try {
      await expect(loadNonRenderingFiles(directory)).rejects.toThrow(
        'No non-rendering area lists'
      );
      area('one', "export const ONE = ['a.ts', 'b.ts'];");
      area('two', "export const TWO = new Set(['b.ts', 'c.ts']);");
      expect([...(await loadNonRenderingFiles(directory))]).toEqual([
        'a.ts',
        'b.ts',
        'c.ts',
      ]);
      area('typo', "export const TYPO = 'd.ts';");
      await expect(loadNonRenderingFiles(directory)).rejects.toThrow(
        'TYPO must be a list of paths'
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
