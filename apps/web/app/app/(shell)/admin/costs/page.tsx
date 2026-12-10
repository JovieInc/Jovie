import { Button } from '@jovie/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminReadUnavailable } from '@/components/features/admin/AdminReadUnavailable';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { APP_ROUTES } from '@/constants/routes';
import { getAdminCosts, getCostsLastRefreshedAt } from '@/lib/admin/costs';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { captureError } from '@/lib/error-tracking';
import { readCompanyCosts } from '@/lib/ovie/cost-ledger/company-burn.server';
import { CompanyBurnLedger } from './CompanyBurnLedger';
import { CostsTable } from './CostsTable';
import { CostToDeliver } from './CostToDeliver';

export const metadata: Metadata = {
  title: 'Costs | Admin',
};

export const runtime = 'nodejs';

export default async function AdminCostsPage() {
  await requireCurrentAdminPageAccess();

  const [costsResult, refreshedResult, burnResult] = await Promise.allSettled([
    getAdminCosts(),
    getCostsLastRefreshedAt(),
    readCompanyCosts(),
  ]);
  if (costsResult.status === 'rejected') {
    await captureError(
      'Admin costs page failed to load cost items',
      costsResult.reason,
      {
        route: 'admin/costs',
      }
    );
  }
  if (refreshedResult.status === 'rejected') {
    await captureError(
      'Admin costs page failed to load refresh time',
      refreshedResult.reason,
      {
        route: 'admin/costs',
      }
    );
  }
  if (burnResult.status === 'rejected') {
    await captureError(
      'Company burn ledger read failed',
      new Error('Ledger unavailable'),
      {
        route: 'admin/costs',
      }
    );
  }
  const lastRefreshed =
    refreshedResult.status === 'fulfilled' ? refreshedResult.value : null;

  const refreshedLabel = lastRefreshed
    ? lastRefreshed.toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'UTC',
        timeZoneName: 'short',
      })
    : refreshedResult.status === 'rejected'
      ? 'Unavailable'
      : 'Not recorded';

  return (
    <AdminPage
      title='Costs'
      description='Company burn and manually tracked operating costs.'
      testId='admin-costs-page'
      actions={
        <Button variant='secondary' size='sm' asChild>
          <Link href={APP_ROUTES.ADMIN_CAPACITY}>View capacity</Link>
        </Button>
      }
    >
      <CompanyBurnLedger
        ledger={
          burnResult.status === 'fulfilled' ? burnResult.value.ledger : null
        }
      />
      <CostToDeliver
        delivery={
          burnResult.status === 'fulfilled' ? burnResult.value.delivery : null
        }
      />
      <h2 className='line-clamp-2 text-base font-semibold text-primary-token'>
        Manual Cost Records
      </h2>
      {costsResult.status === 'rejected' ? (
        <AdminReadUnavailable message='Manual cost records could not be read. Spend is unknown, not zero.' />
      ) : (
        <CostsTable
          items={costsResult.value}
          lastRefreshedLabel={refreshedLabel}
        />
      )}
      {refreshedResult.status === 'rejected' ? (
        <AdminReadUnavailable message='The source refresh time could not be read. Freshness cannot be verified.' />
      ) : null}
    </AdminPage>
  );
}
