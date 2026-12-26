import '../../styles/system-b-app.css';
import type { Metadata } from 'next';
import { ResolvedClientProviders } from '@/components/providers/ResolvedClientProviders';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Gated access-state pages (like /signup): named in the tab, never indexed.
export const metadata: Metadata = {
  title: { absolute: 'Your address is saved' },
  description: 'Check when you can finish setting up your page.',
  robots: NOINDEX_ROBOTS,
};

/**
 * Waitlist layout - NO MORE REDIRECTS!
 *
 * proxy.ts already routed us here, so we know the user needs waitlist access.
 * Just render the waitlist form - no state checks, no redirects.
 */
export default async function WaitlistLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ResolvedClientProviders>
      <div id='main-content' className='min-h-svh'>
        {children}
      </div>
    </ResolvedClientProviders>
  );
}
