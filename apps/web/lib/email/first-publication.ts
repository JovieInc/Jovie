import { scheduleAfter } from '@/lib/next/schedule-after';
import { onNotice } from './notice-events';
import { noticeEnabled } from './notice-policy';

/** Re-read after the publishing transaction. A rollback or a private page cannot produce mail. */
export function firstPublication(profileId: string, userId?: string) {
  const at = new Date();
  if (!noticeEnabled('public-unchecked', at)) return;
  scheduleAfter(() =>
    onNotice('public-unchecked', at, mail =>
      mail.claimPageNotice(profileId, userId, at, {
        purpose: 'public-unchecked',
      })
    )
  );
}
