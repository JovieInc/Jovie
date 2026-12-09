import type { Metadata } from 'next';
import { AppShellContentPanel } from '@/components/organisms/AppShellContentPanel';
import { APP_ROUTES } from '@/constants/routes';
import { loadAppShellRouteContext } from '../../app-shell-route-context';
import { scanCatalog } from './actions';
import { CatalogScanForm } from './CatalogScanForm';

export const metadata: Metadata = { title: 'Catalog Scan' };

export default async function CatalogScanPage() {
  const context = await loadAppShellRouteContext({
    route: APP_ROUTES.CATALOG_SCAN,
    dashboardErrorMessage:
      'Failed to load Catalog Scan. Please refresh the page.',
  });
  if (!context.ok) return context.error;

  const profileId = context.activeIdentityId;
  const scan = scanCatalog.bind(null, profileId ?? '');

  return (
    <AppShellContentPanel
      aria-label='Catalog Scan'
      frame='none'
      contentPadding='default'
      scroll='page'
      className='h-full'
    >
      <CatalogScanForm
        key={profileId}
        canScan={Boolean(profileId)}
        scan={scan}
      />
    </AppShellContentPanel>
  );
}
