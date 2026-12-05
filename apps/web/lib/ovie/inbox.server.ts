import 'server-only';

import { projectSummerInbox } from './inbox';
import { listSummerCards } from './summer-cards.server';

/**
 * The Inbox is Summer's asks of the founder only. Design, certification,
 * screenshot and Linear work keep their own pages.
 */
export async function readOvieInbox() {
  const [cards] = await Promise.allSettled([
    listSummerCards({ status: 'pending' }),
  ]);
  const result = projectSummerInbox(
    cards.status === 'fulfilled' ? cards.value : []
  );
  return {
    ...result,
    issues: [
      ...result.issues,
      ...(cards.status === 'rejected'
        ? ['Company decisions could not be loaded. Retry to check this source.']
        : []),
    ],
  };
}
