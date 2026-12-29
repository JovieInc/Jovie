import type { ReactNode } from 'react';
import { AppShellSkeleton } from '@/components/organisms/AppShellSkeleton';
import type { BrandVariant } from '@/lib/brand/tokens';
import { resolveShellRouteSkeleton } from './shell-route-skeleton';

/** Shared cold-boot skeleton for `app/app/loading.tsx` and this segment's Suspense fallback. */
export function renderShellBootSkeleton({
  pathname,
  sidebarStateCookie,
  brandVariant,
  audioPlayer,
}: {
  pathname: string | null;
  sidebarStateCookie: string | undefined;
  brandVariant: BrandVariant;
  audioPlayer?: ReactNode;
}) {
  return (
    <AppShellSkeleton
      main={resolveShellRouteSkeleton(pathname)}
      sidebarCollapsed={sidebarStateCookie === 'false'}
      brandVariant={brandVariant}
      audioPlayer={audioPlayer}
    />
  );
}
