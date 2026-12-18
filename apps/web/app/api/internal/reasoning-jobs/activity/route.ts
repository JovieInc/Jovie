/**
 * Reasoning-job host activity bridge (JOV-17528).
 *
 * The reasoning-job workflow parks on a hook while a lane host runs the work
 * only it can do (GBrain reads and writes, Hyperagent and Grok CLIs). The host
 * receives a `reasoning_host_activity` repository_dispatch carrying the hook
 * token, reads the activity input here (GET), and posts the result back
 * (POST), which resumes the workflow.
 *
 * Security: HMAC-SHA256 over `<timestamp>.<payload>` in
 * `x-jovie-signature-256` as `sha256=<hex>`, with `x-jovie-timestamp`
 * inside a five-minute window, keyed by REASONING_HOST_ACTIVITY_SECRET. The
 * GET payload is the token; the POST payload is the raw body. Fails closed
 * when the secret is unset or the workflow flag is off. A hook accepts one
 * result and is disposed, so a replayed POST resumes nothing.
 */

import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { getHookByToken, resumeHook } from 'workflow/api';
import { HookNotFoundError } from 'workflow/errors';
import { z } from 'zod';
import { type AccessPolicy, defineRoute } from '@/lib/api/route-pipeline';
import { env } from '@/lib/env-server';
import { isHostActivityToken } from '@/lib/reasoning-jobs/contract';
import {
  HOST_ACTIVITY_SIGNATURE_HEADER,
  HOST_ACTIVITY_TIMESTAMP_HEADER,
  verifyHostActivitySignature,
} from '@/lib/reasoning-jobs/host-activity.server';
import { isReasoningJobWorkflowEnabled } from '@/lib/reasoning-jobs/start.server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROUTE = '/api/internal/reasoning-jobs/activity';
const MAX_BODY_BYTES = 256 * 1024;

const ResultSchema = z
  .object({
    token: z.string().refine(isHostActivityToken, 'invalid token'),
    result: z
      .object({
        ok: z.boolean(),
        model: z.string().max(120).nullable().optional(),
        output: z.unknown().optional(),
        error: z.string().max(2000).nullable().optional(),
      })
      .strict(),
  })
  .strict();

function signedHostAccess(
  payloadOf: (request: NextRequest) => Promise<string>
): AccessPolicy<null> {
  return {
    name: 'reasoning-host-activity-signature',
    async authorize(request) {
      const secret = env.REASONING_HOST_ACTIVITY_SECRET;
      if (!secret || !isReasoningJobWorkflowEnabled()) {
        return { ok: false, status: 503, body: { error: 'not configured' } };
      }
      const payload = await payloadOf(request);
      const valid = verifyHostActivitySignature({
        payload,
        signature: request.headers.get(HOST_ACTIVITY_SIGNATURE_HEADER),
        timestamp: request.headers.get(HOST_ACTIVITY_TIMESTAMP_HEADER),
        secret,
        nowMs: Date.now(),
      });
      return valid
        ? { ok: true, auth: null }
        : { ok: false, status: 401, body: { error: 'invalid signature' } };
    },
  };
}

const notFound = () =>
  NextResponse.json({ error: 'not found' }, { status: 404 });

export const GET = defineRoute(
  {
    route: ROUTE,
    access: signedHostAccess(async request =>
      Promise.resolve(request.nextUrl.searchParams.get('token') ?? '')
    ),
  },
  async ({ request }) => {
    const token = request.nextUrl.searchParams.get('token') ?? '';
    if (!isHostActivityToken(token)) {
      return NextResponse.json({ error: 'invalid token' }, { status: 400 });
    }
    try {
      const hook = await getHookByToken(token);
      return NextResponse.json({
        runId: hook.runId,
        activity: await hook.metadata,
      });
    } catch (error) {
      if (HookNotFoundError.is(error)) return notFound();
      throw error;
    }
  }
);

export const POST = defineRoute(
  {
    route: ROUTE,
    access: signedHostAccess(async request => {
      const text = await request.clone().text();
      return text.length > MAX_BODY_BYTES ? '' : text;
    }),
    body: { schema: ResultSchema, maxBodySize: MAX_BODY_BYTES },
  },
  async ({ body }) => {
    try {
      const resumed = await resumeHook(body.token, body.result);
      return NextResponse.json({ resumed: true, runId: resumed.runId });
    } catch (error) {
      if (HookNotFoundError.is(error)) return notFound();
      throw error;
    }
  }
);
