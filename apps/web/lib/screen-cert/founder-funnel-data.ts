import { APP_ROUTES } from '@/constants/routes';
import type { FounderFunnelData } from '@/lib/admin/types';

export const founderFunnelFixture: FounderFunnelData = {
  timeRange: '30d',
  biggestDropOffKey: null,
  errors: [],
  definitionVersion: 'founder-funnel.v2',
  stages: [
    {
      key: 'onboarding_chats',
      label: 'Onboarding chats',
      description: 'An anonymous onboarding observation',
      count: 120,
      conversionRate: null,
      dropOff: null,
      identifiable: false,
      drillDownHref: null,
    },
    {
      key: 'accounts_created',
      label: 'Accounts created',
      description: 'Accounts created during the fixture window',
      count: 42,
      conversionRate: 0.35,
      dropOff: 78,
      identifiable: true,
      drillDownHref: APP_ROUTES.ADMIN_GROWTH,
    },
    {
      key: 'onboarding_complete',
      label: 'Onboarding complete',
      description: 'Users who completed onboarding',
      count: 17,
      conversionRate: 0.40476190476190477,
      dropOff: 25,
      identifiable: true,
      drillDownHref: APP_ROUTES.ADMIN_GROWTH,
    },
  ],
};
