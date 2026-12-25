'use client';

import { Button } from '@jovie/ui';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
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
    <>
      <div className='px-3 pt-3 lg:hidden'>
        <Link
          className='-ms-3 grid size-11 place-items-center'
          href={APP_ROUTES.PRESENCE}
          aria-label='Back To Profile'
        >
          <ArrowLeft size={21} aria-hidden />
        </Link>
        <h1 className={`truncate ${styles.heading}`}>Settings</h1>
      </div>
      <SettingsSection id='account' title='Account'>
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
    </>
  );
}
