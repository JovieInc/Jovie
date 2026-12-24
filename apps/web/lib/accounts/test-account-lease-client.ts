/**
 * Client for the production test-account lease routes (Tim, 2026-11-28),
 * used by `scripts/test-account.ts`. An agent asks for a test account here
 * and, when done, releases it. It never deletes anything: the cleanup job
 * on the server removes the account once the lease has expired.
 */

const LEASE_PATHS: Record<string, string> = {
  create: '/api/internal/test-accounts',
  release: '/api/internal/test-accounts/release',
};

export interface TestAccountLeaseCall {
  readonly action: string;
  readonly origin: string;
  readonly secret: string | undefined;
  readonly body: Record<string, unknown>;
  readonly fetchImpl?: typeof fetch;
}

export async function callTestAccountLease({
  action,
  origin,
  secret,
  body,
  fetchImpl = fetch,
}: TestAccountLeaseCall): Promise<unknown> {
  const path = LEASE_PATHS[action];
  if (!path) throw new Error(`unknown action: ${action}`);
  if (!secret) throw new Error('CRON_SECRET is not set');
  const url = new URL(path, origin);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error('origin must be https (or localhost)');
  }
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${secret}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (!response.ok) {
    const reason =
      (json as { error?: unknown } | null)?.error ?? text.slice(0, 200);
    throw new Error(`${action} failed: HTTP ${response.status} ${reason}`);
  }
  return json;
}

export interface TestAccountLeaseFlags {
  readonly owner?: string;
  readonly run?: string;
  readonly purpose?: string;
  readonly 'ttl-hours'?: string;
  readonly inbox?: boolean;
  readonly lease?: string;
  readonly token?: string;
}

/** Turns CLI flags into a request body; throws on a missing required flag. */
export function leaseRequestBody(
  action: string,
  flags: TestAccountLeaseFlags,
  envToken: string | undefined = undefined
): Record<string, unknown> {
  if (action === 'create') {
    if (!flags.owner || !flags.run)
      throw new Error('create needs --owner and --run');
    const body: Record<string, unknown> = {
      owner: flags.owner,
      runId: flags.run,
    };
    if (flags.purpose) body.purpose = flags.purpose;
    if (flags.inbox) body.inbox = true;
    if (flags['ttl-hours'] !== undefined) {
      const ttl = Number(flags['ttl-hours']);
      if (!Number.isFinite(ttl))
        throw new Error('--ttl-hours must be a number');
      body.ttlHours = ttl;
    }
    return body;
  }
  if (action === 'release') {
    const releaseToken = flags.token ?? envToken;
    if (!flags.lease || !releaseToken)
      throw new Error(
        'release needs --lease and the release token (--token or TEST_ACCOUNT_RELEASE_TOKEN)'
      );
    return { leaseId: flags.lease, releaseToken };
  }
  throw new Error(`unknown action: ${action}`);
}
