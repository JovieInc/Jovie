// Pure validation shared by the production promotion gate and signup.
export const SHA = /^[0-9a-f]{40}$/;
export const EXECUTING_SOURCES = new Set(['playwright-run']);
export const CLOCK_SKEW_MS = 5 * 60 * 1000;
export const EVIDENCE_SCHEMA = 'jovie.journey-evidence/v1';
export function validateEvidence(ev, journey, range, nowMs) {
  const r = [];
  if (!ev || typeof ev !== 'object') return ['evidence missing'];
  if (ev.schema !== EVIDENCE_SCHEMA) r.push('wrong evidence schema');
  if (ev.journey !== journey) r.push(`evidence is for journey ${ev.journey}`);
  if (
    !SHA.test(ev.candidateSha ?? '') ||
    ev.candidateSha !== range.candidateSha
  )
    r.push('evidence is not for the exact candidate SHA');
  if (ev.deploymentSha !== undefined && ev.deploymentSha !== range.candidateSha)
    r.push('evidence deployment is not the candidate SHA');
  if (!EXECUTING_SOURCES.has(ev.source))
    r.push(
      `source ${ev.source} did not execute the journey (dispatch/placeholder)`
    );
  if (ev.conclusion !== 'success') r.push('run conclusion is not success');
  if (!ev.runId || !ev.runUrl) r.push('missing run id/url');
  const t = ev.tests ?? {};
  if (!Number.isInteger(t.total) || t.total < 1) r.push('no tests executed');
  if (t.skipped !== 0) r.push('journey has skipped tests');
  if (t.failed !== 0) r.push('journey has failed tests');
  if (t.passed !== t.total) r.push('not every journey test passed');
  const providers = Array.isArray(ev.providers) ? ev.providers : [];
  if (providers.length === 0) r.push('no provider mode recorded');
  if (ev.mocked === true || providers.some(p => p.mode === 'mock'))
    r.push('journey used mocked providers');
  if (
    journey === 'billing' &&
    !providers.some(p => p.name === 'stripe' && p.mode === 'test')
  )
    r.push('billing journey did not run against real Stripe test mode');
  if (
    journey === 'auth' &&
    !providers.some(p => p.name === 'auth' && p.mode === 'real')
  )
    r.push('auth journey did not run against the real auth provider');
  const expired = (ev.quarantinedExclusions ?? []).filter(q => {
    const ms = Date.parse(q.expiresAt);
    return Number.isNaN(ms) || ms < nowMs;
  });
  if (expired.length)
    r.push('journey excluded tests via an expired quarantine');
  const done = Date.parse(ev.completedAt);
  if (Number.isNaN(done)) r.push('missing completion time');
  else if (done > nowMs + CLOCK_SKEW_MS)
    r.push('evidence completed in the future');
  return r;
}
