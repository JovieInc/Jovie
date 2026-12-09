import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ADMIN_LEGACY_REDIRECT_MAP } from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';

export const metadata: Metadata = {
  title: 'Features | Admin',
};

export const runtime = 'nodejs';

/** Runtime flag toggles moved to the canonical feature registry workspace. */
export default async function AdminFeaturesRedirectPage() {
  await requireCurrentAdminPageAccess();
  redirect(ADMIN_LEGACY_REDIRECT_MAP[APP_ROUTES.ADMIN_FEATURES].href);
}
