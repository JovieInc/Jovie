import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { ResolvedClientProviders } from '@/components/providers/ResolvedClientProviders';
import { SCRIPT_NONCE_HEADER } from '@/lib/security/content-security-policy';

/**
 * The upgrade page draws the artist's own live page below the offer
 * (JOV-17982), and that template reads the shared client providers.
 */
export default async function OnboardingCheckoutLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const themeNonce = (await headers()).get(SCRIPT_NONCE_HEADER) ?? undefined;
  return (
    <ResolvedClientProviders themeNonce={themeNonce}>
      {children}
    </ResolvedClientProviders>
  );
}
