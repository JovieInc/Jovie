/**
 * Client for the production test-account lease routes (Tim, 2026-11-28).
 * An agent asks for a test account here and, when done, releases it. It
 * never deletes anything: the cleanup job on the server removes the account
 * once the lease has expired.
 */

/** @type {Record<string, string>} */
const PATHS = {
  create: '/api/internal/test-accounts',
  release: '/api/internal/test-accounts/release',
};

/** @param {{action: string, origin: string, secret: string|undefined, body: object, fetchImpl?: typeof fetch}} input */
export async function callTestAccountLease({
  action,
  origin,
  secret,
  body,
  fetchImpl = fetch,
}) {
  if (!PATHS[action]) throw new Error(`unknown action: ${action}`);
  if (!secret) throw new Error('CRON_SECRET is not set');
  const url = new URL(PATHS[action], origin);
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
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // leave null; reported below
  }
  if (!response.ok) {
    const reason = json?.error ?? text.slice(0, 200);
    throw new Error(`${action} failed: HTTP ${response.status} ${reason}`);
  }
  return json;
}

/** Turns CLI flags into a request body; throws on a missing required flag. */
export function leaseRequestBody(action, values) {
  if (action === 'create') {
    if (!values.owner || !values.run)
      throw new Error('create needs --owner and --run');
    const body = { owner: values.owner, runId: values.run };
    if (values.purpose) body.purpose = values.purpose;
    if (values['ttl-hours'] !== undefined) {
      const ttl = Number(values['ttl-hours']);
      if (!Number.isFinite(ttl))
        throw new Error('--ttl-hours must be a number');
      body.ttlHours = ttl;
    }
    return body;
  }
  if (action === 'release') {
    const releaseToken = values.token ?? process.env.TEST_ACCOUNT_RELEASE_TOKEN;
    if (!values.lease || !releaseToken)
      throw new Error(
        'release needs --lease and the release token (--token or TEST_ACCOUNT_RELEASE_TOKEN)'
      );
    return { leaseId: values.lease, releaseToken };
  }
  throw new Error(`unknown action: ${action}`);
}
