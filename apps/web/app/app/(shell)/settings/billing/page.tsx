'use client';

import { UsageMenuItem } from '@/components/organisms/user-button/UsageMenuItem';
import { APP_ROUTES } from '@/constants/routes';
import { SettingsBillingSection } from '@/features/dashboard/organisms/SettingsBillingSection';
import { SettingsSection } from '@/features/dashboard/organisms/SettingsSection';

export default function SettingsBillingPage() {
  return (
    <SettingsSection id='billing' title='Billing'>
      <SettingsBillingSection />
      <UsageMenuItem usageStatsUrl={APP_ROUTES.SETTINGS_USAGE} />
    </SettingsSection>
  );
}
