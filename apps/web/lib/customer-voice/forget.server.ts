import 'server-only';

import { postCustomerEventToSummer } from '@/lib/actions/fleet/summer-transport';
import { captureCriticalError } from '@/lib/error-tracking';
import { CUSTOMER_VOICE_SOURCE_PREFIX } from './record.server';
import { customerVoiceSignatureHeaders } from './signature';

const FORGET_SCHEMA = 'jovie.company-record-forget/v1';
const MAX_IDS = 100;
const EMAIL_SOURCE = `${CUSTOMER_VOICE_SOURCE_PREFIX}email`;

async function requestForget(ids: readonly string[]): Promise<void> {
  const body = JSON.stringify({ schema: FORGET_SCHEMA, ids });
  const response = await postCustomerEventToSummer(
    '/ovie/v1/customer-voice/forget',
    body,
    customerVoiceSignatureHeaders(body, undefined, FORGET_SCHEMA),
    AbortSignal.timeout(10_000)
  );
  if (response.status !== 202) {
    throw new Error(`support-record-forget-${response.status}`);
  }
}

/**
 * Support mail is also searchable in the company brain. When its row here is
 * deleted, ask Summer to delete that copy; she keeps the request until GBrain
 * confirms it. Never throws: an account deletion must finish even when Summer
 * is down, so a failure alerts with the ids to send again.
 */
export async function forgetSupportRecords(
  deleted: ReadonlyArray<{ readonly id: string; readonly source: string }>
): Promise<void> {
  const ids = deleted
    .filter(row => row.source === EMAIL_SOURCE)
    .map(row => row.id);
  for (let start = 0; start < ids.length; start += MAX_IDS) {
    const batch = ids.slice(start, start + MAX_IDS);
    try {
      await requestForget(batch).catch(() => requestForget(batch));
    } catch (error) {
      await captureCriticalError(
        'Deleted support mail is still in the company brain',
        error,
        { feedbackItemIds: batch }
      );
    }
  }
}
