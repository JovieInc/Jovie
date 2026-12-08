import type { Metadata } from 'next';
import { AppShellContentPanel } from '@/components/organisms/AppShellContentPanel';
import { getDashboardDataEssential } from '../actions/dashboard-data';
import { scanCatalog } from './actions';
import { CatalogScanForm } from './CatalogScanForm';

export const metadata: Metadata = { title: 'Catalog Scan' };

export default async function CatalogScanPage() {
  const { selectedProfile } = await getDashboardDataEssential();
  const scan = scanCatalog.bind(null, selectedProfile?.id ?? '');

  return (
    <AppShellContentPanel
      aria-label='Catalog Scan'
      frame='content-container'
      contentPadding='default'
      className='h-full'
    >
      <CatalogScanForm
        key={selectedProfile?.id}
        canScan={Boolean(selectedProfile)}
        scan={scan}
      />
    </AppShellContentPanel>
  );
}
