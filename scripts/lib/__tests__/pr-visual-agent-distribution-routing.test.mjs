import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('agent-distribution trust-surface emitter is non-rendering', () => {
  const files = [
    'apps/web/lib/agent-distribution/readiness.ts',
    'apps/web/lib/agent-distribution/trust-surface-visual.test.ts',
    'apps/web/lib/agent-distribution/trust-surface-visual.ts',
    'apps/web/scripts/emit-trust-surface-visual.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });
});

test('CLI skill discovery JSON and Markdown do not require visual capture', () => {
  const files = [
    'apps/web/app/.well-known/agent-skills/[name]/SKILL.md/route.ts',
    'apps/web/app/.well-known/agent-skills/index.json/route.ts',
    'apps/web/lib/agent-ready/discovery.ts',
  ];
  assert.deepEqual(routeChangedFiles(files), {
    shouldReview: false,
    routes: [],
    reason: 'no-ui-change',
    review_status: 'skipped',
  });

  const unknownPage = 'apps/web/app/.well-known/unmapped/page.tsx';
  const mixed = routeChangedFiles([...files, unknownPage]);
  assert.equal(mixed.shouldReview, true);
  assert.deepEqual(mixed.missingCoverage, [
    { file: unknownPage, reason: 'unsupported-surface' },
  ]);
});

test('marketplace source changes capture the developer pages that render them', () => {
  const surfaces = [
    ['apps/web/app/(marketing)/developers/page.tsx', ['/developers']],
    [
      'apps/web/app/(marketing)/developers/agents/page.tsx',
      ['/developers/agents'],
    ],
    [
      'apps/web/app/(marketing)/developers/agents/offers.json/route.ts',
      ['/developers/agents'],
    ],
    [
      'apps/web/components/features/developers/AgentConnectorDocs.tsx',
      ['/developers/agents'],
    ],
    [
      'apps/web/lib/agent-distribution/offers.ts',
      ['/developers', '/developers/agents'],
    ],
  ];
  for (const [file, routes] of surfaces) {
    assert.deepEqual(routeChangedFiles([file]), {
      shouldReview: true,
      routes,
      reason: 'ui-change',
      review_status: 'advisory',
    });
  }
});
