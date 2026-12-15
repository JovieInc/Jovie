// api-budget: cloudflare-api 0/hr - funding disabled, no live evaluation requests permitted
import { readFileSync } from 'node:fs';
import { createApiClient } from '../../packages/api-client/client.ts';

const routing = JSON.parse(
  readFileSync(
    new URL('../../apps/web/lib/ai/routing.json', import.meta.url),
    'utf8'
  )
);

/** Only the live transport uses credentials. Offline judges inject their own client. */
export function createWorkersAiClient(options) {
  if (routing.providers?.['workers-ai']?.enabled !== true) {
    throw new Error(
      'Workers AI disabled because startup credits exclude inference'
    );
  }
  return createApiClient(options);
}
