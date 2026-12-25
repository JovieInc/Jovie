import { sql as drizzleSql, eq, inArray, ne } from 'drizzle-orm';
import { audienceMembers } from '@/lib/db/schema/analytics';
import type { AudienceView } from '@/lib/nuqs/search-params';

// A contact is an email or SMS record. Visibility still requires the share gate.
export function buildViewCondition(view: AudienceView) {
  switch (view) {
    case 'identified':
      return ne(audienceMembers.type, 'anonymous');
    case 'anonymous':
      return eq(audienceMembers.type, 'anonymous');
    case 'contacts':
      return inArray(audienceMembers.type, ['email', 'sms']);
    case 'all':
      return drizzleSql<boolean>`true`;
  }
}
