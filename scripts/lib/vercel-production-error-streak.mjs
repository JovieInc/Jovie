/**
 * Observe consecutive production deployments stuck in Vercel ERROR with the
 * same errorCode (JOV-17156 / JOV-7973).
 */

/**
 * @param {Record<string, unknown>} receipt
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   token?: string,
 *   vercelToken?: string,
 *   nowMs?: number,
 *   projectId?: string,
 * }} context
 */
export async function observeVercelProductionErrorStreak(
  receipt,
  context = {}
) {
  const {
    fetchImpl = fetch,
    token = '',
    vercelToken = '',
    nowMs = Date.now(),
    projectId = '',
  } = context;
  const streakTarget = Number(receipt.streak ?? 3);
  const resolvedProjectId =
    projectId || receipt.projectId || process.env.VERCEL_PROJECT_ID || '';
  const authToken = vercelToken || token || process.env.VERCEL_TOKEN || '';
  if (!authToken) return { ok: false, reason: 'vercel-token-missing' };
  if (!resolvedProjectId)
    return { ok: false, reason: 'vercel-project-id-missing' };

  const url = new URL('https://api.vercel.com/v6/deployments');
  url.searchParams.set('projectId', String(resolvedProjectId));
  url.searchParams.set('target', 'production');
  url.searchParams.set('limit', '25');

  let response;
  try {
    response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${authToken}` },
    });
  } catch {
    return { ok: false, reason: 'vercel-deployments-transport' };
  }
  if (!response.ok)
    return { ok: false, reason: `vercel-deployments-http-${response.status}` };

  let body;
  try {
    body = await response.json();
  } catch {
    return { ok: false, reason: 'vercel-deployments-json' };
  }
  const deployments = Array.isArray(body?.deployments) ? body.deployments : [];
  if (!deployments.length) {
    return {
      ok: true,
      lastProofAt: new Date(nowMs).toISOString(),
      reason: 'no-recent-production-deployments',
    };
  }

  let streak = 0;
  let errorCode = null;
  for (const row of deployments) {
    const state = String(row?.readyState ?? row?.state ?? '').toUpperCase();
    if (state !== 'ERROR') break;
    const code = String(
      row?.errorCode ?? row?.errorMessage ?? 'unknown-error'
    ).slice(0, 120);
    if (errorCode === null) errorCode = code;
    if (code !== errorCode) break;
    streak += 1;
  }

  if (streak >= streakTarget) {
    return {
      ok: false,
      reason: `production-error-streak-${streak}-code-${errorCode}`,
      url: deployments[0]?.url ?? receipt.location ?? null,
    };
  }

  return {
    ok: true,
    lastProofAt: new Date(nowMs).toISOString(),
    reason: `production-error-streak-${streak}`,
  };
}

export function deploymentRowLooksProduction(row) {
  const target = String(row?.target ?? '').toLowerCase();
  return target === 'production' || row?.meta?.target === 'production';
}

export function normalizeErrorCode(row) {
  return String(row?.errorCode ?? row?.errorMessage ?? 'unknown-error').slice(
    0,
    120
  );
}

export function countMatchingErrorStreak(deployments, streakTarget = 3) {
  let streak = 0;
  let errorCode = null;
  for (const row of deployments) {
    if (String(row?.readyState ?? '').toUpperCase() !== 'ERROR') break;
    const code = normalizeErrorCode(row);
    if (errorCode === null) errorCode = code;
    if (code !== errorCode) break;
    streak += 1;
  }
  return { streak, errorCode, alarming: streak >= streakTarget };
}
