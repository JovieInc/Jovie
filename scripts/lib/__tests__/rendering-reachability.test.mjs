import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import {
  classifyNonRendering,
  renderingRoots,
} from '../rendering-reachability.mjs';

const ROOT = process.cwd();

const unsupported = files =>
  files.filter(file =>
    (routeChangedFiles([file]).missingCoverage ?? []).some(
      entry => entry.reason === 'unsupported-surface'
    )
  );

const listSources = dir =>
  readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(ROOT, join(entry.parentPath, entry.name)))
    .filter(file => /\.(?:tsx?|jsx?|mjs)$/u.test(file));

describe('renderingRoots', () => {
  it('treats every Next rendering convention as a root', () => {
    const roots = renderingRoots(ROOT);
    for (const path of [
      'apps/web/app/app/(shell)/page.tsx',
      'apps/web/app/layout.tsx',
      'apps/web/app/manifest.ts',
    ])
      assert.ok(roots.includes(path), `expected root ${path}`);
  });

  it('treats a story as a capture surface', () => {
    assert.ok(
      renderingRoots(ROOT).some(root => root.endsWith('.stories.tsx')),
      'expected at least one story root'
    );
  });

  it('never returns a plain component as a root', () => {
    assert.ok(
      !renderingRoots(ROOT).includes(
        'apps/web/components/features/feature-flags/FlagStatusRegister.tsx'
      )
    );
  });
});

describe('classifyNonRendering', () => {
  it('exempts a pure-logic module no screen can reach', () => {
    const { exempt } = classifyNonRendering(ROOT, [
      'apps/web/lib/routing/legacy-release-redirects.js',
    ]);
    assert.deepEqual(exempt, [
      'apps/web/lib/routing/legacy-release-redirects.js',
    ]);
  });

  it('keeps a module a page reaches', () => {
    const file = 'apps/web/lib/utils/dsp-images.ts';
    const { exempt, kept } = classifyNonRendering(ROOT, [file]);
    assert.deepEqual(exempt, []);
    assert.deepEqual(kept, [
      { file, reason: 'reachable-from-a-rendering-root' },
    ]);
  });

  it('keeps a renderable convention file as its own root', () => {
    const file = 'apps/web/app/manifest.ts';
    assert.deepEqual(classifyNonRendering(ROOT, [file]).exempt, []);
  });

  it('fails closed on a path it cannot read', () => {
    const file = 'apps/web/lib/routing/does-not-exist.js';
    const { exempt, kept } = classifyNonRendering(ROOT, [file]);
    assert.deepEqual(exempt, []);
    assert.deepEqual(kept, [{ file, reason: 'not-a-source-module' }]);
  });

  it('fails closed when no rendering root is found', () => {
    const { exempt, kept } = classifyNonRendering('/nonexistent-root', [
      'apps/web/lib/routing/legacy-release-redirects.js',
    ]);
    assert.deepEqual(exempt, []);
    assert.equal(kept[0].reason, 'no-rendering-roots');
  });
});

describe('routeChangedFiles with a repo root', () => {
  const orphan = 'apps/web/lib/a11y-gates/contrast-engine.ts';
  const reachable = 'apps/web/lib/analytics.ts';

  it('does not treat a vitest snapshot as a capture gap', () => {
    const snap =
      'apps/web/lib/visibility-audit/__snapshots__/assemble.test.ts.snap';
    const plan = routeChangedFiles([snap], { root: ROOT });
    assert.equal(plan.shouldReview, false);
    assert.equal(plan.missingCoverage, undefined);
    assert.deepEqual(plan.nonRendering, [snap]);
  });

  it('stops reporting an unreachable module as a capture gap', () => {
    const plan = routeChangedFiles([orphan], { root: ROOT });
    assert.equal(plan.shouldReview, false);
    assert.equal(plan.reason, 'no-rendering-surface');
    assert.equal(plan.review_status, 'skipped');
    assert.deepEqual(plan.nonRendering, [orphan]);
  });

  it('still reports the same module when no root is supplied', () => {
    const plan = routeChangedFiles([orphan]);
    assert.equal(plan.review_status, 'unavailable');
    assert.deepEqual(plan.missingCoverage, [
      { file: orphan, reason: 'unsupported-surface' },
    ]);
  });

  it('photographs a reachable module instead of leaving a capture gap', () => {
    const plan = routeChangedFiles([reachable], { root: ROOT });
    assert.equal(plan.shouldReview, true);
    assert.equal(plan.review_status, 'advisory');
    assert.ok(plan.routes.length > 0);
    assert.equal(plan.nonRendering, undefined);
  });

  it('leaves a real surface change on a screen that reaches it', () => {
    const plan = routeChangedFiles(
      ['apps/web/components/features/admin/ActivityTableUnified.tsx'],
      { root: ROOT }
    );
    assert.equal(plan.shouldReview, true);
    assert.equal(plan.review_status, 'advisory');
    assert.deepEqual(plan.routes, [
      '/iframe.html?id=admin-activity-activitytableunified-states--long-content-fifty-events&viewMode=story',
    ]);
    assert.equal(plan.nonRendering, undefined);
  });
});

/**
 * Corpus assertion: the classifier must classify every file the router flags
 * under `apps/web/lib/routing` by positive evidence, never by default. The
 * pinned split is the reviewed state of that directory, so a new file that
 * cannot be classified fails here instead of quietly losing its capture.
 */
describe('classifier corpus', () => {
  it('classifies every flagged routing module with a positive reason', () => {
    const flagged = unsupported(listSources('apps/web/lib/routing'));
    const { exempt, kept } = classifyNonRendering(ROOT, flagged);
    // alias-budget-static-params.ts is reached from profile static params.
    // The claim hops and the other two stay non-rendering: no screen imports them.
    assert.deepEqual(flagged, [
      'apps/web/lib/routing/alias-budget-static-params.ts',
      'apps/web/lib/routing/claim-alias-redirect.ts',
      'apps/web/lib/routing/claim-alias-redirects.js',
      'apps/web/lib/routing/legacy-root-path-redirects.ts',
      'apps/web/lib/routing/not-found-context.ts',
    ]);
    assert.deepEqual(exempt, [
      'apps/web/lib/routing/claim-alias-redirect.ts',
      'apps/web/lib/routing/claim-alias-redirects.js',
      'apps/web/lib/routing/legacy-root-path-redirects.ts',
      'apps/web/lib/routing/not-found-context.ts',
    ]);
    for (const entry of kept)
      assert.equal(entry.reason, 'reachable-from-a-rendering-root');
  });
});

describe('workflow wiring', () => {
  it('passes the repo root to every workflow routeChangedFiles call', () => {
    const workflows = readdirSync(join(ROOT, '.github/workflows')).filter(
      name => /\.ya?ml$/u.test(name)
    );
    const calls = workflows.flatMap(name =>
      [
        ...readFileSync(join(ROOT, '.github/workflows', name), 'utf8').matchAll(
          /routeChangedFiles\(([^)]*)\)/gu
        ),
      ].map(match => ({ name, args: match[1] }))
    );
    assert.ok(calls.length > 0, 'expected the visual router workflow call');
    for (const { name, args } of calls)
      assert.match(args, /\broot:/u, `${name}: routeChangedFiles(${args})`);
  });
});
