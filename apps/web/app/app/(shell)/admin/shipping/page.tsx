import type { Metadata } from 'next';
import { OvieShippingStateCard } from '@/components/features/admin/hud/OvieShippingStateCard';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { ShippingVelocityChart } from '@/components/features/admin/ShippingVelocityChart';
import { APP_ROUTES, OVIE_METRIC_ANCHORS } from '@/constants/routes';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';
import { ShippingLinearIssues } from './ShippingLinearIssues';
import { ShippingMatrix } from './ShippingMatrix';
import { ShippingStatistics } from './ShippingStatistics';

export const metadata: Metadata = {
  title: 'Shipping | Ovie',
  robots: NOINDEX_ROBOTS,
};
export const dynamic = 'force-dynamic';

export default async function ShippingPage() {
  await requireCurrentAdminPageAccess();
  return (
    <AdminPage
      views='shipping'
      title='Shipping'
      description='Live PR and merge-queue status matrix.'
      testId='ovie-shipping-page'
    >
      <OvieShippingStateCard />
      <section
        id={OVIE_METRIC_ANCHORS.shippingVelocity}
        className='scroll-mt-4 border-y border-subtle'
        aria-label='Source Merge History'
      >
        <ShippingVelocityChart />
      </section>
      <ShippingMatrix />
      <ShippingLinearIssues />
      <ShippingStatistics />
      <nav aria-label='Related Operations' className='text-2xs font-medium'>
        <a
          className='text-secondary-token hover:text-primary-token'
          href={APP_ROUTES.ADMIN_NOW}
        >
          Stuck work on Home →
        </a>
      </nav>
    </AdminPage>
  );
}
