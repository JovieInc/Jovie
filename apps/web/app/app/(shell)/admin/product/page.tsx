import type { Metadata } from 'next';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { ProductEvidenceContent } from '@/components/features/admin/ProductEvidenceContent';
import { loadCapabilityEvidence } from '@/lib/admin/capability-evidence';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';

export const metadata: Metadata = { title: 'Product | Ovie' };
export const runtime = 'nodejs';

export default async function ProductPage() {
  await requireCurrentAdminPageAccess();
  const capabilityEvidence = await loadCapabilityEvidence();

  return (
    <AdminPage
      views='shipping'
      title='Product'
      description='What customers are actually experiencing, from intent through healthy production observation.'
      testId='founder-product-page'
    >
      <ProductEvidenceContent capabilityEvidence={capabilityEvidence} />
    </AdminPage>
  );
}
