import type { Metadata } from 'next';
import { DashboardsTable } from '@/components/features/views/DashboardsTable';
import {
  PAGE_TOOLBAR_META_TEXT_CLASS,
  PageToolbar,
} from '@/components/organisms/table';
import { WorkspacePage } from '@/components/organisms/WorkspacePage';
import { APP_ROUTES } from '@/constants/routes';
import { captureError } from '@/lib/error-tracking';
import { listDashboardsForOwner } from '@/lib/views/service.server';
import { loadAppShellRouteContext } from '../app-shell-route-context';

export const runtime = 'nodejs';

export const metadata: Metadata = {
  title: 'Dashboards',
};

export default async function DashboardsPage() {
  const routeContext = await loadAppShellRouteContext({
    route: APP_ROUTES.DASHBOARDS,
    dashboardErrorLogMessage: 'Dashboard data load failed on dashboards page',
    dashboardErrorMessage:
      'Failed to load dashboards. Please refresh the page.',
  });
  if (!routeContext.ok) {
    return routeContext.error;
  }

  let dashboards: Awaited<ReturnType<typeof listDashboardsForOwner>> = [];
  let loadFailed = false;
  try {
    dashboards = await listDashboardsForOwner(routeContext.userId);
  } catch (error) {
    loadFailed = true;
    void captureError('Dashboards list load failed', error, {
      route: APP_ROUTES.DASHBOARDS,
    });
  }
  const rows = dashboards.map(view => ({
    id: view.id,
    title: view.title,
    token: view.token,
    source: view.source,
    updatedAt: view.updatedAt.toISOString(),
  }));

  return (
    <WorkspacePage
      frame='none'
      contentPadding='none'
      surfaceMode='table'
      data-testid='dashboards-page'
      toolbar={
        <PageToolbar
          className='border-b border-subtle'
          start={
            <span className={PAGE_TOOLBAR_META_TEXT_CLASS}>
              {rows.length} {rows.length === 1 ? 'dashboard' : 'dashboards'}
              {loadFailed ? ' · could not load your dashboards' : ''}
            </span>
          }
        />
      }
    >
      <DashboardsTable rows={rows} />
    </WorkspacePage>
  );
}
