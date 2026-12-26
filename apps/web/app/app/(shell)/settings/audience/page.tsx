import { SettingsAdPixelsSection } from '@/features/dashboard/organisms/SettingsAdPixelsSection';
import { SettingsAudienceSection } from '@/features/dashboard/organisms/SettingsAudienceSection';
import { SettingsSection } from '@/features/dashboard/organisms/SettingsSection';
import { hasAdvancedFeatures } from '@/lib/entitlements/registry';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';

export default async function SettingsAudiencePage() {
  const entitlements = await getCurrentUserEntitlements();
  const isGrowth = hasAdvancedFeatures(entitlements.plan);

  return (
    <SettingsSection id='audience-tracking' title='Audience & tracking'>
      <div className='space-y-4'>
        <SettingsAudienceSection isGrowth={isGrowth} />
        {entitlements.billingVerification === 'verified' ? (
          <SettingsAdPixelsSection isPro={entitlements.canAccessAdPixels} />
        ) : (
          <p role='status'>Pixel settings are temporarily unavailable.</p>
        )}
      </div>
    </SettingsSection>
  );
}
