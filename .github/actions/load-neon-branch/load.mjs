import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export async function loadConnection(env, request = fetch) {
  const {
    NEON_PROJECT_ID: project,
    NEON_API_KEY: key,
    NEON_BRANCH_ID: id,
    NEON_SCOPE: scope,
    NEON_POOLED: pooled,
    GITHUB_RUN_ID: run,
    GITHUB_RUN_ATTEMPT: attempt,
  } = env;
  if (
    !key ||
    !project ||
    !/^[a-z0-9-]+$/.test(project) ||
    !/^br-[a-z0-9-]+$/.test(id) ||
    !/^\d+$/.test(run) ||
    !/^\d+$/.test(attempt) ||
    !['ci', 'visual'].includes(scope) ||
    !['true', 'false'].includes(pooled)
  ) {
    throw new Error('Invalid Neon branch inputs');
  }

  async function read(path) {
    const response = await request(
      `https://console.neon.tech/api/v2/projects/${project}/${path}`,
      {
        headers: { Authorization: `Bearer ${key}` },
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      }
    );
    if (!response.ok) throw new Error('Neon lookup failed');
    return response.json();
  }

  // A missing branch_id would select the default database in the Neon API.
  const { branch } = await read(`branches/${id}`);
  const expected =
    scope === 'ci'
      ? `ci-neon-run-${run}-${attempt}`
      : `visual-regression-${run}`;
  if (
    branch.id !== id ||
    branch.name !== expected ||
    branch.project_id !== project ||
    branch.default ||
    branch.protected
  ) {
    throw new Error('Expected an isolated Neon branch owned by this run');
  }

  const params = new URLSearchParams({
    branch_id: id,
    database_name: 'neondb',
    role_name: 'neondb_owner',
    pooled,
  });
  const { uri } = await read(`connection_uri?${params}`);
  const url = new URL(uri);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname.endsWith('.neon.tech') ||
    url.username !== 'neondb_owner' ||
    url.pathname !== '/neondb' ||
    !url.password ||
    /[\r\n]/.test(decodeURIComponent(uri))
  ) {
    throw new Error('Invalid branch connection');
  }
  return url;
}

export function publishConnection(url, output, mask = console.log) {
  for (const value of new Set([
    url.href,
    url.password,
    decodeURIComponent(url.password),
  ])) {
    mask(`::add-mask::${value.replaceAll('%', '%25')}`);
  }
  appendFileSync(output, `database_url=${url.href}\n`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    publishConnection(
      await loadConnection(process.env),
      process.env.GITHUB_OUTPUT
    );
  } catch {
    // API errors and URL parsing exceptions can include credentials.
    console.error('Failed to resolve the isolated Neon branch for this run.');
    process.exitCode = 1;
  }
}
