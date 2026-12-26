'use client';

import { ShieldCheck } from 'lucide-react';
import { useEffect } from 'react';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { SettingsActionRow } from '@/components/molecules/settings/SettingsActionRow';
import { SettingsPanel } from '@/components/molecules/settings/SettingsPanel';
import { SettingsToggleRow } from '@/components/molecules/settings/SettingsToggleRow';
import { useOptimisticToggle } from '@/features/dashboard/hooks/useOptimisticToggle';
import { useNotificationSettingsMutation } from '@/lib/queries';

interface SettingsNotificationsSectionProps {
  readonly isGrowth?: boolean;
}

const DOUBLE_OPT_IN_DESCRIPTION =
  'New fans confirm their email before they receive notifications.';

export function SettingsNotificationsSection({
  isGrowth = false,
}: SettingsNotificationsSectionProps) {
  const { selectedProfile, updateSelectedProfileSettings } = useDashboardData();
  const selectedProfileId = selectedProfile?.id;
  const storedDoubleOptIn = selectedProfile?.settings?.require_double_opt_in;
  const initialDoubleOptIn =
    typeof storedDoubleOptIn === 'boolean' ? storedDoubleOptIn : true;
  const { updateNotificationsAsync, isPending } =
    useNotificationSettingsMutation(selectedProfileId);

  const { checked, handleToggle } = useOptimisticToggle({
    initialValue: initialDoubleOptIn,
    syncKey: selectedProfileId,
    mutateAsync: async enabled => {
      if (!selectedProfileId) {
        throw new Error('Cannot update settings without a selected profile');
      }
      await updateNotificationsAsync({ require_double_opt_in: enabled });
      updateSelectedProfileSettings?.(selectedProfileId, {
        require_double_opt_in: enabled,
      });
    },
    errorMessage: 'Failed to update notification settings. Please try again.',
    showErrorToast: false,
  });

  useEffect(() => {
    if (globalThis.window?.location.hash !== '#notifications') return;
    const panel = document.getElementById('settings-notifications');
    panel?.scrollIntoView({ block: 'start' });
  }, []);

  return (
    <SettingsPanel
      id='settings-notifications'
      title='Verification'
      description={
        isGrowth
          ? 'Choose whether new fans need to confirm their email.'
          : undefined
      }
    >
      {isGrowth ? (
        <SettingsToggleRow
          icon={<ShieldCheck className='h-4 w-4' aria-hidden />}
          title='Double Opt-in Verification'
          description={DOUBLE_OPT_IN_DESCRIPTION}
          checked={checked}
          onCheckedChange={handleToggle}
          disabled={isPending || !selectedProfileId}
          ariaLabel='Toggle double opt-in email confirmation'
        />
      ) : (
        <SettingsActionRow
          icon={<ShieldCheck className='h-4 w-4' aria-hidden />}
          title='Double Opt-in Verification'
          description={DOUBLE_OPT_IN_DESCRIPTION}
        />
      )}
    </SettingsPanel>
  );
}
