import type { Metadata } from 'next';
import { DesignReviewInboxWorkbench } from '@/components/features/admin/design-review-inbox/DesignReviewInboxWorkbench';
import { InboxViews } from '@/components/features/admin/inbox-views/InboxViews';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';

export const metadata: Metadata = { title: 'Operator Inbox | Ovie' };
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The design view of the one inbox (JOV-18373). It keeps its own address so
 * links already posted to Linear and pull requests open their capture, and so
 * the decisions view never downloads the design workbench.
 */
export default async function DesignReviewInboxPage({
  searchParams,
}: Readonly<{
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  await requireCurrentAdminPageAccess();
  const { item } = await searchParams;
  return (
    <AdminPage
      title='Operator Inbox'
      testId='design-review-inbox-page'
      actions={<InboxViews value='design' />}
    >
      <DesignReviewInboxWorkbench
        initialItemId={typeof item === 'string' ? item : null}
      />
    </AdminPage>
  );
}
