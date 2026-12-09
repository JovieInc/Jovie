'use client';

// @coverage-via apps/web/components/features/admin/contacts-table/admin-contact-table-shared.test.tsx

import { Badge } from '@jovie/ui';
import {
  type ContactLifecycleStage,
  getContactLifecycleStageLabel,
} from '@/lib/contacts/lifecycle';

const STAGE_BADGE_VARIANT: Record<
  ContactLifecycleStage,
  'secondary' | 'primary' | 'success' | 'warning' | 'error'
> = {
  suggested: 'secondary',
  approved: 'secondary',
  outreach: 'secondary',
  profile_created: 'secondary',
  certified: 'primary',
  signed_up: 'secondary',
  claimed: 'secondary',
  activated: 'success',
  paying: 'success',
  churned: 'warning',
};

export function AdminContactStageMark({
  stage,
}: {
  readonly stage: ContactLifecycleStage;
}) {
  return (
    <Badge size='sm' variant={STAGE_BADGE_VARIANT[stage]}>
      {getContactLifecycleStageLabel(stage)}
    </Badge>
  );
}
