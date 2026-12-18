import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  fileRemediationPlans,
  isTransientUpsertFailure,
  reportSweepOutcome,
} from '../remediation-plan-intake.mjs';
import { runRemediationSweep } from '../remediation-sweep.mjs';

const plan = fingerprint => ({
  fingerprint,
  title: `Fix ${fingerprint}`,
  description: `Fingerprint: \`${fingerprint}\``,
  priority: 2,
});

const SECRET_SCAN = 'proof-stat-establish-security_secret_scan_clean';

describe('fileRemediationPlans', () => {
  it('classifies transport, 5xx and rate limits as transient only', () => {
    expect(isTransientUpsertFailure('linear_update_transport')).toBe(true);
    expect(isTransientUpsertFailure('linear_create_503')).toBe(true);
    expect(isTransientUpsertFailure('linear_rate_limited')).toBe(true);
    expect(isTransientUpsertFailure('linear_create_400')).toBe(false);
    expect(isTransientUpsertFailure('linear_create_state_missing')).toBe(false);
    expect(isTransientUpsertFailure(undefined)).toBe(false);
  });

  it('retries a transient failure with backoff and files it once Linear answers', async () => {
    const upsert = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, reason: 'linear_update_transport' })
      .mockResolvedValueOnce({
        ok: true,
        action: 'updated',
        identifier: 'JOV-1',
      });
    const sleep = vi.fn(async () => {});
    const result = await fileRemediationPlans([plan(SECRET_SCAN)], {
      upsert,
      apiKey: 'lin',
      sleep,
    });
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1_000);
    expect(result.pending).toEqual([]);
    expect(result.filed).toEqual([
      expect.objectContaining({
        fingerprint: SECRET_SCAN,
        identifier: 'JOV-1',
      }),
    ]);
  });

  it('leaves a persistently unreachable item pending while the others are filed', async () => {
    const upsert = vi.fn(async ({ fingerprint }) =>
      fingerprint === SECRET_SCAN
        ? { ok: false, reason: 'linear_update_transport' }
        : { ok: true, action: 'created' }
    );
    const sleep = vi.fn(async () => {});
    const result = await fileRemediationPlans(
      [plan('a'), plan(SECRET_SCAN), plan('b')],
      { upsert, apiKey: 'lin', sleep }
    );
    expect(sleep.mock.calls).toEqual([[1_000], [4_000]]);
    expect(result.filed.map(item => item.fingerprint)).toEqual(['a', 'b']);
    expect(result.pending).toEqual([
      {
        fingerprint: SECRET_SCAN,
        title: `Fix ${SECRET_SCAN}`,
        reason: 'linear_update_transport',
        attempts: 3,
      },
    ]);
  });

  it('does not retry a permanent failure and throws after filing the rest', async () => {
    const upsert = vi.fn(async ({ fingerprint }) =>
      fingerprint === 'bad'
        ? { ok: false, reason: 'linear_create_state_missing' }
        : { ok: true, action: 'created' }
    );
    const sleep = vi.fn(async () => {});
    await expect(
      fileRemediationPlans([plan('bad'), plan('good')], {
        upsert,
        apiKey: 'lin',
        sleep,
      })
    ).rejects.toThrow('bad: linear_create_state_missing');
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('dry runs without writing', async () => {
    const upsert = vi.fn();
    const result = await fileRemediationPlans([plan('a')], {
      dryRun: true,
      upsert,
    });
    expect(upsert).not.toHaveBeenCalled();
    expect(result).toEqual({
      filed: [expect.objectContaining({ fingerprint: 'a', action: 'dry-run' })],
      pending: [],
    });
  });
});

describe('remediation sweep with a simulated Linear transport error', () => {
  it('stays green, lists the item as pending and writes the job summary', async () => {
    const upsert = vi.fn(async ({ fingerprint }) =>
      fingerprint === SECRET_SCAN
        ? { ok: false, reason: 'linear_update_transport' }
        : { ok: true, action: 'updated' }
    );
    const report = await runRemediationSweep({
      mode: 'proof',
      loadProof: async () => ({
        plans: [
          plan('proof-stat-establish-agent_path_cert'),
          plan(SECRET_SCAN),
        ],
        warnings: [],
      }),
      upsert,
      apiKey: 'lin',
      sleep: async () => {},
    });
    expect(report.issues.map(issue => issue.fingerprint)).toEqual([
      'proof-stat-establish-agent_path_cert',
    ]);
    expect(report.pending).toEqual([
      expect.objectContaining({ fingerprint: SECRET_SCAN, attempts: 3 }),
    ]);
    expect(report.warnings).toContain(
      `Linear filing pending for ${SECRET_SCAN} after 3 attempts (linear_update_transport); the next run retries`
    );

    const summaryPath = join(
      mkdtempSync(join(tmpdir(), 'sweep-summary-')),
      'summary.md'
    );
    const log = { error: vi.fn(), log: vi.fn() };
    reportSweepOutcome(report, {
      env: { GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: summaryPath },
      log,
    });
    const summary = readFileSync(summaryPath, 'utf8');
    expect(summary).toContain(
      'Remediation sweep (proof): 1 Linear filing(s) pending'
    );
    expect(summary).toContain(
      `| \`${SECRET_SCAN}\` | \`linear_update_transport\` | 3 |`
    );
    expect(log.log).toHaveBeenCalledWith(
      expect.stringContaining(
        `::warning::Linear filing pending for ${SECRET_SCAN}`
      )
    );
  });
});
