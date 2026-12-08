import type { Metadata } from 'next';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';

export const metadata: Metadata = {
  title: 'Features | Admin',
};

export const runtime = 'nodejs';

export default async function AdminFeaturesPage() {
  await requireCurrentAdminPageAccess();

  return (
    <AdminPage title='Feature Flags Retired' testId='admin-features-page'>
      <p className='text-pretty text-sm text-secondary-token'>
        Feature flags are retired. Launch and core changes ship live or stay in
        draft until an external user completes a golden task.
      </p>
    </AdminPage>
  );
}
