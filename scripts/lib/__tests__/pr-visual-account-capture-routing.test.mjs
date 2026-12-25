import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('settings account visual capture routing', () => {
  it('routes settings account producers to the account capture fixture', () => {
    expect(
      routeChangedFiles([
        'apps/web/app/app/(shell)/settings/notifications/page.tsx',
        'apps/web/components/features/dashboard/organisms/SettingsBillingSection.tsx',
        'apps/web/components/features/dashboard/organisms/account-settings/SessionManagementCard.tsx',
        'apps/web/components/features/dashboard/organisms/useSettingsContext.tsx',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/app/settings/account'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('routes the shared settings layout to the account capture fixture', () => {
    expect(
      routeChangedFiles(['apps/web/app/app/(shell)/settings/layout.tsx'])
    ).toEqual({
      shouldReview: true,
      routes: ['/app/settings/account'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });
});
