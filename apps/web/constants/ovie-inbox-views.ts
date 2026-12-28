import { APP_ROUTES } from '@/constants/routes';

/** One inbox, filtered: decisions first, design captures beside them (JOV-18373). */
export const INBOX_VIEWS = [
  { value: 'decisions', label: 'Decisions', href: APP_ROUTES.ADMIN_INBOX },
  {
    value: 'design',
    label: 'Design',
    href: `${APP_ROUTES.ADMIN_INBOX}?view=design`,
  },
] as const;
