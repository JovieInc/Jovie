'use client';

import { useContext } from 'react';
import { DashboardDataContext } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { OviePrivacyLockControl } from '@/components/organisms/user-button/OviePrivacyLockControl';
import { ensurePrivacyLockCanBeEnabled } from '@/components/organisms/user-button/privacy-lock-readiness.lazy';
import { DataPrivacySection } from '@/features/dashboard/organisms/DataPrivacySection';
import { SettingsSection } from '@/features/dashboard/organisms/SettingsSection';
import { useSettingsContext } from '@/features/dashboard/organisms/useSettingsContext';
import { getPermittedAppShellWorkspaces } from '@/lib/app-shell/workspaces';

export default function SettingsDataPrivacyPage() {
  const dashboard = useContext(DashboardDataContext);
  const hasOvie = getPermittedAppShellWorkspaces({
    isAdmin: Boolean(dashboard?.isAdmin),
  }).some(workspace => workspace.id === 'ov');
  const { artist, setArtist } = useSettingsContext();
  return (
    <SettingsSection id='data-privacy' title='Data & privacy'>
      {hasOvie && (
        <OviePrivacyLockControl
          ensurePrivacyLockCanBeEnabled={ensurePrivacyLockCanBeEnabled}
        />
      )}
      <DataPrivacySection artist={artist} onArtistUpdate={setArtist} />
    </SettingsSection>
  );
}
