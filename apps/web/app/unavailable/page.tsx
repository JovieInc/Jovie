import '../../styles/system-b-app.css';
import type { Metadata } from 'next';
import { UnavailablePage } from '@/components/UnavailablePage';

export const runtime = 'nodejs';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * Page target for middleware rewrite on non-/app paths.
 * The URL bar stays on the user's original path — this page
 * is never directly navigated to by users.
 */
export default function UnavailableRoute() {
  return <UnavailablePage />;
}
