/** Settings account visual capture: exact file owners for /app/settings/account. */
export const ACCOUNT_CAPTURE_ROUTE = '/app/settings/account';

export const ACCOUNT_CAPTURE_FILES = new Set([
  'apps/web/app/api/auth/[...all]/route.ts',
  'apps/web/app/app/(shell)/settings/account/page.tsx',
  'apps/web/app/app/(shell)/settings/layout.tsx',
  'apps/web/app/app/(shell)/settings/notifications/page.tsx',
  'apps/web/components/features/dashboard/organisms/SettingsBillingSection.tsx',
  'apps/web/components/features/dashboard/organisms/SettingsNotificationsSection.tsx',
  // Only Account renders the large phone title styled by this module.
  'apps/web/components/features/dashboard/organisms/SettingsSection.module.css',
  'apps/web/components/features/dashboard/organisms/SettingsSection.tsx',
  'apps/web/components/features/dashboard/organisms/account-settings/AccountSettingsSection.tsx',
  'apps/web/components/features/dashboard/organisms/account-settings/ApiKeysCard.stories.tsx',
  'apps/web/components/features/dashboard/organisms/account-settings/ApiKeysCard.tsx',
  'apps/web/components/features/dashboard/organisms/account-settings/SessionManagementCard.states.stories.tsx',
  'apps/web/components/features/dashboard/organisms/account-settings/SessionManagementCard.tsx',
  'apps/web/components/features/dashboard/organisms/useSettingsContext.tsx',
  'apps/web/lib/auth/api-key-policy.ts',
  'apps/web/lib/auth/client.ts',
  'apps/web/lib/screen-cert/account-read-fixture.server.ts',
]);
