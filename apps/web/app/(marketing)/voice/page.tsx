import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { APP_ROUTES } from '@/constants/routes';

export const revalidate = false;

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  alternates: { canonical: APP_ROUTES.HOME },
};

/**
 * Voice cloning is not built yet (the clone tool is not wired into the app),
 * so /voice sends visitors home instead of showing a page that promises it.
 * VoicePageContent stays in the repo to restore once cloning ships.
 */
export default function VoiceLandingPage(): never {
  redirect(APP_ROUTES.HOME);
}
