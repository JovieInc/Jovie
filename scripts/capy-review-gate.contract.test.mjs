import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CAPY_REVIEW_SKIP_NOTE,
  decideCapyReview,
} from './lib/capy-review-gate.mjs';

const decide = (files, extra = {}) =>
  decideCapyReview({ files, credits: 2500, ...extra });

describe('capy review gate', () => {
  it('reviews billing, auth, migrations, infra and security headers', () => {
    for (const file of [
      'apps/web/lib/stripe/checkout.ts',
      'apps/web/lib/auth/session.ts',
      'apps/web/drizzle/0042_add_table.sql',
      '.github/workflows/ci.yml',
      'apps/web/proxy.ts',
      'apps/web/next.config.js',
    ]) {
      assert.equal(decide([file]).review, true, file);
    }
  });

  it('skips docs, tests, generated, lockfile and snapshot-only changes', () => {
    for (const files of [
      ['docs/PR_FLOW.md'],
      ['canon/OPERATING_SYSTEM.md'],
      ['apps/web/lib/stripe/checkout.test.ts'],
      ['pnpm-lock.yaml'],
      ['apps/web/tests/__snapshots__/a.snap'],
      ['.github/generated/ci.json'],
    ]) {
      assert.equal(decide(files).review, false, files.join());
    }
  });

  it('skips a bot dependency bump and a small low-risk change', () => {
    assert.equal(
      decide(['package.json', 'pnpm-lock.yaml'], { author: 'dependabot[bot]' })
        .review,
      false
    );
    assert.equal(decide(['apps/web/components/atoms/Chip.tsx']).review, false);
  });

  it('reviews a large or cross-package diff', () => {
    assert.equal(
      decide(['apps/web/components/a.tsx'], { changedLines: 400 })
        .reviewClass[0],
      'large-diff'
    );
    assert.equal(
      decide([
        'apps/web/components/a.tsx',
        'apps/ovie/components/b.tsx',
        'packages/ui/c.tsx',
      ]).review,
      true
    );
  });

  it('uses high effort for billing and medium for infra', () => {
    assert.equal(decide(['apps/web/lib/billing/x.ts']).cost, 10);
    assert.equal(decide(['.github/workflows/ci.yml']).cost, 5);
  });

  it('never reviews past the remaining credits and does not post a skip note', () => {
    const out = decide(['apps/web/lib/auth/session.ts'], { credits: 0 });
    assert.equal(out.review, false);
    assert.equal(out.note, undefined);
    assert.equal(out.stall, true);
    assert.equal(out.holdEnroll, true);
    assert.equal(typeof CAPY_REVIEW_SKIP_NOTE, 'string');
    const infra = decide(['.github/workflows/ci.yml'], { credits: 0 });
    assert.equal(infra.review, false);
    assert.equal(infra.stall, false);
    assert.equal(
      decide(['apps/web/lib/auth/session.ts'], { credits: 9 }).review,
      false
    );
    assert.equal(
      decideCapyReview({ files: ['apps/web/lib/auth/session.ts'] }).review,
      false
    );
  });
});
