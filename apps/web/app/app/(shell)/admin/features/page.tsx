import type { Metadata } from 'next';
import { FeatureFlagsRetirement } from '@/components/features/admin/FeatureFlagsRetirement';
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
      <FeatureFlagsRetirement />
    </AdminPage>
  );
}
