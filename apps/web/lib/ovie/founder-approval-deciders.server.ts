import 'server-only';

import type { DecideApprovalSources } from '@/lib/approvals/decide.server';
import { decideLinearNeedsTim } from './linear-needs-tim-decision.server';
import { decideNativeSummerCard } from './summer-cards.server';

/**
 * Each founder source's own decision authority, kept in the operator tree so
 * the decide route imports one operator module. A new founder source that
 * can take an Inbox answer is a row here.
 */
export const FOUNDER_APPROVAL_DECIDERS: DecideApprovalSources['deciders'] = {
  summer: decideNativeSummerCard,
  linear: decideLinearNeedsTim,
};
