import { Suspense } from 'react';
import { ReferralLinkRow } from './ReferralLinkRow';
import {
  ReferralLinkRowSkeleton,
  ReferralSettingsSection,
} from './ReferralLinkRowView';

export const runtime = 'nodejs';

export default function SettingsReferralPage() {
  return (
    <ReferralSettingsSection>
      <Suspense fallback={<ReferralLinkRowSkeleton />}>
        <ReferralLinkRow />
      </Suspense>
    </ReferralSettingsSection>
  );
}
