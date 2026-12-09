import 'server-only';

import { postgresRecordBackend } from '@/lib/ovie/mcp/postgres-backend';
import { COMPANY_BURN_KEY, decodeCompanyBurn } from './company-burn';

export async function readCompanyBurn() {
  const snapshot = await postgresRecordBackend().get(COMPANY_BURN_KEY);
  return decodeCompanyBurn(snapshot, new Date());
}
