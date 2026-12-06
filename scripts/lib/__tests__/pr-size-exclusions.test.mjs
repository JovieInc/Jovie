// ci-lane: script-contract-vitest
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { draftBody, gate, redOutput } from '../../pr-open.mjs';
import { countSizeGuardFiles } from '../merge-group-member-policy.mjs';
import { admissionPriority } from '../pr-publication.mjs';
import {
  filterCountedRows,
  isSizeExcluded,
  TEST_SIZE_EXCLUSION,
} from '../pr-size-exclusions.mjs';
import { wipAdmission, wipGate } from '../pr-wip-gate.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const MODULE = resolve(ROOT, 'scripts/lib/pr-size-exclusions.mjs');

describe('PR size exclusions', () => {
  it('does not count tests or fixtures in any shipped language', () => {
    for (const path of [
      'scripts/lib/__tests__/merge-queue-guard.test.mjs',
      'apps/web/tests/unit/lib/auth/rate-limit-rules.test.ts',
      'apps/web/components/Button.spec.tsx',
      'apps/web/tests/e2e/auth-public-ready.spec.ts',
      'packages/ui/src/__tests__/helpers.ts',
      'scripts/lib/__tests__/fixtures/controller.json',
      'apps/web/tests/__fixtures__/profile.json',
      'scripts/tests/test_waste_loop.py',
      'scripts/lanes/factory_intake_test.py',
      'apps/ios/JovieTests/AuthScreenStyleGuardTests.swift',
    ]) {
      expect(isSizeExcluded(path), path).toBe(true);
    }
  });

  it('keeps counting production code, including names that only look like tests', () => {
    for (const path of [
      'apps/web/lib/auth/rate-limit-rules.ts',
      'scripts/lib/merge-group-member-policy.mjs',
      'apps/web/app/testimonials/page.tsx',
      'apps/web/lib/contest.ts',
      'apps/web/lib/latest.ts',
      'scripts/lib/fixtures-loader.mjs',
      'apps/ios/Jovie/Views/TestsView.swift.md',
      'scripts/testing_helpers.py',
      '.github/workflows/pr-size-guard.yml',
    ]) {
      expect(isSizeExcluded(path), path).toBe(false);
    }
    expect(isSizeExcluded('')).toBe(false);
    expect(isSizeExcluded(undefined)).toBe(false);
  });

  it('still excludes generated, lock and snapshot noise', () => {
    for (const path of [
      'pnpm-lock.yaml',
      'apps/web/drizzle/migrations/meta/0161_snapshot.json',
      'docs/performance/generated/public-profile-alias-measurements.jsonl',
      'apps/web/__snapshots__/hero.snap',
      'scripts/lib/domain-write-guard.ratchet.gen.json',
    ]) {
      expect(isSizeExcluded(path), path).toBe(true);
    }
  });

  it('turns the #23956 shape back under the cap: production lines count, test lines do not', () => {
    const files = [
      { filename: 'scripts/lib/feature.mjs', additions: 1400, deletions: 69 },
      {
        filename: 'scripts/lib/__tests__/feature.test.mjs',
        additions: 292,
        deletions: 0,
      },
    ];
    expect(countSizeGuardFiles(files)).toEqual({ lines: 1469, files: 1 });
  });

  it('filters numstat rows and rejects unparseable rows', () => {
    const rows = [
      '120\tapps/web/lib/a.ts',
      '300\tapps/web/tests/unit/a.test.ts',
      '',
      '9\tpnpm-lock.yaml',
      '4\tapps/web/lib/b.ts',
    ].join('\n');
    expect(filterCountedRows(rows)).toBe(
      '120\tapps/web/lib/a.ts\n4\tapps/web/lib/b.ts'
    );
    expect(filterCountedRows('')).toBe('');
    expect(() => filterCountedRows('no tab here')).toThrow('unparseable');
  });

  it('runs as the stdin filter the workflows call', () => {
    const result = spawnSync(process.execPath, [MODULE], {
      input: '7\tsrc/a.ts\n5\tsrc/a.test.ts\n',
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('7\tsrc/a.ts\n');
    const empty = spawnSync(process.execPath, [MODULE], {
      input: '5\tsrc/a.test.ts\n',
      encoding: 'utf8',
    });
    expect(empty.stdout).toBe('');
  });

  it('is the single exclusion list: no workflow keeps its own copy', () => {
    for (const workflow of [
      '.github/workflows/pr-size-guard.yml',
      '.github/workflows/pr-size-guard-label-override.yml',
    ]) {
      const text = readFileSync(resolve(ROOT, workflow), 'utf8');
      expect(text, workflow).not.toMatch(/EXCLUDE=/);
      expect(text, workflow).toContain('scripts/lib/pr-size-exclusions.mjs');
      expect(text, workflow).toContain('SIZE_POLICY_REF');
    }
    expect(
      readFileSync(
        resolve(ROOT, 'scripts/lib/merge-group-member-policy.mjs'),
        'utf8'
      )
    ).toContain("from './pr-size-exclusions.mjs'");
    expect(TEST_SIZE_EXCLUSION.source.length).toBeGreaterThan(0);
  });
});

describe('pr-open capacity admission', () => {
  const python =
    (status, stdout, stderr = '') =>
    () => ({
      status,
      stdout,
      stderr,
    });
  const over = python(
    3,
    '{"allowed":false,"reason":"wip-cap","producer":"hyperagent","used":36,"cap":5}'
  );

  it('defers actual capacity refusals and exposes unknown evidence as provisional', () => {
    const refused = wipAdmission('hyperagent/x', over, '.');
    expect(refused.allowed).toBe(false);
    expect(refused.message).toMatch(/wip-cap: `hyperagent\/` already owns 36/);
    const unknown = wipAdmission('codex/x', python(1, '', 'gh down'), '.');
    expect(unknown.allowed).toBe(true);
    expect(unknown.reason).toBe('capacity-unknown');
    expect(unknown.message).toMatch(/bounded API request gate/);
    const within = wipAdmission(
      'codex/x',
      python(0, '{"allowed":true,"producer":"codex","used":2,"cap":8}'),
      '.'
    );
    expect(within).toMatchObject({ allowed: true, message: null });
  });

  it('never applies a PR-count override to real quota or CI saturation', () => {
    for (const reason of [
      'github-quota:core',
      'github-quota:graphql',
      'ci-runner-backlog',
    ]) {
      const rows = [];
      const result = wipGate(
        {
          repo: '.',
          wipOverride: 'Tim authorized one internal PR-count bypass',
        },
        'codex/fix',
        {
          execute: python(
            75,
            JSON.stringify({ allowed: false, reason, retryAt: 1800003600 })
          ),
          log: () => {},
          record: row => rows.push(row),
        }
      );
      expect(result).toEqual({
        refused: true,
        override: false,
        deferred: true,
      });
      expect(rows.at(-1).reason).toBe(reason);
      expect(rows.at(-1)).not.toHaveProperty('override');
    }
  });

  it('allows twelve PRs against the historical eight when capacity is healthy', () => {
    const result = wipAdmission(
      'codex/fix',
      python(
        0,
        JSON.stringify({
          allowed: true,
          known: true,
          reason: 'within-capacity',
          producer: 'codex',
          used: 12,
          cap: 8,
        })
      ),
      '.'
    );
    expect(result).toEqual({
      allowed: true,
      reason: 'within-capacity',
      message: null,
    });
  });

  it('wipGate refuses over the cap, and a recorded override labels instead', () => {
    const rows = [];
    const out = [];
    const env = execute => ({
      execute,
      log: x => out.push(x),
      record: row => rows.push(row),
    });
    expect(wipGate({ repo: '.' }, 'hyperagent/x', env(over))).toEqual({
      refused: true,
      override: false,
    });
    expect(out.join('\n')).toMatch(/FAIL {2}wip-cap/);
    const short = { repo: '.', wipOverride: 'too short' };
    expect(wipGate(short, 'hyperagent/x', env(over)).refused).toBe(true);
    const reason = 'this PR installs the cap itself';
    const given = { repo: '.', wipOverride: reason };
    expect(wipGate(given, 'hyperagent/x', env(over))).toEqual({
      refused: false,
      override: true,
    });
    expect(rows.at(-1).override).toBe(reason);
    const ok = python(
      0,
      '{"allowed":true,"producer":"codex","used":1,"cap":8}'
    );
    expect(wipGate({ repo: '.' }, 'codex/x', env(ok))).toEqual({
      refused: false,
      override: false,
    });
  });
});

it('only evidence-qualified correctness repairs use the existing repair reserve', () => {
  const repair = {
    title: 'fix(merch): prevent an invalid payment',
    labels: [],
    evidence: {
      failingCommand: 'node --test payment.test.mjs',
      failingRun: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    },
    body: '## Red-before-green\n\n- Failing command: `node --test payment.test.mjs`\n- Failing run (before fix): https://github.com/JovieInc/Jovie/actions/runs/1\n',
    files: [{ filename: 'apps/web/lib/merch/order.ts' }],
  };
  assert.equal(admissionPriority(repair), 'repair');
  for (const filename of [
    'apps/web/lib/auth/session.ts',
    'apps/web/lib/agent-os/admission.ts',
    '.github/workflows/ci.yml',
  ])
    assert.equal(
      admissionPriority({ ...repair, files: [{ filename }] }),
      'repair'
    );
  assert.equal(
    admissionPriority({ ...repair, title: 'feat(merch): add a payment' }),
    'default'
  );
  assert.equal(admissionPriority({ ...repair, evidence: {} }), 'default');
  assert.equal(
    admissionPriority({ ...repair, files: [{ filename: 'docs/payments.md' }] }),
    'default'
  );
  assert.equal(
    admissionPriority({
      ...repair,
      files: [{ filename: 'apps/web/components/ui/button.tsx' }],
    }),
    'default'
  );
});

it('Vitest logs become literal FAIL evidence accepted by Fleet Rules', () => {
  const log =
    '\x1b[31m ❯ scripts/thing.test.ts (3 tests | 1 failed)\x1b[0m\nAssertionError: expected 0 to be 1\n Test Files  1 failed (1)';
  const files = [{ filename: 'scripts/x.test.mjs', status: 'added' }];
  const body = draftBody({
    title: 'fix(web): regression',
    files,
    failingCommand: 'pnpm exec vitest run',
    failingLog: log,
  });
  assert.match(body, /```text\nFAIL ❯ scripts\/thing.test.ts/);
  assert.deepEqual(
    gate({ title: 'fix(web): regression', body, files }).errors,
    []
  );
  assert.throws(() => redOutput('All 3 tests passed'), /no failure evidence/);
});
