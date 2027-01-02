'use client';

import { Button } from '@jovie/ui';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { setCurrentAdminAsPlaylistSpotifyPublisher } from '@/app/app/(shell)/admin/platform-connections/actions';
import { SpotifyAccountIdentity } from '@/components/features/admin/SpotifyAccountIdentity';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { APP_ROUTES } from '@/constants/routes';
import { useUserSafe } from '@/hooks/useClerkSafe';

interface SpotifyStatus {
  readonly connected: boolean;
  readonly healthy: boolean;
  readonly source: 'database' | 'env fallback' | 'missing';
  readonly clerkUserId: string | null;
  readonly accountLabel: string | null;
  readonly approvedScopes: string[];
  readonly missingScopes: string[];
  readonly updatedAt: string | null;
  readonly error: string | null;
}

interface PlatformConnectionsClientProps {
  readonly spotifyStatus: SpotifyStatus;
  readonly currentUser: {
    readonly hasSpotify: boolean;
    readonly label: string | null;
    readonly missingScopes: readonly string[];
  };
}

function formatDate(value: string | null): string {
  if (!value) return 'Never';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function getSpotifySourceLabel(source: SpotifyStatus['source']) {
  switch (source) {
    case 'database':
      return 'Settings Row';
    case 'env fallback':
      return 'Environment Fallback';
    case 'missing':
      return 'Configuration Not Set';
  }
}

function StatusSummaryItem({
  label,
  value,
  ok,
}: Readonly<{ label: string; value: string; ok: boolean }>) {
  return (
    <ContentSurfaceCard
      surface='nested'
      className='min-w-44 flex-1 bg-surface-0 px-3 py-2'
    >
      <div className='flex items-center gap-2 text-xs font-medium text-primary-token'>
        {ok ? (
          <CheckCircle2 className='size-3.5 text-success' aria-hidden />
        ) : (
          <AlertTriangle className='size-3.5 text-warning' aria-hidden />
        )}
        {label}
      </div>
      <p className='mt-1 text-xs text-secondary-token'>{value}</p>
    </ContentSurfaceCard>
  );
}

function MissingScopesList({
  scopes,
}: Readonly<{ scopes: readonly string[] }>) {
  if (scopes.length === 0) return null;

  return (
    <div className='mt-2 space-y-1.5'>
      <p className='text-xs font-medium text-warning'>Missing scopes</p>
      <div className='flex flex-wrap gap-1.5'>
        {scopes.map(scope => (
          <code
            key={scope}
            className='rounded-full border border-warning/20 bg-warning/10 px-2 py-0.5 text-2xs leading-4 text-warning'
          >
            {scope}
          </code>
        ))}
      </div>
    </div>
  );
}

function ResultMessage({
  result,
}: Readonly<{ result: { success: boolean; message: string } | null }>) {
  if (!result) return null;
  return (
    <p
      className={
        result.success ? 'text-xs text-success-text' : 'text-xs text-error'
      }
    >
      {result.message}
    </p>
  );
}

export function PlatformConnectionsClient({
  spotifyStatus,
  currentUser,
}: PlatformConnectionsClientProps) {
  const router = useRouter();
  const { user } = useUserSafe();
  const [isPending, startTransition] = useTransition();
  const [isConnecting, setIsConnecting] = useState(false);
  const [result, setResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);

  function refresh() {
    router.refresh();
  }

  function connectSpotify() {
    if (!user) return;
    setResult(null);
    setIsConnecting(true);
    // Canonical connector OAuth flow — same primitive as artist integrations.
    const returnTo = `${APP_ROUTES.ADMIN_PLATFORM_CONNECTIONS}?tab=spotify`;
    router.push(
      `/api/connectors/spotify/authorize?returnTo=${encodeURIComponent(returnTo)}`
    );
  }

  function handleUseAccount() {
    setResult(null);
    startTransition(async () => {
      const response = await setCurrentAdminAsPlaylistSpotifyPublisher();
      setResult(response);
      if (response.success) refresh();
    });
  }

  const isBusy = isPending || isConnecting;
  let connectButtonLabel = 'Connect Spotify';
  if (isConnecting) connectButtonLabel = 'Connecting';
  else if (currentUser.hasSpotify) connectButtonLabel = 'Reconnect Spotify';

  return (
    <ContentSurfaceCard
      surface='settings'
      className='divide-y divide-(--app-shell-frame-seam) overflow-hidden'
      data-testid='platform-connections-spotify-surface'
    >
      <div className='flex flex-wrap items-start justify-between gap-3 px-4 py-3'>
        <div className='flex min-w-0 flex-1 flex-wrap gap-2'>
          <StatusSummaryItem
            label='Publisher'
            value={
              spotifyStatus.connected ? 'Account linked' : 'No account linked'
            }
            ok={spotifyStatus.connected}
          />
          <StatusSummaryItem
            label='Health'
            value={
              spotifyStatus.healthy ? 'Ready for publishing' : 'Action required'
            }
            ok={spotifyStatus.healthy}
          />
          <StatusSummaryItem
            label='Configuration'
            value={getSpotifySourceLabel(spotifyStatus.source)}
            ok={spotifyStatus.source !== 'missing'}
          />
        </div>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          onClick={refresh}
          className='h-8 gap-2'
        >
          <RefreshCw className='size-4' aria-hidden />
          Refresh Status
        </Button>
      </div>

      <div className='grid gap-3 px-4 py-4 text-app sm:grid-cols-2'>
        <div>
          <p className='font-medium text-primary-token'>Active Publisher</p>
          <div className='mt-1'>
            {spotifyStatus.accountLabel || spotifyStatus.clerkUserId ? (
              <SpotifyAccountIdentity
                displayName={spotifyStatus.accountLabel}
                accountId={spotifyStatus.clerkUserId}
              />
            ) : (
              <span className='text-secondary-token'>Not set</span>
            )}
          </div>
          <p className='mt-1 text-xs text-tertiary-token'>
            {spotifyStatus.updatedAt
              ? `Updated ${formatDate(spotifyStatus.updatedAt)}`
              : 'Never updated'}
          </p>
        </div>
        <div>
          <p className='font-medium text-primary-token'>
            Current Admin Account
          </p>
          <div className='mt-1'>
            {currentUser.hasSpotify ? (
              <SpotifyAccountIdentity displayName={currentUser.label} />
            ) : (
              <span className='text-secondary-token'>
                Spotify is not connected
              </span>
            )}
          </div>
          <MissingScopesList scopes={currentUser.missingScopes} />
        </div>
      </div>

      {spotifyStatus.error ? (
        <div className='px-4 py-3'>
          <p className='rounded-lg border border-warning/20 bg-warning/10 px-3 py-2 text-xs text-warning'>
            {spotifyStatus.error}
          </p>
        </div>
      ) : null}

      <div className='flex flex-wrap items-center gap-2 px-4 py-3'>
        <Button
          type='button'
          size='sm'
          variant='secondary'
          onClick={() => {
            void connectSpotify();
          }}
          disabled={isBusy}
        >
          {connectButtonLabel}
        </Button>
        <Button
          type='button'
          size='sm'
          onClick={handleUseAccount}
          disabled={
            !currentUser.hasSpotify ||
            currentUser.missingScopes.length > 0 ||
            isBusy
          }
          className='gap-2'
        >
          {isBusy ? (
            <Loader2 className='size-4 animate-spin' aria-hidden />
          ) : (
            <ShieldCheck className='size-4' aria-hidden />
          )}
          Use This Account
        </Button>
        <ResultMessage result={result} />
      </div>
    </ContentSurfaceCard>
  );
}
