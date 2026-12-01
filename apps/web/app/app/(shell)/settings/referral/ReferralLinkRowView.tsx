import type { ReactNode } from 'react';
import { SettingsGroup } from '@/components/molecules/settings/SettingsPanel';
import { SettingsRow } from '@/components/molecules/settings/SettingsRow';
import { SettingsSection } from '@/features/dashboard/organisms/SettingsSection';
import { ReferralCodeCopyClient } from './ReferralCodeCopyClient';

const LINK_TITLE = 'Referral link';
// Sign-up does not read ?ref= and nothing records or pays a referral yet, so
// the row promises only what the link does (signed-in audit TRU-02).
const LINK_DESCRIPTION =
  'Share Jovie with artists you know. The link opens Jovie sign-up.';

/** The section and group render at once; only the link row waits. */
export function ReferralSettingsSection({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <SettingsSection id='referral' title='Referral'>
      <SettingsGroup title='Your link'>{children}</SettingsGroup>
    </SettingsSection>
  );
}

export function ReferralLinkRowView({
  shareUrl,
}: Readonly<{ shareUrl: string | null }>) {
  if (!shareUrl) {
    return (
      <SettingsRow
        title={LINK_TITLE}
        description="Couldn't load your link. Refresh the page to try again."
      />
    );
  }

  return (
    <SettingsRow title={LINK_TITLE} description={LINK_DESCRIPTION}>
      <ReferralCodeCopyClient shareUrl={shareUrl} />
    </SettingsRow>
  );
}

/**
 * Same geometry as the loaded row: title, description and a 36px link
 * field, so the code arriving does not move the page (VS-01).
 */
export function ReferralLinkRowSkeleton() {
  return (
    <SettingsRow title={LINK_TITLE} description={LINK_DESCRIPTION}>
      <div aria-hidden='true' className='skeleton h-9 w-full rounded' />
    </SettingsRow>
  );
}
