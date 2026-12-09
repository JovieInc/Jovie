import { spawnSync } from 'node:child_process';
import { type ApiClientOptions, ApiError } from './client.ts';
import { createGitHubClient } from './github.ts';

export function githubRemote(url: string) {
  const scp = /^(?:[^@/\s]+@)?([\w.-]+):([^/].+)$/.exec(url);
  const remote = new URL(scp ? `ssh://${scp[1]}/${scp[2]}` : url);
  const path = /^\/([\w.-]+)\/([\w.-]+)$/.exec(
    remote.pathname.replace(/\/$/, '').replace(/\.git$/, '')
  );
  if (!path || !['https:', 'ssh:'].includes(remote.protocol))
    throw new Error('Expected a GitHub HTTPS or SSH origin');
  const host =
    remote.hostname === 'ssh.github.com' ? 'github.com' : remote.hostname;
  const base =
    host === 'github.com'
      ? 'https://api.github.com'
      : host.endsWith('.ghe.com')
        ? `https://api.${host}`
        : `https://${host}${remote.protocol === 'https:' && remote.port ? `:${remote.port}` : ''}/api/v3`;
  return { host, base, repository: `${path[1]}/${path[2]}` };
}

export function githubCliToken(host: string, cwd: string) {
  const result = spawnSync('gh', ['auth', 'token', '--hostname', host], {
    cwd,
    encoding: 'utf8',
    timeout: 10_000,
  });
  return result.status === 0 ? result.stdout.trim() : '';
}

export function isActionsQuotaDeferred(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.kind === 'budget' ||
      error.kind === 'shed' ||
      error.failure === 'primary' ||
      error.failure === 'secondary')
  );
}

type ActionsOptions = Pick<
  ApiClientOptions,
  'fetch' | 'store' | 'now' | 'sleep' | 'random' | 'log'
> & {
  token: string;
  base: string;
  repository: string;
  maxWaitMs?: number;
  onWait?: (ms: number) => void;
};

export function createGitHubActionsClient({
  base,
  repository,
  maxWaitMs = 120_000,
  onWait,
  fetch: transport = globalThis.fetch,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = Date.now,
  ...options
}: ActionsOptions) {
  let remainingWaitMs = maxWaitMs;
  const waitForRetry = async (ms: number) => {
    remainingWaitMs -= ms;
    if (ms >= 1000) onWait?.(ms);
    await sleep(ms);
  };
  const github = createGitHubClient({
    ...options,
    now,
    fetch: (url, init) => transport(url, { ...init, redirect: 'manual' }),
    sleep: async ms => {
      if (ms > remainingWaitMs) {
        throw new ApiError('budget', 'github', 'Actions wait budget spent', {
          retryAt: now() + ms,
        });
      }
      await waitForRetry(ms);
    },
  });
  const request = (
    endpoint: string,
    { body, conditional = true }: { body?: object; conditional?: boolean } = {}
  ) =>
    github.rest(
      body ? 'POST' : 'GET',
      `${base}/repos/${repository}/actions/${endpoint}`,
      body,
      {
        priority: 'merge',
        conditional,
        idempotent: !body,
        maxWaitMs: remainingWaitMs,
        headers: body ? { 'content-type': 'application/json' } : undefined,
      }
    );

  async function downloadArtifact(id: number) {
    const response = await request(`artifacts/${id}/zip`, {
      conditional: false,
    });
    const location = response.headers.get('location');
    if (response.status !== 302 || !location) return null;
    const url = new URL(location);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    for (const delay of [0, 1000, 3000]) {
      if (delay > remainingWaitMs) break;
      if (delay) await waitForRetry(delay);
      try {
        const archive = await transport(url, {
          redirect: 'error',
          signal: AbortSignal.timeout(20_000),
        });
        if (archive.status >= 500) {
          await archive.body?.cancel();
          continue;
        }
        if (!archive.ok || !archive.body) return null;
        const chunks: Uint8Array[] = [];
        let size = 0;
        for await (const chunk of archive.body) {
          size += chunk.length;
          if (size > 64 * 1024) return null;
          chunks.push(chunk);
        }
        return Buffer.concat(chunks);
      } catch {
        continue;
      }
    }
    throw new ApiError('exhausted', 'github', 'artifact storage unavailable', {
      failure: 'transient',
    });
  }

  return { request, downloadArtifact };
}
