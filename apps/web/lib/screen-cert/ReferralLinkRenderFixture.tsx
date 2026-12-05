'use client';

import '@/styles/system-b-app.css';
import {
  ReferralLinkRowSkeleton,
  ReferralLinkRowView,
  ReferralSettingsSection,
} from '@/app/app/(shell)/settings/referral/ReferralLinkRowView';

/**
 * The referral settings section as the route composes it: loaded with a
 * link, and while the code streams in (the reserved row, VS-01).
 * Presentation only: no code is created or read.
 */
export function ReferralLinkRenderFixture() {
  return (
    <div
      data-testid='referral-link-render-fixture'
      className='min-h-screen space-y-6 bg-base p-4 text-primary-token'
    >
      <div data-testid='referral-link-loaded'>
        <ReferralSettingsSection>
          <ReferralLinkRowView shareUrl='https://jov.ie/signup?ref=fixture-code' />
        </ReferralSettingsSection>
      </div>
      <div data-testid='referral-link-loading'>
        <ReferralSettingsSection>
          <ReferralLinkRowSkeleton />
        </ReferralSettingsSection>
      </div>
    </div>
  );
}
