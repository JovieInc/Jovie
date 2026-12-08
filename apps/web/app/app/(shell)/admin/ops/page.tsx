import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ADMIN_LEGACY_REDIRECT_MAP } from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';

export const metadata: Metadata = {
  title: 'Ops',
};

export const runtime = 'nodejs';

/** Legacy full HUD; survivor is Ovie Home plus Fleet and Costs workspaces. */
export default async function AdminOpsRedirectPage() {
  await requireCurrentAdminPageAccess();
  redirect(ADMIN_LEGACY_REDIRECT_MAP[APP_ROUTES.ADMIN_OPS].href);
}
