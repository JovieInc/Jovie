import { Button } from '@jovie/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { DesignReviewInboxWorkbench } from '@/components/features/admin/design-review-inbox/DesignReviewInboxWorkbench';
import { OvieInbox } from '@/components/features/admin/hud/OvieInbox';
import { AdminPage } from '@/components/features/admin/layout/AdminPage';
import { ReviewInboxPilotWorkbench } from '@/components/features/admin/review-inbox/ReviewInboxPilotWorkbench';
import { APP_ROUTES } from '@/constants/routes';
import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';
import { REVIEW_INBOX_PILOT_TENANT } from '@/lib/ovie/review-inbox/contract';

export const metadata: Metadata = { title: 'Operator Inbox | Ovie' };
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default async function InboxPage({
  searchParams,
}: Readonly<{
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  await requireCurrentAdminPageAccess();
  const params = await searchParams;
  const { case: requestedCase, pilot, view, item } = params;
  // Repeated/empty case parameters must not fall back to a different decision.
  const caseId = Array.isArray(requestedCase) ? '' : requestedCase;
  // The review item's own case id opens its annotation canvas; it is not a
  // Summer card, so the Summer inbox is not rendered for it.
  const reviewItem = caseId === REVIEW_INBOX_PILOT_TENANT;
  // One inbox, filtered. Design captures are a view of it, not a second one.
  const designView = view === 'design' && !reviewItem;
  const pilotEnabled = reviewItem || pilot === '1' || pilot === 'review-photo';

  return (
    <AdminPage
      title='Operator Inbox'
      testId='founder-inbox-page'
      layout={pilotEnabled || designView ? 'document' : 'workspace'}
      actions={
        <nav aria-label='Inbox Views' className='flex items-center gap-1'>
          <ViewLink href={APP_ROUTES.ADMIN_INBOX} current={!designView}>
            Decisions
          </ViewLink>
          <ViewLink
            href={`${APP_ROUTES.ADMIN_INBOX}?view=design`}
            current={designView}
          >
            Design
          </ViewLink>
        </nav>
      }
    >
      {pilotEnabled ? <ReviewInboxPilotWorkbench /> : null}
      {designView ? (
        <DesignReviewInboxWorkbench
          initialItemId={typeof item === 'string' ? item : null}
        />
      ) : null}
      {reviewItem || designView ? null : (
        <OvieInbox key={caseId} caseId={caseId} showHeading={false} showQueue />
      )}
    </AdminPage>
  );
}

function ViewLink({
  href,
  current,
  children,
}: Readonly<{
  readonly href: string;
  readonly current: boolean;
  readonly children: string;
}>) {
  return (
    <Button asChild variant={current ? 'secondary' : 'ghost'} size='sm'>
      <Link href={href} aria-current={current ? 'page' : undefined}>
        {children}
      </Link>
    </Button>
  );
}
