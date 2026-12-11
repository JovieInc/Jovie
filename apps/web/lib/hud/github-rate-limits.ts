import 'server-only';

// api-budget: github-user-core 30/hr - HUD GitHub rate limit panel (core + GraphQL probes)
import { ApiError } from '@jovie/api-client';

import { createWebGitHubClient } from '@/lib/api-client/server';
import { env } from '@/lib/env-server';
import type {
  HudGithubRateLimitBucket,
  HudGithubRateLimitsPayload,
} from '@/types/hud-shipper';

function parseHeaderInt(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function bucketFromHeaders(
  limitHeader: string | null,
  remainingHeader: string | null,
  resetHeader: string | null
): HudGithubRateLimitBucket | null {
  const limit = parseHeaderInt(limitHeader);
  const remaining = parseHeaderInt(remainingHeader);
  const resetEpoch = parseHeaderInt(resetHeader);
  if (limit === null || remaining === null || resetEpoch === null) {
    return null;
  }

  return {
    limit,
    remaining,
    resetAtIso: new Date(resetEpoch * 1000).toISOString(),
  };
}

export async function getHudGithubRateLimits(): Promise<HudGithubRateLimitsPayload> {
  const generatedAtIso = new Date().toISOString();
  const token = env.HUD_GITHUB_TOKEN;
  const owner = env.HUD_GITHUB_OWNER;
  const repo = env.HUD_GITHUB_REPO;

  if (!token || !owner || !repo) {
    return {
      availability: 'not_configured',
      core: null,
      graphql: null,
      generatedAtIso,
    };
  }

  const github = createWebGitHubClient({ token });

  try {
    const coreResponse = await github.rest(
      'GET',
      `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      undefined,
      {
        priority: 'poll',
        cacheTtlMs: 30_000,
        coalesce: true,
      }
    );

    const core = bucketFromHeaders(
      coreResponse.headers.get('x-ratelimit-limit'),
      coreResponse.headers.get('x-ratelimit-remaining'),
      coreResponse.headers.get('x-ratelimit-reset')
    );

    let graphql: HudGithubRateLimitBucket | null = null;
    try {
      const data = await github.graphql<{
        rateLimit?: {
          limit?: number;
          remaining?: number;
          resetAt?: string;
        };
      }>(
        `query HudRateLimit { rateLimit { limit remaining resetAt } }`,
        {},
        { priority: 'poll', cacheTtlMs: 30_000, coalesce: true }
      );
      const rateLimit = data.rateLimit;
      if (
        typeof rateLimit?.limit === 'number' &&
        typeof rateLimit.remaining === 'number' &&
        typeof rateLimit.resetAt === 'string'
      ) {
        graphql = {
          limit: rateLimit.limit,
          remaining: rateLimit.remaining,
          resetAtIso: rateLimit.resetAt,
        };
      }
    } catch {
      graphql = null;
    }

    return {
      availability: 'available',
      core,
      graphql,
      generatedAtIso,
    };
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'Failed to load rate limits';
    return {
      availability: 'error',
      core: null,
      graphql: null,
      errorMessage: message,
      generatedAtIso,
    };
  }
}
