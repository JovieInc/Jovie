import 'server-only';

import { callableSpec, hashCredential } from '@jovie/api-client';
import { createWebApiClient } from '@/lib/api-client/server';
import { env } from '@/lib/env-server';
import { PrivateStorageUnavailable } from './private-upload';

// The SDK derives its destination from the fourth token segment. Never
// authorize a different store ID supplied independently of that credential.
function storeId(token?: string) {
  return /^vercel_blob_rw_([a-zA-Z0-9]+)_.+$/.exec(token ?? '')?.[1];
}

export async function privateBlobOptions() {
  const token = env.PRIVATE_BLOB_READ_WRITE_TOKEN?.trim();
  const id = storeId(token);
  const apiToken = env.VERCEL_API_TOKEN?.trim();
  if (
    !token ||
    !id ||
    !apiToken ||
    id === storeId(env.BLOB_READ_WRITE_TOKEN?.trim()) ||
    id === env.BLOB_STORE_ID?.trim().replace(/^store_/, '')
  ) {
    throw new PrivateStorageUnavailable();
  }

  // Check the store itself before handing credentials to any SDK method.
  // api-budget: vercel-api 60/hr - one metadata lookup per private operation
  const expected = `store_${id}`;
  const host = callableSpec('vercel').hosts[0];
  if (!host) throw new PrivateStorageUnavailable();
  const url = new URL(`https://${host}/v1/storage/stores/${expected}`);
  if (env.VERCEL_TEAM_ID) url.searchParams.set('teamId', env.VERCEL_TEAM_ID);
  try {
    const client = createWebApiClient({
      provider: 'vercel',
      credential: hashCredential('vercel', apiToken),
      authorize: headers => {
        headers.set('Authorization', `Bearer ${apiToken}`);
      },
      fetch: (input, init) =>
        fetch(input, { ...init, redirect: 'error', cache: 'no-store' }),
    });
    const response = await client.request({
      url: url.href,
      timeoutMs: 5000,
      maxAttempts: 1,
      conditional: false,
    });
    const { store } = response.json<{
      store?: { id?: string; access?: string; type?: string };
    }>();
    if (
      response.status === 200 &&
      store?.id === expected &&
      store.type === 'blob' &&
      store.access === 'private'
    ) {
      return { token, access: 'private' } as const;
    }
  } catch {
    // Keep provider errors and credentials out of the response.
  }
  throw new PrivateStorageUnavailable();
}
