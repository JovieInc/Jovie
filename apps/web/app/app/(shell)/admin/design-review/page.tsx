import type { Metadata } from 'next';
import { DesignReviewInboxWorkbench } from '@/components/features/admin/design-review-inbox/DesignReviewInboxWorkbench';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { RouteSegmentControl } from '@/components/molecules/RouteSegmentControl';
import { INBOX_VIEWS } from '@/constants/ovie-inbox-views';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';

export const metadata: Metadata = { title: 'Operator Inbox | Ovie' };
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Design Review is a view of the one inbox now (JOV-18373). Links already
 * posted to Linear and pull requests keep opening their capture here, with
 * decisions one press away.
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
      actions={
        <RouteSegmentControl
          aria-label='Inbox Views'
          value='design'
          options={INBOX_VIEWS}
        />
      }
    >
      <DesignReviewInboxWorkbench
        initialItemId={typeof item === 'string' ? item : null}
      />
    </AdminPage>
  );
}
