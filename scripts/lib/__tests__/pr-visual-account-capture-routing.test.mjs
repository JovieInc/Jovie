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

it('captures the large phone title where it renders and keeps Usage edits covered', () => {
  const heading =
    'apps/web/components/features/dashboard/organisms/SettingsSection.module.css';
  const usage = 'apps/web/app/app/(shell)/settings/usage/page.tsx';
  expect(routeChangedFiles([heading]).routes).toEqual([
    '/app/settings/account',
  ]);
  expect(routeChangedFiles([usage]).routes).toEqual(['/app/settings/usage']);
  expect(routeChangedFiles([heading, usage]).routes.sort()).toEqual([
    '/app/settings/account',
    '/app/settings/usage',
  ]);
});
