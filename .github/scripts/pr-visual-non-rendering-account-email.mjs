// Account-email sync paths that emit no markup: the route returns JSON for
// the settings card, and the hook/util hand it the session address and the
// request state. The EmailManagementCard story and its unit test own pixels.
export const ACCOUNT_EMAIL_DATA_FILES = [
  'apps/web/app/api/account/email/route.ts',
  'apps/web/components/features/dashboard/organisms/account-settings/useEmailManagement.ts',
  'apps/web/components/features/dashboard/organisms/account-settings/utils.ts',
];
