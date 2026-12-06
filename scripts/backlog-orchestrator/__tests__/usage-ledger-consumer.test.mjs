// ci-lane: script-contract-node group=backlog-remediation
/**
 * JOV-16313 entrypoint proof: production writer (usage_ledger.record_codex_terminal_limit)
 * plus Summer admission reader (readLanesCapacity) must round-trip without synthetic seed.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readUsageLedgerAdmission } from '../../lib/usage-ledger-admission.mjs';
import { CAPACITY_SCHEMA, readLanesCapacity } from '../backlog-remediation.mjs';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const NOW_MS = Date.parse('2026-08-31T12:00:00.000Z');
const ACCOUNT = 'lane-alpha';
const LIMIT_OUTPUT =
  "error: You've hit your usage limit for the default model pool.\nTry again in 2 hours.\n";

function doctorReport() {
  return {
    observed: {
      capacityByProvider: {
        codex: { running: 1, slots: 4 },
      },
      codexAttribution: { count: 2, eligibleByCooldown: 1 },
    },
  };
}

function touchAt(path, nowMs, ageMs = 30_000) {
  const stamp = new Date(nowMs - ageMs);
  execFileSync('touch', ['-d', stamp.toISOString(), path]);
}

function writeDoctor(dir) {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'doctor.json');
  writeFileSync(path, JSON.stringify(doctorReport()));
  touchAt(path, NOW_MS);
}

function recordLimitViaProductionWriter(stateDir) {
  execFileSync(
    'python3',
    [
      '-c',
      `import sys; sys.path.insert(0, ${JSON.stringify(ROOT)}); ` +
        'from scripts.lanes import usage_ledger; ' +
        `usage_ledger.record_codex_terminal_limit(${JSON.stringify(stateDir)}, ` +
        `${JSON.stringify(ACCOUNT)}, ${JSON.stringify(LIMIT_OUTPUT)}, "limit", ` +
        `${NOW_MS / 1000}, ${NOW_MS / 1000 + 7200})`,
    ],
    { cwd: ROOT, env: { ...process.env, PYTHONPATH: ROOT } }
  );
}

describe('JOV-16313 usage ledger consumer entrypoints', () => {
  it('readLanesCapacity has no usagePools before a production write', () => {
    const dir = mkdtempSync(join(tmpdir(), 'usage-ledger-red-'));
    try {
      writeDoctor(dir);
      const capacity = readLanesCapacity({ lanesStateDir: dir, nowMs: NOW_MS });
      assert.ok(capacity);
      assert.equal(capacity.usagePools, null);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('production writer append + readLanesCapacity readback + idempotent replay', () => {
    const dir = mkdtempSync(join(tmpdir(), 'usage-ledger-green-'));
    try {
      writeDoctor(dir);
      assert.equal(
        readLanesCapacity({ lanesStateDir: dir, nowMs: NOW_MS })?.usagePools,
        null
      );

      recordLimitViaProductionWriter(dir);
      recordLimitViaProductionWriter(dir);
      touchAt(join(dir, 'usage-ledger.json'), NOW_MS);

      const admission = readUsageLedgerAdmission({
        lanesStateDir: dir,
        nowMs: NOW_MS,
      });
      assert.ok(admission?.projection?.pools?.length === 1);
      const pool = admission.readPoolState({
        provider: 'codex',
        accountId: ACCOUNT,
        pool: 'chatgpt-included',
      });
      assert.equal(pool.condition, 'exhausted');
      assert.equal(pool.freshness.status, 'fresh');

      const capacity = readLanesCapacity({ lanesStateDir: dir, nowMs: NOW_MS });
      assert.equal(
        capacity?.usagePools?.schema,
        'jovie.usage-ledger-ovie-projection/v1'
      );
      assert.equal(capacity.usagePools.pools.length, 1);
      assert.equal(capacity.provider?.accounts, 2);
      assert.equal(capacity.workers?.maxConcurrent, 4);

      const signals = {
        schema: CAPACITY_SCHEMA,
        observedAt: new Date(NOW_MS).toISOString(),
        workers: capacity.workers,
        provider: capacity.provider,
        cloneLatencyMs: 800,
        ci: { saturating: false, running: 0, queued: 0 },
        mergeQueue: { health: 'healthy', entries: 0 },
        pullRequests: [],
      };
      assert.ok(capacity.usagePools);
      assert.equal(signals.provider?.ready, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
