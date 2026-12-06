import { ClientProviders } from '@/components/providers/ClientProviders';
import { getClientAuthBootstrap } from '@/lib/auth/dev-test-auth.server';
import type { ThemeMode } from '@/types';

interface ResolvedClientProvidersProps {
  readonly children: React.ReactNode;
  readonly forceSignedOutDefaults?: boolean;
  readonly initialThemeMode?: ThemeMode;
  readonly themeNonce?: string;
  readonly skipCoreProviders?: boolean;
}

export async function ResolvedClientProviders({
  children,
  forceSignedOutDefaults = false,
  initialThemeMode,
  themeNonce,
  skipCoreProviders,
}: ResolvedClientProvidersProps) {
  const authBootstrap = await getClientAuthBootstrap();

  return (
    <ClientProviders
      authBootstrap={authBootstrap}
      forceSignedOutDefaults={forceSignedOutDefaults}
      initialThemeMode={initialThemeMode}
      themeNonce={themeNonce}
      skipCoreProviders={skipCoreProviders}
    >
      {children}
    </ClientProviders>
  );
}
