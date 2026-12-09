import type { Metadata } from 'next';
import Link from 'next/link';
import { DesignReviewInboxWorkbench } from '@/components/features/admin/design-review-inbox/DesignReviewInboxWorkbench';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { APP_ROUTES } from '@/constants/routes';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';

export const metadata: Metadata = {
  title: 'Design Review Inbox | Ovie',
  robots: NOINDEX_ROBOTS,
};

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** /app/ov/design-review — annotate code-rendered captures → Linear / PR. */
export default async function DesignReviewInboxPage({
  searchParams,
}: Readonly<{
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  await requireCurrentAdminPageAccess();
  const params = await searchParams;
  const raw = params.item;
  const itemId = Array.isArray(raw) ? raw[0] : raw;

  return (
    <AdminPage
      layout='workspace'
      title='Design Review'
      description='Code-rendered captures from PR visual review and component snapshots. Annotate once; feedback posts to the linked Linear issue and open PR when configured.'
      testId='design-review-inbox-page'
      viewTestId='design-review-inbox-view'
    >
      <p className='text-pretty text-xs text-secondary-token'>
        <Link
          href={APP_ROUTES.ADMIN_INBOX}
          className='underline decoration-subtle underline-offset-2'
        >
          Operator Inbox
        </Link>{' '}
        holds Summer decisions; this queue is for visual review of rendered UI.
      </p>
      <DesignReviewInboxWorkbench initialItemId={itemId ?? null} />
    </AdminPage>
  );
}
