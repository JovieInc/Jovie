/**
 * Observe consecutive production deployments stuck in Vercel ERROR with the
 * same errorCode (JOV-17156 / JOV-7973).
 */
// api-budget: vercel-api 3/hr - one production deployments list per twenty-minute error-streak observer
import { ApiError, createApiClient } from '../../packages/api-client/client.ts';
import { providerSpec } from '../../packages/api-client/contract.ts';
import { hashCredential } from '../../packages/api-client/store.ts';

/**
 * @param {Record<string, unknown>} receipt
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   token?: string,
 *   vercelToken?: string,
 *   nowMs?: number,
 *   projectId?: string,
 *   teamId?: string,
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
    teamId = process.env.VERCEL_ORG_ID ?? '',
  } = context;
  const streakTarget = Number(receipt.streak ?? 3);
  const resolvedProjectId =
    projectId || receipt.projectId || process.env.VERCEL_PROJECT_ID || '';
  const authToken = vercelToken || token || process.env.VERCEL_TOKEN || '';
  if (!authToken) return { ok: false, reason: 'vercel-token-missing' };
  if (!resolvedProjectId)
    return { ok: false, reason: 'vercel-project-id-missing' };

  const spec = providerSpec('vercel');
  const query = new URLSearchParams({
    projectId: String(resolvedProjectId),
    target: 'production',
    limit: '25',
  });
  if (teamId) query.set('teamId', String(teamId));
  const deploymentsUrl = `https://${spec.hosts[0]}/v6/deployments?${query}`;
  const client = createApiClient({
    provider: 'vercel',
    credential: hashCredential('vercel', authToken),
    authorize: headers => {
      headers.set('authorization', `Bearer ${authToken}`);
    },
    fetch: fetchImpl,
  });

  let response;
  try {
    response = await client.request({
      url: deploymentsUrl,
      method: 'GET',
      priority: 'repair',
      write: false,
      idempotent: true,
      timeoutMs: 15_000,
      maxAttempts: 2,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status) {
      return {
        ok: false,
        reason: `vercel-deployments-http-${error.status}`,
      };
    }
    return {
      ok: false,
      reason:
        error instanceof ApiError
          ? `vercel-deployments-${error.kind}`
          : 'vercel-deployments-transport',
    };
  }
  if (response.status >= 400) {
    return { ok: false, reason: `vercel-deployments-http-${response.status}` };
  }

  /** @type {{ deployments?: Array<Record<string, unknown>> }} */
  let body;
  try {
    body = /** @type {{ deployments?: Array<Record<string, unknown>> }} */ (
      response.json()
    );
  } catch {
    return { ok: false, reason: 'vercel-deployments-json' };
  }
  const deployments = Array.isArray(body.deployments) ? body.deployments : [];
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
