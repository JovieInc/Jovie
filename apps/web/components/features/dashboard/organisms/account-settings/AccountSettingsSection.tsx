'use client';

/**
 * AccountSettingsSection
 *
 * Better Auth–backed account summary for Settings → Account.
 * Shows the authenticated identity from the live session, active-session
 * management (JOV-6592), plus supported appearance/notification
 * preferences. Full email/provider mutation parity is deferred (legacy
 * Clerk resource controls intentionally removed).
 */
import { LoadingSkeleton } from '@/components/molecules/LoadingSkeleton';
import { SettingsPanel } from '@/components/molecules/settings/SettingsPanel';
import { DesktopReleaseIdentity } from '@/components/organisms/user-button/desktop-release-identity.lazy';
import { SettingsAppearanceSection } from '@/features/dashboard/organisms/SettingsAppearanceSection';
import { SettingsNotificationsSection } from '@/features/dashboard/organisms/SettingsNotificationsSection';
import { useSessionSafe, useUserSafe } from '@/hooks/useJovieAuth';
import { useIsElectronRuntime } from '@/lib/desktop/electron-runtime';

import {
  SessionManagementCard,
  SessionManagementSkeleton,
} from './SessionManagementCard';

const IDENTITY_ROW_CLASS =
  'flex min-h-10 items-center justify-between gap-4 py-2';

function AccountIdentitySummary() {
  const { user, isLoaded, isSignedIn } = useUserSafe();

  if (!isLoaded) {
    return (
      <div
        className='min-h-32 space-y-3'
        data-testid='account-identity-loading'
      >
        {[0, 1, 2].map(index => (
          // Each line box is one inherited line (1lh) of text-app, the same
          // line the loaded dt/dd take, so the summary keeps its height.
          <div key={index} className='space-y-1 text-app'>
            <div className='flex h-lh items-center'>
              <LoadingSkeleton height='h-3' width='w-16' />
            </div>
            <div className='flex h-lh items-center'>
              <LoadingSkeleton height='h-4' width='w-44' />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!isSignedIn || !user) {
    return (
      <p
        className='flex min-h-32 items-center text-app text-secondary-token'
        data-testid='account-identity-unsigned'
      >
        Sign in to view your account details.
      </p>
    );
  }

  const email = user.primaryEmailAddress?.emailAddress ?? null;
  const displayName = user.fullName?.trim() || null;

  return (
    <dl className='min-h-32 text-app' data-testid='account-identity-summary'>
      <div className={IDENTITY_ROW_CLASS}>
        <dt className='shrink-0 font-medium text-primary-token'>Email</dt>
        <dd
          className='min-w-0 break-all text-end text-secondary-token'
          data-testid='account-identity-email'
        >
          {email ?? 'No email on this account'}
        </dd>
      </div>
      {displayName ? (
        <div className={IDENTITY_ROW_CLASS}>
          <dt className='shrink-0 font-medium text-primary-token'>Name</dt>
          <dd
            className='min-w-0 text-end text-secondary-token'
            data-testid='account-identity-name'
          >
            {displayName}
          </dd>
        </div>
      ) : null}
      {user.username ? (
        <div className={IDENTITY_ROW_CLASS}>
          <dt className='shrink-0 font-medium text-primary-token'>Handle</dt>
          <dd
            className='min-w-0 break-all text-end text-secondary-token'
            data-testid='account-identity-username'
          >
            @{user.username}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

interface AccountSettingsSectionProps {
  readonly isGrowth?: boolean;
}

export function AccountSettingsSection({
  isGrowth = false,
}: AccountSettingsSectionProps) {
  const desktop = useIsElectronRuntime();
  const { isLoaded, isSignedIn, session } = useSessionSafe();

  return (
    <div className='space-y-4' data-testid='account-settings-section'>
      <SettingsPanel title='Signed In As'>
        <AccountIdentitySummary />
      </SettingsPanel>
      {/* Production renders before the client session loads. Holding the
          panel's place until then keeps the panels below from dropping by
          its height (phone CLS 0.175 on Nov 8). */}
      {isSignedIn ? (
        <SettingsPanel title='Active Sessions'>
          <SessionManagementCard
            activeSessionId={session?.id}
            sessionsEnabled={isLoaded}
          />
        </SettingsPanel>
      ) : isLoaded ? null : (
        <SettingsPanel title='Active Sessions'>
          <SessionManagementSkeleton />
        </SettingsPanel>
      )}
      <SettingsAppearanceSection />
      <SettingsNotificationsSection isGrowth={isGrowth} />
      <SettingsPanel title='About'>
        <div
          className='px-3 py-2 text-sm text-secondary-token'
          data-testid='app-build-diagnostics'
        >
          {desktop ? (
            <DesktopReleaseIdentity />
          ) : (
            <>
              Version {process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0'}
              {process.env.NEXT_PUBLIC_BUILD_SHA
                ? ` (${process.env.NEXT_PUBLIC_BUILD_SHA})`
                : ''}
            </>
          )}
        </div>
      </SettingsPanel>
    </div>
  );
}
