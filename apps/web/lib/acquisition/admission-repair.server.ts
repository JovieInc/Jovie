import 'server-only';
import { runAfterResponse } from '@/lib/customer-voice/after-response';
import { env } from '@/lib/env-server';
import { captureError } from '@/lib/error-tracking';
import { resolveCommitSha } from '@/lib/observability/build-info';
import { getRedis } from '@/lib/redis';
import {
  type AcquisitionEligibility,
  SIGNUP_ADMISSION_REQUIREMENT_IDS,
} from './eligibility';

type Scope = 'checks' | 'capacity' | 'learnings';

// Identity and artist-specific holds never enter the global incident stream.
export function reportSignupChecks(report: AcquisitionEligibility) {
  const causes = SIGNUP_ADMISSION_REQUIREMENT_IDS.filter(
    id => report.requirements.find(row => row.id === id)?.status !== 'green'
  );
  reportAdmissionState('checks', causes);
}

export function reportAdmissionState(scope: Scope, causes: readonly string[]) {
  if (env.VERCEL_ENV !== 'production') return;
  runAfterResponse(async () => {
    try {
      await sync(scope, causes);
    } catch {
      await captureError(
        'Signup admission repair failed',
        new Error('Could not reconcile admission repair'),
        { scope }
      );
    }
  });
}

const local = new Map<Scope, string[]>();

// State is shared across releases so a succeeding deployment can resolve a
// previous failure. The Linear fingerprint also survives retries and eviction.
async function sync(scope: Scope, causes: readonly string[]) {
  const key = 'signup-admission:repairs:v1:' + scope;
  let redis = getRedis();
  let previous = local.get(scope) ?? [];
  const current = causes.map(
    cause => 'signup-admission-' + cause.replaceAll('_', '-')
  );

  const lock = key + ':lock';
  if (redis) {
    try {
      previous = (await redis.get<string[]>(key)) ?? previous;
      if (current.join() === previous.join()) return;
      if ((await redis.set(lock, 1, { nx: true, ex: 120 })) !== 'OK') return;
      previous = (await redis.get<string[]>(key)) ?? previous;
    } catch {
      // An outage of the canary store can itself be the cause of a hold.
      redis = null;
    }
  }
  try {
    if (current.join() === previous.join()) return;
    const {
      closeLinearIssueByFingerprint,
      upsertLinearIssueByTitleFingerprint,
      remediationTriggersEnabled,
    } = await import('../../../../scripts/lib/linear-issue-intake.mjs');
    const build = resolveCommitSha() ?? 'unknown';
    const active = new Set(previous);
    for (const fingerprint of current) {
      if (active.has(fingerprint)) continue;
      await captureError('Signup admission closed', new Error(fingerprint), {
        fingerprint,
        build,
      });
      if (!remediationTriggersEnabled()) continue;
      const result = await upsertLinearIssueByTitleFingerprint({
        fingerprint,
        labelKey: fingerprint,
        title: `Signup admission closed (${fingerprint})`,
        description: `Production signup is blocked by ${fingerprint} on build ${build}. Verify the same signup check passes again without changing its limits.`,
        preserveOpenState: true,
        apiKey: env.LINEAR_API_KEY,
      });
      if (!result.ok) throw new Error('Admission intake failed');
      active.add(fingerprint);
      local.set(scope, [...active]);
      await redis?.set(key, [...active]);
    }
    for (const fingerprint of previous) {
      if (current.includes(fingerprint) || !remediationTriggersEnabled())
        continue;
      const result = await closeLinearIssueByFingerprint({
        fingerprint,
        labelKey: fingerprint,
        runId: build,
        comment: `Signup check recovered on build ${build}.`,
        apiKey: env.LINEAR_API_KEY,
      });
      if (!result.ok) throw new Error('Admission resolution failed');
      active.delete(fingerprint);
      local.set(scope, [...active]);
      await redis?.set(key, [...active]);
    }
  } finally {
    await redis?.del(lock);
  }
}
