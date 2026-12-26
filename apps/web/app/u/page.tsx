// boundary: /u serves the same claim page as /you (JOV-18097).
import type { Metadata } from 'next';
import { APP_ROUTES } from '@/constants/routes';
import { ClaimYouPage } from '../you/ClaimYouPage';

export const metadata: Metadata = {
  title: 'Claim your profile',
  description: 'Find your artist on Spotify, and your releases come with you.',
  alternates: { canonical: APP_ROUTES.YOU },
};

export default function UClaimPage() {
  return <ClaimYouPage />;
}
