import { ResolvedClientProviders } from '@/components/providers/ResolvedClientProviders';
import { getSessionUserSeed } from '@/lib/auth/cached';

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Not awaited: the id streams to the client without holding up first paint.
  // The shell layout reuses this request's session read.
  const serverUserId = getSessionUserSeed().then(user => user?.id ?? null);

  return (
    <ResolvedClientProviders serverUserId={serverUserId}>
      {children}
    </ResolvedClientProviders>
  );
}
