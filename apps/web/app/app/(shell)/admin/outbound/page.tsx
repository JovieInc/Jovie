import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { SearchParams } from 'nuqs/server';
import {
  ADMIN_LEGACY_REDIRECT_MAP,
  buildAdminGrowthHref,
  searchParamsFromRecord,
} from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Outbound',
  description: 'Redirect to growth outreach.',
  robots: NOINDEX_ROBOTS,
};

export default async function AdminOutboundRedirectPage({
  searchParams,
}: Readonly<{
  searchParams?: Promise<SearchParams>;
}>) {
  await requireCurrentAdminPageAccess();
  const params = searchParamsFromRecord(await searchParams);
  const fallback = ADMIN_LEGACY_REDIRECT_MAP[APP_ROUTES.ADMIN_OUTBOUND].href;
  redirect(
    params.size > 0 ? buildAdminGrowthHref('outreach', params) : fallback
  );
}
