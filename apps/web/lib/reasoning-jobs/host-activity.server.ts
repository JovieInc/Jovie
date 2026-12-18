import 'server-only';

// api-budget: github-user-core 10/hr - one repository_dispatch per reasoning host activity, at most ten per job at six jobs per day

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { HostActivityKind } from '@jovie/agent-transport-contracts/reasoning-job';
import { createWebGitHubClient } from '@/lib/api-client/server';
import { env } from '@/lib/env-server';

export const HOST_ACTIVITY_EVENT_TYPE = 'reasoning_host_activity';
export const HOST_ACTIVITY_SIGNATURE_HEADER = 'x-jovie-signature-256';
export const HOST_ACTIVITY_TIMESTAMP_HEADER = 'x-jovie-timestamp';
const MAX_SIGNATURE_SKEW_MS = 5 * 60 * 1000;

export interface HostActivityRequest {
  readonly runId: string;
  readonly issueId: string;
  readonly identifier: string;
  readonly kind: HostActivityKind;
  readonly token: string;
  readonly idempotencyKey: string;
}

export function signHostActivity(
  timestamp: string,
  payload: string,
  secret: string
): string {
  const digest = createHmac('sha256', secret)
    .update(`${timestamp}.${payload}`)
    .digest('hex');
  return `sha256=${digest}`;
}

export function verifyHostActivitySignature(input: {
  readonly payload: string;
  readonly signature: string | null;
  readonly timestamp: string | null;
  readonly secret: string;
  readonly nowMs: number;
}): boolean {
  const { payload, signature, timestamp, secret, nowMs } = input;
  if (!signature || !timestamp || !/^\d{10,13}$/.test(timestamp)) return false;
  const at = Number(timestamp.length === 10 ? `${timestamp}000` : timestamp);
  if (Math.abs(nowMs - at) > MAX_SIGNATURE_SKEW_MS) return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(signature);
  if (!match?.[1]) return false;
  const expected = Buffer.from(
    signHostActivity(timestamp, payload, secret).slice('sha256='.length),
    'hex'
  );
  const actual = Buffer.from(match[1], 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function dispatchHostActivity(
  request: HostActivityRequest
): Promise<void> {
  const token = env.GH_DISPATCH_TOKEN;
  if (!token) throw new Error('GH_DISPATCH_TOKEN is not configured');
  const owner = env.VERCEL_GIT_REPO_OWNER ?? 'JovieInc';
  const repo = env.VERCEL_GIT_REPO_SLUG ?? 'Jovie';
  const response = await createWebGitHubClient({ token }).rest(
    'POST',
    `repos/${owner}/${repo}/dispatches`,
    {
      event_type: HOST_ACTIVITY_EVENT_TYPE,
      client_payload: {
        run_id: request.runId,
        issue_id: request.issueId,
        issue_identifier: request.identifier,
        kind: request.kind,
        token: request.token,
        idempotency_key: request.idempotencyKey,
      },
    },
    { priority: 'default' }
  );
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Host activity dispatch failed: HTTP ${response.status}`);
  }
}
