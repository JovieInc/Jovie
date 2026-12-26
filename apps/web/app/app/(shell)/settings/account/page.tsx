'use client';

import { Button } from '@jovie/ui';
import { APP_ROUTES } from '@/constants/routes';
import { AccountSettingsSection } from '@/features/dashboard/organisms/account-settings';
import { SettingsSection } from '@/features/dashboard/organisms/SettingsSection';
import { useSettingsContext } from '@/features/dashboard/organisms/useSettingsContext';
import { useAuthSafe } from '@/hooks/useJovieAuth';
import styles from './account.module.css';

export default function SettingsAccountPage() {
  const { signOut } = useAuthSafe();
  const { isGrowth } = useSettingsContext();

  return (
    <SettingsSection
      id='account'
      title='Account'
      mobilePage={{
        title: 'Settings',
        backHref: APP_ROUTES.PRESENCE,
        backLabel: 'Back To Profile',
      }}
    >
      <AccountSettingsSection isGrowth={isGrowth} />
      <div className='grid min-h-12 lg:hidden'>
        <Button
          variant='link'
          className='w-full'
          onClick={() => signOut({ redirectUrl: '/' })}
        >
          <span className={styles.label}>Sign Out</span>
        </Button>
      </div>
    </SettingsSection>
  );
}
