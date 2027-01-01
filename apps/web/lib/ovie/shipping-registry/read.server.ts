import 'server-only';

import { createWebGitHubClient } from '@/lib/api-client/server';
import { resolveHudGithubToken } from '@/lib/github/hud-token.server';
import { CLEAN_MERGES_REPORT_URL } from './clean-merges';
import {
  LANES_GIST_URL,
  LIVE_VERSION_URL,
  projectShippingRegistry,
  type ShippingRegistryView,
} from './project';

const READ_TIMEOUT_MS = 8_000;
const CACHE_MS = 45_000;

let cached: { at: number; view: ShippingRegistryView } | null = null;

async function readJson(
  url: string,
  headers?: Record<string, string>
): Promise<{ ok: boolean; status: number; body: unknown; readAt: string }> {
  const readAt = new Date().toISOString();
  const response = await fetch(url, {
    cache: 'no-store',
    headers,
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    redirect: headers?.Authorization ? 'error' : 'follow',
  });
  if (!response.ok)
    return { ok: false, status: response.status, body: null, readAt };
  return {
    ok: true,
    status: response.status,
    body: await response.json(),
    readAt,
  };
}

async function readMainCommit(token: string | null, fallbackAt: string) {
  const readAt = new Date().toISOString();
  if (!token) return { ok: false, status: 0, body: null, readAt: fallbackAt };
  try {
    const response = await createWebGitHubClient({ token }).rest(
      'GET',
      'repos/JovieInc/Jovie/commits/main',
      undefined,
      {
        priority: 'poll',
        timeoutMs: READ_TIMEOUT_MS,
        cacheTtlMs: CACHE_MS,
        coalesce: true,
      }
    );
    if (response.status < 200 || response.status >= 300) {
      return { ok: false, status: response.status, body: null, readAt };
    }
    return {
      ok: true,
      status: response.status,
      body: response.json(),
      readAt,
    };
  } catch {
    return { ok: false, status: 0, body: null, readAt: fallbackAt };
  }
}

export async function readShippingRegistry(
  now = new Date()
): Promise<ShippingRegistryView> {
  if (cached && now.getTime() - cached.at < CACHE_MS) return cached.view;

  const token = (await resolveHudGithubToken().catch(() => null)) ?? null;
  const githubHeaders = {
    Accept: 'application/vnd.github+json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const [lanes, live, main, clean] = await Promise.all([
    readJson(LANES_GIST_URL).catch(() => ({
      ok: false,
      status: 0,
      body: null,
      readAt: now.toISOString(),
    })),
    readJson(LIVE_VERSION_URL).catch(() => ({
      ok: false,
      status: 0,
      body: null,
      readAt: now.toISOString(),
    })),
    readMainCommit(token, now.toISOString()),
    readJson(CLEAN_MERGES_REPORT_URL, githubHeaders).catch(() => ({
      ok: false,
      status: 0,
      body: null,
      readAt: now.toISOString(),
    })),
  ]);

  const liveBody = live.body as { buildId?: unknown } | null;
  const mainBody = main.body as { sha?: unknown } | null;
  const view = projectShippingRegistry({
    nowIso: now.toISOString(),
    lanes: lanes.ok ? lanes.body : null,
    lanesReadAt: lanes.ok ? lanes.readAt : null,
    liveBuildId:
      live.ok && typeof liveBody?.buildId === 'string'
        ? liveBody.buildId
        : null,
    liveReadAt: live.ok ? live.readAt : null,
    mainSha: main.ok && typeof mainBody?.sha === 'string' ? mainBody.sha : null,
    mainReadAt: main.ok ? main.readAt : null,
    cleanMergesReport: clean.ok ? clean.body : null,
    cleanMergesLanded: clean.ok,
    cleanMergesReadFailed: !clean.ok && clean.status !== 404,
  });
  cached = { at: now.getTime(), view };
  return view;
}
