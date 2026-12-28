import { RouteSegmentControl } from '@/components/molecules/RouteSegmentControl';
import { APP_ROUTES } from '@/constants/routes';

const VIEWS = [
  { value: 'decisions', label: 'Decisions', href: APP_ROUTES.ADMIN_INBOX },
  {
    value: 'design',
    label: 'Design',
    href: `${APP_ROUTES.ADMIN_INBOX}?view=design`,
  },
] as const;

/** One inbox, filtered: decisions first, design captures beside them (JOV-18373). */
export function InboxViews({
  value,
}: Readonly<{ readonly value: (typeof VIEWS)[number]['value'] }>) {
  return (
    <RouteSegmentControl
      aria-label='Inbox Views'
      value={value}
      options={VIEWS}
    />
  );
}
