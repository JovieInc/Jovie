import 'server-only';

import { resolveHudGithubToken } from '@/lib/github/hud-token.server';
import { CLEAN_MERGES_REPORT_URL } from './clean-merges';
import {
  LANES_GIST_URL,
  LIVE_VERSION_URL,
  MAIN_COMMIT_URL,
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

export async function readShippingRegistry(
  now = new Date()
): Promise<ShippingRegistryView> {
  if (cached && now.getTime() - cached.at < CACHE_MS) return cached.view;

  const token = await resolveHudGithubToken().catch(() => null);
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
    readJson(MAIN_COMMIT_URL, githubHeaders).catch(() => ({
      ok: false,
      status: 0,
      body: null,
      readAt: now.toISOString(),
    })),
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
