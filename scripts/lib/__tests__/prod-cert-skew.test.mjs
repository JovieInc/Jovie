// JOV-9854: golden-path receipts attribute a missing browser check to deploy
// skew when the served build's smoke never implemented it. Split from
// prod-cert.test.mjs (size-500).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { loadCertSteps } from '../../prod-cert.mjs';
import {
  EXPECTED_BROWSER_CHECKS,
  runProductionCertification,
} from '../prod-cert.mjs';
import { CHECKOUT_CONTROL_CHECK_IDS } from '../prod-cert-preview-tracks.mjs';
import { PEN_IDS } from './fixtures/pen-green-env.mjs';
import { fakeFetch, SHA, T } from './fixtures/prod-cert-fakes.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
const NEWER_PRODUCER_SHA = 'b'.repeat(40);

describe('JOV-9854 deploy-skew attribution', () => {
  const step = (surface, id, status = 'passed') => ({
    surface,
    id,
    status,
    startedAt: T,
    endedAt: T,
    summary: status,
  });
  const capabilities = (surface, ids) => ({
    kind: 'capabilities',
    surface,
    ids,
  });

  it('a served build that predates a browser check stays blocked and says so', async () => {
    // Run 41130700812 (prod d381cd0c): the smoke ran, but the served build's
    // spec predated fresh-user-onboarding-first-value and
    // profile-edit-save-readback, so those two journeys read "blocked".
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      producerSourceSha: NEWER_PRODUCER_SHA,
      steps: [
        capabilities('onboarding', ['dashboard-first-value']),
        step('onboarding', 'dashboard-first-value'),
        capabilities('public-profile', ['owned-profile-renders-publicly']),
        step('public-profile', 'owned-profile-renders-publicly'),
      ],
    });
    const onboarding = receipts.find(r => r.surface === 'onboarding');
    expect(onboarding.status).toBe('blocked'); // never weakened to passed
    const predated = onboarding.checks.find(
      c => c.id === 'fresh-user-onboarding-first-value'
    );
    expect(predated.status).toBe('blocked');
    expect(predated.summary).toContain('served build predates');
    expect(predated.summary).toContain('fresh-user-onboarding-first-value');
    const publicProfile = receipts.find(r => r.surface === 'public-profile');
    expect(publicProfile.status).toBe('blocked');
    expect(
      publicProfile.checks.find(c => c.id === 'profile-edit-save-readback')
        .summary
    ).toContain('served build predates');
  });

  it('reports missing producer implementation instead of deploy skew when servedSha === producerSourceSha', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch({ sha: SHA }),
      authStatus: 'passed',
      producerSourceSha: SHA,
      steps: [
        capabilities('checkout', ['checkout-entry-renders']),
        step('checkout', 'checkout-entry-renders'),
      ],
    });
    const checkout = receipts.find(r => r.surface === 'checkout');
    expect(checkout.status).toBe('blocked');
    const missing = checkout.checks.find(
      c => c.id === 'fresh-user-checkout-entry'
    );
    expect(missing.status).toBe('blocked');
    expect(missing.summary).toContain(
      'auth smoke at aaaaaaaa does not declare browser check fresh-user-checkout-entry (missing producer implementation, not deploy skew)'
    );
    expect(missing.summary).not.toContain('served build predates');
  });

  it('closed-loop parity: every EXPECTED_BROWSER_CHECKS entry is declared and walked by E2E specs', () => {
    const specFiles = [
      'apps/web/tests/e2e/smoke-prod-auth.spec.ts',
      'apps/web/tests/e2e/prod-cert-start-chat.spec.ts',
      'apps/web/tests/e2e/prod-cert-inbox-signup.spec.ts',
      'apps/web/tests/e2e/helpers/golden-path-cone.ts',
      'apps/web/tests/e2e/helpers/golden-path-paid-checkout.ts',
      'apps/web/tests/e2e/helpers/golden-path-checkout-controls.ts',
      'apps/web/scripts/live-checkout-probe.ts',
    ];
    const declaredBySurface = new Map();
    const walkedSteps = new Set();

    for (const relPath of specFiles) {
      const src = readFileSync(resolve(REPO_ROOT, relPath), 'utf8');
      const tree = ts.createSourceFile(
        relPath,
        src,
        ts.ScriptTarget.Latest,
        true
      );
      const constants = new Map();
      const unwrap = node => {
        if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node))
          return unwrap(node.expression);
        if (ts.isIdentifier(node) && constants.has(node.text))
          return unwrap(constants.get(node.text));
        return node;
      };
      const visit = (node, fn) => {
        fn(node);
        ts.forEachChild(node, child => visit(child, fn));
      };
      visit(tree, node => {
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.initializer
        )
          constants.set(node.name.text, node.initializer);
      });
      let capabilitiesFound = false;
      visit(tree, node => {
        if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression))
          return;
        const name = node.expression.text;
        if (name === 'recordCertCapabilities') {
          capabilitiesFound = true;
          const object = unwrap(node.arguments[0]);
          expect(
            ts.isObjectLiteralExpression(object),
            `${relPath} capabilities must resolve to an object`
          ).toBe(true);
          for (const property of object.properties) {
            expect(ts.isPropertyAssignment(property)).toBe(true);
            const surface = property.name.text;
            const ids = unwrap(property.initializer);
            expect(
              ts.isArrayLiteralExpression(ids),
              `${relPath}/${surface} capabilities must resolve to an array`
            ).toBe(true);
            const set = declaredBySurface.get(surface) ?? new Set();
            if (relPath.endsWith('/golden-path-checkout-controls.ts')) {
              expect(surface).toBe('checkout');
              expect(ids.elements.map(value => value.text)).toEqual(
                CHECKOUT_CONTROL_CHECK_IDS
              );
            }
            for (const value of ids.elements) {
              expect(ts.isStringLiteral(value)).toBe(true);
              set.add(value.text);
            }
            declaredBySurface.set(surface, set);
          }
        }
        if (name === 'step') {
          // This producer wraps certStep only to retain which steps actually
          // ran, so downstream blockers cannot overwrite the primary failure.
          expect(src).toContain('return certStep(surface, id, action)');
        }
        if (name === 'certStep' || name === 'step') {
          const [surface, id] = node.arguments;
          if (
            surface &&
            id &&
            ts.isStringLiteral(surface) &&
            ts.isStringLiteral(id)
          )
            walkedSteps.add(`${surface.text}/${id.text}`);
        }
      });
      expect(
        capabilitiesFound,
        `${relPath} must declare its actual capabilities`
      ).toBe(true);
    }

    expect([...declaredBySurface.keys()].sort()).toEqual(
      Object.keys(EXPECTED_BROWSER_CHECKS).sort()
    );
    for (const [surface, expectedIds] of Object.entries(
      EXPECTED_BROWSER_CHECKS
    )) {
      const declared = [...(declaredBySurface.get(surface) ?? [])].sort();
      expect(declared, `required capability missing on ${surface}`).toEqual(
        expect.arrayContaining([...expectedIds])
      );
      // Additional registered cone/support checks must also have an actual
      // executable step; merely declaring a capability cannot certify it.
      for (const id of declared) {
        expect(
          walkedSteps.has(`${surface}/${id}`),
          `missing certStep('${surface}', '${id}') implementation in E2E specs`
        ).toBe(true);
      }
    }
  });

  it('an implemented check that is absent from the steps still reads as not run', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      producerSourceSha: SHA,
      steps: [
        capabilities('onboarding', [
          'dashboard-first-value',
          'fresh-user-onboarding-first-value',
        ]),
      ],
    });
    const onboarding = receipts.find(r => r.surface === 'onboarding');
    expect(onboarding.status).toBe('blocked');
    expect(
      onboarding.checks.find(c => c.id === 'fresh-user-onboarding-first-value')
        .summary
    ).toContain('browser step did not run (auth smoke passed)');
  });

  it('without declared capabilities the legacy blocked summary is unchanged', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      steps: [],
    });
    const onboarding = receipts.find(r => r.surface === 'onboarding');
    expect(
      onboarding.checks.find(c => c.id === 'dashboard-first-value').summary
    ).toBe('browser step did not run (auth smoke passed)');
  });

  it('a capabilities step never becomes a check', async () => {
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      steps: [
        capabilities('onboarding', ['dashboard-first-value']),
        capabilities('bogus-surface', ['x']),
        { kind: 'unknown-kind', surface: 'chat', junk: true },
      ],
    });
    for (const receipt of receipts) {
      for (const c of receipt.checks) {
        expect(typeof c.id).toBe('string');
        expect(['passed', 'failed', 'blocked', 'skipped']).toContain(c.status);
      }
    }
    const onboarding = receipts.find(r => r.surface === 'onboarding');
    // Pen checks are the non-blocking looks mark, never a works check.
    expect(onboarding.looks.checks.map(c => c.id)).toEqual(PEN_IDS);
    expect(onboarding.checks.map(c => c.id)).toEqual([
      'dashboard-first-value',
      'fresh-user-onboarding-first-value',
      'cone-activation-immediate-value',
      'cone-activation-visible-path',
      'cone-activation-no-dead-end',
      'cone-activation-continue-without-rescue',
    ]);
  });

  it('capabilities from two specs declaring the same surface are unioned', async () => {
    // smoke-prod-auth and prod-cert-start-chat both declare `claim` from
    // different Playwright workers; neither declaration may clobber the other.
    // Under last-write-wins, claimed-profile-owned (first spec only) would
    // lose its declaration and read "served build predates"; the union keeps
    // every declared check on the implemented-but-absent ("did not run") path.
    const { receipts } = await runProductionCertification({
      fetchImpl: fakeFetch(),
      authStatus: 'passed',
      producerSourceSha: SHA,
      steps: [
        capabilities('claim', ['claimed-profile-owned']),
        capabilities('claim', [
          'start-chat-first-reply',
          'golden-path-preview-has-release',
        ]),
      ],
    });
    const claim = receipts.find(r => r.surface === 'claim');
    expect(claim.status).toBe('blocked');
    for (const id of [
      'claimed-profile-owned',
      'start-chat-first-reply',
      'golden-path-preview-has-release',
    ]) {
      expect(claim.checks.find(c => c.id === id).summary).toBe(
        'browser step did not run (auth smoke passed)'
      );
    }
  });

  it('loadCertSteps: missing/empty is zero steps, corrupt is a loud failure', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prod-cert-steps-'));
    try {
      expect(loadCertSteps(undefined)).toEqual([]);
      expect(loadCertSteps(path.join(dir, 'missing.jsonl'))).toEqual([]);
      expect(() => loadCertSteps(dir)).toThrow();
      const empty = path.join(dir, 'empty.jsonl');
      fs.writeFileSync(empty, '');
      expect(loadCertSteps(empty)).toEqual([]);
      const corrupt = path.join(dir, 'corrupt.jsonl');
      fs.writeFileSync(corrupt, '{"kind":"telemetry", broken');
      expect(() => loadCertSteps(corrupt)).toThrow(
        /exists but is not valid JSON/
      );
      const notArray = path.join(dir, 'object.json');
      fs.writeFileSync(notArray, '{"receipts":[]}');
      expect(() => loadCertSteps(notArray)).toThrow(/JSON array/);
      const good = path.join(dir, 'good.json');
      fs.writeFileSync(good, '[{"surface":"chat","id":"composer-ready"}]');
      expect(loadCertSteps(good)).toEqual([
        { surface: 'chat', id: 'composer-ready' },
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
