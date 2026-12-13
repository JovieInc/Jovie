'use client';

import { DashboardAnalytics } from '@/components/features/dashboard/dashboard-analytics/DashboardAnalytics';
import { PageToolbar } from '@/components/organisms/table';
import { AudienceWorkspaceSwitch } from '@/features/dashboard/molecules/AudienceWorkspaceSwitch';

/**
 * Audience · Insights tab inside the Contacts workspace. Reuses the unified
 * analytics read model (stats plus ranked city and activity lists) under the
 * shared contacts toolbar shell — no standalone `/app/insights` body.
 */
export function AudienceInsightsView() {
  return (
    <div
      className='flex h-full min-h-0 flex-col'
      data-testid='audience-insights-workspace'
    >
      <PageToolbar start={<AudienceWorkspaceSwitch value='insights' />} />
      <div className='min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-6'>
        <DashboardAnalytics />
      </div>
    </div>
  );
}
