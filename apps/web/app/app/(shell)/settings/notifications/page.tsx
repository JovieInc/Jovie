import { redirect } from 'next/navigation';
import { APP_ROUTES } from '@/constants/routes';

export const runtime = 'nodejs';

/** Notification preferences are edited on Account → Verification. */
export default function SettingsNotificationsPage() {
  redirect(`${APP_ROUTES.SETTINGS_ACCOUNT}#notifications`);
}
