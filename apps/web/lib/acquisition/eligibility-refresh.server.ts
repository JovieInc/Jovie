import 'server-only';

import { runAfterResponse } from '@/lib/customer-voice/after-response';
import { resolveCommitSha } from '@/lib/observability/build-info';
import { getRedis } from '@/lib/redis';
import { logger } from '@/lib/utils/logger';
import { signupAdmissionVerdict } from './eligibility';
import {
  type AcquisitionEligibilityReport,
  getAcquisitionEligibility,
  readCachedAcquisitionEligibility,
} from './eligibility.server';

const refreshLockKey = () =>
  `acquisition:eligibility:refresh:v2:${resolveCommitSha() ?? 'unknown'}`;
const REFRESH_LOCK_SECONDS = 60;
const REFRESH_UNKNOWN_COOLDOWN_SECONDS = 5;
const REFRESH_POLL_MS = 500;

/**
 * Longest a signed-in claim waits for the signup checks. They normally take
 * about two seconds; the claim client gives up at 20.
 */
export const SIGNUP_CHECK_WAIT_MS = 8_000;

let refreshInFlight: Promise<AcquisitionEligibilityReport | null> | null = null;

function isDecisive(
  report: AcquisitionEligibilityReport | null
): report is AcquisitionEligibilityReport {
  return signupAdmissionVerdict(report) !== 'UNKNOWN';
}

async function tryRefreshLock(): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return true;
  try {
    const locked = await redis.set(refreshLockKey(), 1, {
      ex: REFRESH_LOCK_SECONDS,
      nx: true,
    });
    return locked === 'OK';
  } catch {
    // Without a shared lock, each instance still runs one check at a time.
    return true;
  }
}

/** An undecided result keeps a short lock, so retries cannot hammer GitHub. */
async function releaseRefreshLock(decisive: boolean): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    if (decisive) await redis.del(refreshLockKey());
    else {
      await redis.set(refreshLockKey(), 1, {
        ex: REFRESH_UNKNOWN_COOLDOWN_SECONDS,
      });
    }
  } catch (error) {
    logger.warn('[acquisition/eligibility] refresh unlock failed', error);
  }
}

async function runSharedRefresh(): Promise<AcquisitionEligibilityReport | null> {
  const deadline = Date.now() + SIGNUP_CHECK_WAIT_MS;
  for (;;) {
    const locked = await tryRefreshLock();
    const cached = await readCachedAcquisitionEligibility();
    if (isDecisive(cached)) {
      if (locked) await releaseRefreshLock(true);
      return cached;
    }
    if (locked) {
      const report = await getAcquisitionEligibility({ fresh: true });
      await releaseRefreshLock(isDecisive(report));
      return report;
    }
    if (Date.now() >= deadline) return null;
    await new Promise(resolve => setTimeout(resolve, REFRESH_POLL_MS));
  }
}

/** Start one shared check, or join the one already running. */
function startSharedRefresh(): Promise<AcquisitionEligibilityReport | null> {
  if (!refreshInFlight) {
    const refresh = runSharedRefresh()
      .catch(() => null)
      .finally(() => {
        refreshInFlight = null;
      });
    refreshInFlight = refresh;
    runAfterResponse(() => refresh);
  }
  return refreshInFlight;
}

/**
 * Renew a missing report without waiting, for anonymous requests. A stored
 * report is left alone, so chat traffic cannot repeat an undecided check.
 */
export async function refreshMissingEligibilityInBackground(): Promise<void> {
  if (await readCachedAcquisitionEligibility()) return;
  void startSharedRefresh();
}

/**
 * Report for one signed-in admission. The stored report lasts 10 minutes and
 * the scheduled producer runs every 30, so a missing or undecided report is
 * re-checked here instead of being read as a failed check. Null when no answer
 * arrived in time; the check keeps running for the next attempt.
 */
export async function readEligibilityForSignup(): Promise<AcquisitionEligibilityReport | null> {
  const cached = await readCachedAcquisitionEligibility();
  if (isDecisive(cached)) return cached;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>(resolve => {
    timer = setTimeout(() => resolve(null), SIGNUP_CHECK_WAIT_MS);
  });
  try {
    return await Promise.race([startSharedRefresh(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
