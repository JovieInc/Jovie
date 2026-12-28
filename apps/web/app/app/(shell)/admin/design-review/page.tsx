import type { Metadata } from 'next';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import InboxPage from '../inbox/page';

export const metadata: Metadata = { title: 'Operator Inbox | Ovie' };
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Design Review is a view of the one inbox now (JOV-18373). Links already
 * posted to Linear and pull requests keep opening their capture here.
 */
export default async function DesignReviewInboxPage({
  searchParams,
}: Readonly<{
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  await requireCurrentAdminPageAccess();
  const { item } = await searchParams;
  return InboxPage({ searchParams: Promise.resolve({ view: 'design', item }) });
}
