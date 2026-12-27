import { ClientProviders } from '@/components/providers/ClientProviders';
import { getClientAuthBootstrap } from '@/lib/auth/dev-test-auth.server';
import type { ThemeMode } from '@/types';

interface ResolvedClientProvidersProps {
  readonly children: React.ReactNode;
  readonly forceSignedOutDefaults?: boolean;
  readonly serverUserId?: Promise<string | null>;
  readonly initialThemeMode?: ThemeMode;
  readonly themeNonce?: string;
  readonly skipCoreProviders?: boolean;
}

export async function ResolvedClientProviders({
  children,
  forceSignedOutDefaults = false,
  serverUserId,
  initialThemeMode,
  themeNonce,
  skipCoreProviders,
}: ResolvedClientProvidersProps) {
  const authBootstrap = await getClientAuthBootstrap();

  return (
    <ClientProviders
      authBootstrap={authBootstrap}
      forceSignedOutDefaults={forceSignedOutDefaults}
      serverUserId={serverUserId}
      initialThemeMode={initialThemeMode}
      themeNonce={themeNonce}
      skipCoreProviders={skipCoreProviders}
    >
      {children}
    </ClientProviders>
  );
}
