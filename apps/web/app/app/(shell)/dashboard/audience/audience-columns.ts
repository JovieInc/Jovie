import { doesColumnExist } from '@/lib/db';
import { readWithOptionalColumns } from '@/lib/db/optional-column-read';
import { audienceMembers } from '@/lib/db/schema/analytics';
import type { AudienceMemberColumnAvailability } from './audience-data';

const columns = [
  audienceMembers.hasActiveAlerts.name,
  audienceMembers.activeAlertChannels.name,
  audienceMembers.lastAlertConfirmedAt.name,
] as const;

export function readWithAudienceColumns<T>(
  read: (available: AudienceMemberColumnAvailability) => Promise<T>
) {
  // A failed statement aborts the transaction. Probe after rollback and
  // re-establish the session and ownership checks in a new transaction.
  return readWithOptionalColumns(
    'audience_members',
    columns,
    () =>
      read({
        hasActiveAlerts: true,
        activeAlertChannels: true,
        lastAlertConfirmedAt: true,
      }),
    async () => {
      const [hasActiveAlerts, activeAlertChannels, lastAlertConfirmedAt] =
        await Promise.all(
          columns.map(name => doesColumnExist('audience_members', name))
        );
      return read({
        hasActiveAlerts,
        activeAlertChannels,
        lastAlertConfirmedAt,
      });
    }
  );
}
