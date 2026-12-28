import { redirect } from 'next/navigation';
import { APP_ROUTES } from '@/constants/routes';

/**
 * Design Review is a view of the one inbox now (JOV-18373). Links already
 * posted to Linear and pull requests keep opening their capture.
 */
export default async function DesignReviewInboxPage({
  searchParams,
}: Readonly<{
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const { item } = await searchParams;
  const id = Array.isArray(item) ? item[0] : item;
  redirect(
    `${APP_ROUTES.ADMIN_INBOX}?view=design${id ? `&item=${encodeURIComponent(id)}` : ''}`
  );
}
