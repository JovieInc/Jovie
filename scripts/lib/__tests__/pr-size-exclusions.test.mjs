import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { draftBody, gate, redOutput } from '../../pr-open.mjs';
import { linearClaimKey, stampLinearKey } from '../lane-claim-key.mjs';
import { countSizeGuardFiles } from '../merge-group-member-policy.mjs';
import { parsePrOpenArgv } from '../pr-open-parse.mjs';
import { admissionPriority } from '../pr-publication.mjs';
import {
  filterCountedRows,
  isSizeExcluded,
  TEST_SIZE_EXCLUSION,
} from '../pr-size-exclusions.mjs';
import { wipAdmission, wipGate, wipGateWithClaim } from '../pr-wip-gate.mjs';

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

  it('names whose Capy PRs filled the cap and how to be counted alone (JOV-17878)', () => {
    const refusal = wipScope =>
      wipAdmission('capy/jov-1', () => ({
        status: 3,
        stdout: JSON.stringify({
          allowed: false,
          reason: 'wip-cap',
          producer: 'capy',
          wipScope,
          wipUsed: 6,
          wipCap: 6,
          landFirst: [7],
        }),
      })).message;
    expect(refusal('thread')).toMatch(/this Capy thread already owns 6/);
    expect(refusal('thread')).not.toContain('AGENT_SESSION_ID');
    expect(refusal('unmarked')).toMatch(/no thread code already owns 6/);
    expect(refusal('unmarked')).toContain('AGENT_SESSION_ID');
    expect(refusal('producer')).toMatch(/`capy\/` already owns 6/);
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

const decision = (status, body) => () => ({
  status,
  stdout: JSON.stringify(body),
  stderr: '',
});

function claimGate(a, branch, execute, body = 'Summary') {
  const calls = [];
  const out = [];
  const rows = [];
  const result = wipGateWithClaim(a, branch, ['scripts/x.mjs'], body, {
    execute: (cmd, args, opts) => {
      calls.push(args);
      return execute(cmd, args, opts);
    },
    log: line => out.push(line),
    record: row => rows.push(row),
  });
  return { result, calls, out, rows };
}

describe('Linear claim key at pr-open (JOV-17473)', () => {
  it('takes an explicit key, then the branch, then the title, and never prose', () => {
    expect(linearClaimKey({ explicit: 'jov-9', branch: 'capy/jov-1-x' })).toBe(
      'JOV-9'
    );
    expect(linearClaimKey({ branch: 'capy/jov-17473-claims' })).toBe(
      'JOV-17473'
    );
    expect(
      linearClaimKey({ branch: 'codex/fix', title: 'fix: thing (JOV-42)' })
    ).toBe('JOV-42');
    expect(
      linearClaimKey({ branch: 'codex/utf-8', title: 'UTF-8 names' })
    ).toBe('');
  });

  it('stamps one marker and keeps an existing one', () => {
    const once = stampLinearKey('Body', 'JOV-7');
    expect(once).toBe('Body\n\n<!-- linear-claim-key: JOV-7 -->\n');
    expect(stampLinearKey(once, 'JOV-8')).toBe(once);
    expect(stampLinearKey('Body', '')).toBe('Body');
  });

  it('parses --linear-key', () => {
    expect(parsePrOpenArgv(['open', '--linear-key', 'JOV-5']).linearKey).toBe(
      'JOV-5'
    );
  });

  it('passes the key and base to admission and stamps the publish body', () => {
    const { result, calls } = claimGate(
      { repo: '.', base: 'main', prTitle: 'fix: claims' },
      'capy/jov-17473-claims',
      decision(0, { allowed: true, producer: 'capy', used: 1, cap: 6 })
    );
    expect(calls[0]).toEqual(
      expect.arrayContaining(['--linear-key', 'JOV-17473', '--base', 'main'])
    );
    expect(result.refused).toBe(false);
    expect(result.publishBody).toContain(
      '<!-- linear-claim-key: JOV-17473 -->'
    );
  });

  it('sends an empty key when none is found so admission can require one', () => {
    const { calls } = claimGate(
      { repo: '.', base: 'main', prTitle: 'docs: no issue' },
      'claude/thread-x',
      decision(0, { allowed: true })
    );
    const index = calls[0].indexOf('--linear-key');
    expect(calls[0][index + 1]).toBe('');
  });

  it('refuses a duplicate key without deferring and names the holder', () => {
    const { result, out } = claimGate(
      {
        repo: '.',
        base: 'main',
        wipOverride: 'an override never bypasses a claim',
      },
      'glm/jov-7-again',
      decision(3, {
        allowed: false,
        reason: 'linear-key-conflict',
        linearKey: 'JOV-7',
        landFirst: [10],
      })
    );
    expect(result).toMatchObject({ refused: true, override: false });
    expect(result).not.toHaveProperty('deferred');
    expect(out.join('\n')).toMatch(
      /linear-key-conflict: open PR #10 already holds `JOV-7`/
    );
    expect(out.join('\n')).toMatch(/one open PR per Linear key/);
  });

  it('refuses a missing key without deferring', () => {
    const { result, out } = claimGate(
      { repo: '.', base: 'main' },
      'claude/thread-x',
      decision(3, { allowed: false, reason: 'linear-key-required' })
    );
    expect(result).toMatchObject({ refused: true });
    expect(result).not.toHaveProperty('deferred');
    expect(out.join('\n')).toMatch(/--linear-key JOV-123/);
  });

  it('defers when the inventory could not verify the key', () => {
    const { result } = claimGate(
      { repo: '.', base: 'main' },
      'capy/jov-7-x',
      decision(75, { allowed: false, reason: 'linear-key-unverified' })
    );
    expect(result).toMatchObject({ refused: true, deferred: true });
  });

  // pr-admission.tla.ts probe pr-open-crash-admits: any exit but 3 or 75 admitted, so a
  // Python crash or a garbled decision skipped the Linear-key claim the gate calls final.
  it('refuses a claimed publication retryably when admission crashed or answered garbage', () => {
    for (const execute of [
      () => ({ status: 1, stdout: '', stderr: 'Traceback: boom' }),
      () => ({ status: 3, stdout: 'not json', stderr: '' }),
      () => ({ status: 0, stdout: '', stderr: '' }),
    ]) {
      const { result, rows } = claimGate(
        {
          repo: '.',
          base: 'main',
          wipOverride: 'an override never bypasses a claim',
        },
        'capy/jov-7-x',
        execute
      );
      expect(result).toMatchObject({
        refused: true,
        override: false,
        deferred: true,
      });
      expect(rows.at(-1).reason).toBe('admission-unverified');
    }
  });

  it('keeps unclaimed capacity-only admissions on the bounded request gate', () => {
    const unknown = wipAdmission(
      'codex/x',
      () => ({ status: 1, stdout: '', stderr: 'gh down' }),
      '.'
    );
    expect(unknown).toMatchObject({
      allowed: true,
      reason: 'capacity-unknown',
    });
  });
});
