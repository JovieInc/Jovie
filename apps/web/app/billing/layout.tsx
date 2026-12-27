import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { ResolvedClientProviders } from '@/components/providers/ResolvedClientProviders';
import { APP_ROUTES } from '@/constants/routes';
import { getCachedAuth } from '@/lib/auth/cached';
import { SCRIPT_NONCE_HEADER } from '@/lib/security/content-security-policy';

export const dynamic = 'force-dynamic';

export default async function BillingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Ensure user is authenticated
  const { userId } = await getCachedAuth();
  if (!userId) {
    redirect(APP_ROUTES.SIGNIN);
  }

  const themeNonce = (await headers()).get(SCRIPT_NONCE_HEADER) ?? undefined;

  return (
    <ResolvedClientProviders themeNonce={themeNonce}>
      <div className='min-h-screen bg-base text-foreground'>{children}</div>
    </ResolvedClientProviders>
  );
}
