import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ADMIN_LEGACY_REDIRECT_MAP } from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';

export const metadata: Metadata = {
  title: 'YC Command Center',
};

export const runtime = 'nodejs';

export default async function YcMetricsPage() {
  await requireCurrentAdminPageAccess();

  // Retired duplicate Ops door; legacy map owns the survivor (JOV-16977).
  redirect(ADMIN_LEGACY_REDIRECT_MAP[APP_ROUTES.ADMIN_GROWTH_YC_METRICS].href);
}
