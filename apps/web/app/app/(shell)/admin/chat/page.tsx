import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ADMIN_LEGACY_REDIRECT_MAP } from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Home',
  description: 'What matters across the company loop, with the composer.',
  robots: NOINDEX_ROBOTS,
};

/** Chat and Home are one row; `/app/ov` owns the living canvas. */
export default async function AdminChatRedirectPage() {
  await requireCurrentAdminPageAccess();
  redirect(ADMIN_LEGACY_REDIRECT_MAP[APP_ROUTES.ADMIN_CHAT].href);
}
