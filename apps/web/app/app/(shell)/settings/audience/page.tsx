'use client';

import { SettingsAdPixelsSection } from '@/features/dashboard/organisms/SettingsAdPixelsSection';
import { SettingsAudienceSection } from '@/features/dashboard/organisms/SettingsAudienceSection';
import { SettingsSection } from '@/features/dashboard/organisms/SettingsSection';
import { useSettingsContext } from '@/features/dashboard/organisms/useSettingsContext';

export default function SettingsAudiencePage() {
  const { isGrowth, canAccessAdPixels } = useSettingsContext();

  return (
    <SettingsSection id='audience-tracking' title='Audience & tracking'>
      <div className='space-y-4'>
        <SettingsAudienceSection isGrowth={isGrowth} />
        <SettingsAdPixelsSection canAccessAdPixels={canAccessAdPixels} />
      </div>
    </SettingsSection>
  );
}
