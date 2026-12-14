import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  exitCodeForPenRefsResult,
  formatPenRefs,
  includesHomepagePenCustodyContext,
  main,
  resolvePenRefs,
} from './pen-refs.mjs';

const sha = buf => createHash('sha256').update(buf).digest('hex');

function fixture({ corrupt = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'pen-refs-'));
  mkdirSync(join(root, 'docs/pen-stills/home/1440'), { recursive: true });
  const png = Buffer.from('still-bytes');
  writeFileSync(
    join(root, 'docs/pen-stills/home/1440/hero.png'),
    corrupt ? Buffer.from('edited') : png
  );
  const bindings = {
    routes: {
      '/': {
        enforce: true,
        sources: ['apps/web/app/(home)/**'],
        approved: { by: 'tim', at: '2026-11-08T00:00:00.000Z', receipt: 'r' },
        viewports: {
          1440: [
            {
              section: 'hero',
              penFile: 'home.pen',
              nodeId: 'x',
              still: 'docs/pen-stills/home/1440/hero.png',
              sha256: sha(png),
            },
          ],
        },
      },
      '/pricing': {
        enforce: false,
        sources: ['apps/web/app/(marketing)/pricing/**'],
      },
    },
  };
  const goldenPath = {
    frames: [
      {
        sectionId: 'landing/homepage',
        penNodeId: 'cukwe',
        stillPath: 'docs/pen-stills/golden-path/landing.png',
        viewport: 1440,
        mode: 'dark',
        route: '/',
        status: 'active',
      },
      {
        sectionId: 'checkout/pricing',
        penNodeId: 'hLRZB',
        stillPath: 'docs/pen-stills/golden-path/pricing.png',
        viewport: 1440,
        mode: 'dark',
        route: '/pricing',
        status: 'active',
      },
      {
        sectionId: 'signup-signin/request-access',
        penNodeId: 'pending-no-design',
        stillPath: 'x.png',
        viewport: 1440,
        mode: 'dark',
        route: '/waitlist',
        status: 'parked',
      },
    ],
  };
  return { root, bindings, goldenPath };
}

test('changed home source resolves the locked, hash-verified still', () => {
  const { root, bindings, goldenPath } = fixture();
  const r = resolvePenRefs({
    bindings,
    goldenPath,
    changedFiles: ['apps/web/app/(home)/page.tsx'],
    root,
  });
  assert.equal(r.verdict, 'ok');
  const gate = r.refs.find(x => x.kind === 'merge-gate');
  assert.equal(gate.locked, true);
  assert.equal(gate.stills[0].ok, true);
  assert.ok(r.refs.some(x => x.kind === 'golden-path' && x.nodeId === 'cukwe'));
  assert.equal(includesHomepagePenCustodyContext(r), true);
  const text = formatPenRefs(r);
  assert.match(text, /Optional: open stills/);
  assert.match(text, /jovie-homepage-live\.pen/);
  assert.match(text, /\bcukwe\b/);
});

test('an edited still fails closed as broken', () => {
  const { root, bindings, goldenPath } = fixture({ corrupt: true });
  const r = resolvePenRefs({ bindings, goldenPath, routes: ['/'], root });
  assert.equal(r.verdict, 'broken');
  assert.match(r.broken[0], /sha256/);
});

test('surface lookup finds the Golden Path frame for a remediation issue', () => {
  const { root, bindings, goldenPath } = fixture();
  const r = resolvePenRefs({
    bindings,
    goldenPath,
    surfaces: ['checkout'],
    root,
  });
  assert.equal(r.verdict, 'ok');
  assert.deepEqual(
    r.refs.filter(x => x.kind === 'golden-path').map(x => x.nodeId),
    ['hLRZB']
  );
});

test('a route with no locked design is unlocked, never silently ok', () => {
  const { root, bindings, goldenPath } = fixture();
  assert.equal(
    resolvePenRefs({ bindings, goldenPath, routes: ['/waitlist'], root })
      .verdict,
    'unlocked'
  );
  assert.equal(
    resolvePenRefs({ bindings, goldenPath, surfaces: ['nope'], root }).verdict,
    'unlocked'
  );
});

test('unlocked exits 0 unless --require-lock', () => {
  const unlocked = { verdict: 'unlocked' };
  assert.equal(exitCodeForPenRefsResult(unlocked), 0);
  assert.equal(exitCodeForPenRefsResult(unlocked, true), 2);
  assert.equal(exitCodeForPenRefsResult({ verdict: 'broken' }, true), 1);
});

test('nothing UI-bound changed is ok', () => {
  const { root, bindings, goldenPath } = fixture();
  const r = resolvePenRefs({
    bindings,
    goldenPath,
    changedFiles: ['README.md'],
    root,
  });
  assert.equal(r.verdict, 'ok');
  assert.equal(r.refs.length, 0);
});

test('CLI on the real repo: homepage references verify', () => {
  assert.equal(main(['--route', '/', '--json']), 0);
});
