// @coverage-via apps/web/tests/unit/features/connectors/ConnectorCard.test.tsx
'use client';

import { Badge, Button } from '@jovie/ui';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Loader2,
  type LucideIcon,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { getGrantedConnectorCapabilities } from '@/lib/connectors/capabilities';
import {
  type ConnectorIconKey,
  type ConnectorProviderId,
  type ConnectorStatus,
  getConnectorDefinition,
} from '@/lib/connectors/registry';
import { cn } from '@/lib/utils';
import { formatReadableTimestampUTC } from '@/lib/utils/date-formatting';

export type {
  ConnectorProviderId as ConnectorProvider,
  ConnectorStatus,
} from '@/lib/connectors/registry';

interface ConnectorCardProps {
  readonly provider: ConnectorProviderId;
  readonly status: ConnectorStatus;
  readonly accountLabel?: string;
  readonly scopes?: readonly string[];
  readonly errorMessage?: string;
  readonly actionError?: string;
  readonly onConnect?: () => void;
  readonly onDisconnect?: () => void;
  readonly className?: string;
  readonly available?: boolean;
  readonly unavailableReason?: string;
  readonly lastSyncAt?: string;
  readonly pending?: boolean;
  readonly actionDisabled?: boolean;
  readonly pendingAction?: 'connect' | 'disconnect';
}

const CONNECTOR_ICONS = {
  mail: Mail,
  calendar: Calendar,
} as const satisfies Partial<Record<ConnectorIconKey, typeof Mail>>;

const STATUS_BADGE: Record<
  ConnectorStatus,
  {
    label: string;
    variant:
      | 'default'
      | 'secondary'
      | 'destructive'
      | 'outline'
      | 'success'
      | 'warning';
    icon?: LucideIcon;
  }
> = {
  not_connected: { label: 'Not Connected', variant: 'outline' },
  connected: {
    label: 'Connected',
    variant: 'success',
    icon: CheckCircle2,
  },
  syncing: { label: 'Syncing', variant: 'secondary', icon: Loader2 },
  error: { label: 'Error', variant: 'destructive', icon: AlertCircle },
  needs_reauth: {
    label: 'Reconnect Needed',
    variant: 'warning',
    icon: RefreshCw,
  },
  disabled: { label: 'Disconnected', variant: 'outline' },
  unavailable: { label: 'Unavailable', variant: 'warning', icon: AlertCircle },
};

export function ConnectorCard({
  provider,
  status,
  accountLabel,
  scopes,
  errorMessage,
  actionError,
  onConnect,
  onDisconnect,
  className,
  available = true,
  unavailableReason,
  lastSyncAt,
  pending = false,
  actionDisabled = false,
  pendingAction,
}: ConnectorCardProps) {
  const definition = getConnectorDefinition(provider);
  const isSocialIcon =
    definition.iconKey === 'youtube' || definition.iconKey === 'spotify';
  const Icon = isSocialIcon ? null : CONNECTOR_ICONS[definition.iconKey];
  const {
    label: statusLabel,
    variant: statusVariant,
    icon: StatusIcon,
  } = STATUS_BADGE[available ? status : 'unavailable'];
  const isConnected = status === 'connected' || status === 'syncing';
  const needsAttention =
    status === 'error' || status === 'needs_reauth' || status === 'unavailable';
  const actionLabel = isConnected
    ? 'Disconnect'
    : status === 'not_connected'
      ? 'Connect'
      : 'Reconnect';
  const actionHandler = isConnected ? onDisconnect : onConnect;
  const canAct =
    Boolean(actionHandler) &&
    !actionDisabled &&
    !pending &&
    (isConnected || (available && status !== 'unavailable'));
  // Setup-unavailable must not offer a Connect/Reconnect control. Keep
  // Disconnect when an account already exists so revocation stays reachable.
  const showPrimaryAction = available || isConnected;
  const normalizedError = errorMessage?.trim();
  const unavailableDetail =
    unavailableReason?.trim() ||
    (status === 'unavailable'
      ? 'Connection is unavailable. Try again later.'
      : undefined);
  const detailLine =
    actionError ||
    (!available || status === 'unavailable'
      ? unavailableDetail
      : isConnected
        ? accountLabel?.trim()
        : needsAttention
          ? normalizedError ||
            (status === 'needs_reauth'
              ? 'Reconnect to continue syncing.'
              : 'Connection failed. Try again.')
          : undefined);
  const grantedCapabilities = getGrantedConnectorCapabilities(
    definition,
    status,
    scopes ?? []
  );
  const missingCapabilities =
    isConnected &&
    scopes !== undefined &&
    grantedCapabilities.length <
      definition.capabilities.filter(
        capability => capability.availability === 'available'
      ).length;
  const syncedAt = formatReadableTimestampUTC(lastSyncAt);
  const syncLabel = syncedAt
    ? `Last synced ${syncedAt}`
    : definition.syncRunner
      ? 'No sync completed yet'
      : 'Sync runs when used';

  return (
    <div
      className={cn(
        'grid grid-cols-1 items-start gap-3 py-4 sm:flex sm:justify-between',
        className
      )}
      data-status={status}
      aria-busy={pending || status === 'syncing' ? true : undefined}
    >
      <div className='flex min-w-0 flex-1 gap-3'>
        {isSocialIcon ? (
          <div className='mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center'>
            <SocialIcon
              platform={definition.iconKey}
              className='h-4 w-4'
              aria-hidden
            />
          </div>
        ) : (
          <div className='mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center'>
            {Icon && (
              <Icon className='h-4 w-4 text-secondary' aria-hidden='true' />
            )}
          </div>
        )}
        <div className='min-w-0 space-y-0.5 break-words'>
          <div className='flex flex-wrap items-center gap-2'>
            <span className='text-sm font-medium text-primary'>
              {definition.label}
            </span>
            <Badge
              variant={statusVariant}
              size='sm'
              role='status'
              aria-label={`${definition.label} status: ${statusLabel}`}
            >
              {StatusIcon && (
                <StatusIcon
                  aria-hidden='true'
                  className={cn(
                    'h-3 w-3',
                    status === 'syncing' &&
                      'animate-spin motion-reduce:animate-none'
                  )}
                />
              )}
              {statusLabel}
            </Badge>
          </div>
          <p className='text-xs text-secondary'>{definition.description}</p>
          {(!isConnected || !available || actionError) && accountLabel && (
            <p className='text-xs text-tertiary'>{accountLabel}</p>
          )}
          {detailLine ? (
            <p
              className={cn(
                'text-xs',
                needsAttention || !available
                  ? 'text-error-text'
                  : 'text-tertiary'
              )}
              data-testid={`connector-detail-${provider}`}
            >
              {detailLine}
            </p>
          ) : null}
          {(isConnected || accountLabel) && (
            <details className='text-xs text-tertiary'>
              <summary
                className='cursor-pointer rounded-sm focus-ring-themed'
                aria-label={`${definition.label} connection details`}
              >
                Details
              </summary>
              <div className='space-y-1 pt-2'>
                <p>
                  {definition.accountScope === 'identity'
                    ? 'Selected identity'
                    : 'Your signed-in account'}
                </p>
                {isConnected && (
                  <div>
                    <ul aria-label={`${definition.label} permissions`}>
                      {grantedCapabilities.map(capability => (
                        <li key={capability.id}>
                          {capability.label}
                          {capability.requiresApproval
                            ? ' · Requires approval'
                            : ''}
                        </li>
                      ))}
                    </ul>
                    {grantedCapabilities.length === 0 && (
                      <p>No permissions confirmed</p>
                    )}
                    <p>{syncLabel}</p>
                  </div>
                )}
              </div>
            </details>
          )}
          {missingCapabilities && (
            <p className='text-xs text-warning-text'>
              Reconnect to enable missing permissions.
            </p>
          )}
        </div>
      </div>

      <div className='ml-11 flex min-w-0 shrink-0 flex-wrap justify-end gap-2 sm:ml-0'>
        {missingCapabilities && available && onConnect && (
          <Button
            variant='secondary'
            size='sm'
            onClick={onConnect}
            disabled={pending || actionDisabled}
          >
            Reconnect
          </Button>
        )}
        {needsAttention && accountLabel && onDisconnect && (
          <Button
            variant='tertiary'
            destructive
            size='sm'
            onClick={onDisconnect}
            disabled={pending || actionDisabled}
            aria-label={`Disconnect ${definition.label}`}
          >
            Disconnect
          </Button>
        )}
        {showPrimaryAction && (
          <Button
            variant={isConnected ? 'tertiary' : 'secondary'}
            destructive={isConnected}
            size='sm'
            onClick={actionHandler}
            disabled={!canAct}
            className='w-32'
          >
            {pending
              ? pendingAction === 'disconnect'
                ? 'Disconnecting…'
                : 'Connecting…'
              : actionLabel}{' '}
            <span className='sr-only'>{definition.label}</span>
          </Button>
        )}
      </div>
    </div>
  );
}
