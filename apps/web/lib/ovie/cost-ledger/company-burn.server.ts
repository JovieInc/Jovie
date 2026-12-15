import 'server-only';

import { postgresRecordBackend } from '@/lib/ovie/mcp/postgres-backend';
import { COMPANY_BURN_KEY, decodeCompanyBurn } from './company-burn';
import { reconcileProviderDelivery } from './provider-delivery';

export async function readCompanyCosts() {
  const snapshot = await postgresRecordBackend().get(COMPANY_BURN_KEY);
  const now = new Date();
  return {
    ledger: decodeCompanyBurn(snapshot, now),
    delivery: reconcileProviderDelivery(
      snapshot && typeof snapshot === 'object' && 'providerDelivery' in snapshot
        ? snapshot.providerDelivery
        : null,
      now
    ),
  };
}
