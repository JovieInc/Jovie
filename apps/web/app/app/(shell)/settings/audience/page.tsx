import { SettingsAdPixelsSection } from '@/features/dashboard/organisms/SettingsAdPixelsSection';
import { SettingsAudienceSection } from '@/features/dashboard/organisms/SettingsAudienceSection';
import { SettingsSection } from '@/features/dashboard/organisms/SettingsSection';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';
import { decideEntitlement } from '@/lib/entitlements/verdict';

export default async function SettingsAudiencePage() {
  const entitlements = await getCurrentUserEntitlements();
  const pixels = decideEntitlement(entitlements, 'canAccessAdPixels');

  return (
    <SettingsSection id='audience-tracking' title='Audience & tracking'>
      <div className='space-y-4'>
        {entitlements.billingVerification === 'verified' ? (
          <>
            <SettingsAudienceSection
              isGrowth={entitlements.hasAdvancedFeatures}
            />
            <SettingsAdPixelsSection canAccessAdPixels={pixels.allowed} />
          </>
        ) : (
          <p role='status' className='text-pretty'>
            Refresh the page to verify your plan and load tracking settings.
          </p>
        )}
      </div>
    </SettingsSection>
  );
}
