// boundary: /u serves the same claim page as /you (JOV-18097).
import type { Metadata } from 'next';
import { APP_ROUTES } from '@/constants/routes';
import { routeDoor } from '@/lib/availability/doors';
import { requireDoor } from '@/lib/availability/server';
import { ClaimYouPage } from '../you/ClaimYouPage';

export const metadata: Metadata = {
  title: 'Claim your profile',
  description: 'Find your artist on Spotify, and your releases come with you.',
  alternates: { canonical: APP_ROUTES.YOU },
};

export default async function UClaimPage() {
  await requireDoor(routeDoor('/u'));
  return <ClaimYouPage />;
}
