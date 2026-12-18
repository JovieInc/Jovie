'use client';

import { SettingsAnalyticsSection } from '@/features/dashboard/organisms/SettingsAnalyticsSection';
import { SettingsSection } from '@/features/dashboard/organisms/SettingsSection';
import { useSettingsContext } from '@/features/dashboard/organisms/useSettingsContext';
import { PageErrorState } from '@/features/feedback/PageErrorState';
import { usePlanGate } from '@/lib/queries';

export default function SettingsAnalyticsPage() {
  const { artist, setArtist } = useSettingsContext();
  const { canFilterSelfFromAnalytics } = usePlanGate();

  if (!artist) {
    return (
      <PageErrorState message='Unable to load your profile settings. Please refresh the page.' />
    );
  }

  return (
    <SettingsSection id='analytics' title='Analytics'>
      <SettingsAnalyticsSection
        artist={artist}
        onArtistUpdate={setArtist}
        canFilterSelf={canFilterSelfFromAnalytics}
      />
    </SettingsSection>
  );
}
