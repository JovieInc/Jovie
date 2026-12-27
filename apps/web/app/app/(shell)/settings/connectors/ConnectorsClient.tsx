'use client';

import { Button } from '@jovie/ui';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { ConnectorStatus } from '@/components/features/connectors/ConnectorCard';
import { ConnectorCard } from '@/components/features/connectors/ConnectorCard';
import { SettingsSection } from '@/components/features/dashboard/organisms/SettingsSection';
import { toast } from '@/components/feedback';
import { SettingsPanel } from '@/components/molecules/settings/SettingsPanel';
import { APP_ROUTES } from '@/constants/routes';
import {
  CONNECTOR_PROVIDERS,
  type ConnectorProviderId,
  getConnectorDefinition,
  getConnectorDefinitions,
} from '@/lib/connectors/registry';

const CONNECTOR_DEFINITIONS = getConnectorDefinitions();

// The only OAuth return code shown as neutral status. Every other code keeps
// the generic failure copy and is never echoed.
const OAUTH_CANCELED = 'oauth_canceled';

interface ConnectorState {
  readonly status: ConnectorStatus;
  readonly accountLabel?: string;
  readonly scopes?: readonly string[];
  readonly errorMessage?: string;
  readonly available?: boolean;
  readonly unavailableReason?: string;
  readonly reasonCode?: 'deployment_setup' | 'schema_unavailable';
  readonly lastSyncAt?: string;
}

interface ConnectorsClientProps {
  readonly connectors: Readonly<
    Record<Exclude<ConnectorProviderId, 'youtube'>, ConnectorState> & {
      youtube?: ConnectorState;
    }
  >;
  readonly creatorProfileId: string | null;
  readonly isDev: boolean;
  readonly returnTo?: string;
}

export function ConnectorsClient({
  connectors,
  creatorProfileId,
  isDev,
  returnTo = APP_ROUTES.SETTINGS_CONNECTORS,
}: ConnectorsClientProps) {
  const router = useRouter();
  const oauthError = useSearchParams().get('error');
  const oauthCanceled = oauthError === OAUTH_CANCELED;
  const oauthFailed = Boolean(oauthError) && !oauthCanceled;
  const [isPendingExtract, startExtract] = useTransition();
  const [pendingBundle, setPendingBundle] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState<readonly string[]>([]);
  const [pendingAction, setPendingAction] = useState<'connect' | 'disconnect'>(
    'connect'
  );
  const [actionErrors, setActionErrors] = useState<
    Partial<Record<ConnectorProviderId, string>>
  >({});
  // Rejects repeated clicks in the same tick, before pending state renders.
  const connectStarted = useRef(false);

  useEffect(() => {
    // Back from provider consent can restore this page from the back/forward
    // cache with Connect still pending; release it so the user can retry.
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || !connectStarted.current) return;
      connectStarted.current = false;
      setPendingBundle(null);
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const handleConnect = (provider: ConnectorProviderId) => {
    const definition = getConnectorDefinition(provider);
    if (
      connectStarted.current ||
      pendingBundle ||
      !connectors[provider] ||
      connectors[provider].available === false
    )
      return;
    const params = new URLSearchParams({
      returnTo,
    });
    if (provider === CONNECTOR_PROVIDERS.youtube) {
      if (!creatorProfileId) {
        toast.error('Select an identity before connecting YouTube.');
        return;
      }
      params.set('creatorProfileId', creatorProfileId);
    }
    connectStarted.current = true;
    setPendingAction('connect');
    setPendingBundle(definition.oauthBundle);
    router.push(
      `/api/connectors/${definition.oauthBundle}/authorize?${params.toString()}`
    );
  };

  const handleDisconnect = async (provider: ConnectorProviderId) => {
    const definition = getConnectorDefinition(provider);
    if (pendingBundle) return;
    setPendingAction('disconnect');
    setPendingBundle(definition.oauthBundle);
    setActionErrors(errors => ({ ...errors, [provider]: undefined }));
    try {
      const requestInit: RequestInit = {
        method: 'POST',
      };
      if (provider === CONNECTOR_PROVIDERS.youtube) {
        if (!creatorProfileId) {
          toast.error('Select an identity before disconnecting YouTube.');
          return;
        }
        requestInit.headers = { 'Content-Type': 'application/json' };
        requestInit.body = JSON.stringify({ creatorProfileId });
      } else if (definition.oauthBundle === 'google') {
        requestInit.headers = { 'Content-Type': 'application/json' };
        requestInit.body = JSON.stringify({});
      }
      const res = await fetch(
        `/api/connectors/${definition.oauthBundle}/disconnect`,
        requestInit
      );
      if (!res.ok) throw new Error('Disconnect failed');
      setDisconnected(bundles => [...bundles, definition.oauthBundle]);
      toast.success(`${definition.label} disconnected`);
      router.refresh();
    } catch {
      const message = 'Failed to disconnect. Try again.';
      setActionErrors(errors => ({ ...errors, [provider]: message }));
      toast.error(message);
    } finally {
      setPendingBundle(null);
    }
  };

  const handleExtractNow = () => {
    startExtract(async () => {
      try {
        const res = await fetch('/api/dev/connectors/extract-now', {
          method: 'POST',
        });
        const data = (await res.json()) as {
          suggestedActionsCreated?: number;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error ?? 'Extract failed');
        const created = data.suggestedActionsCreated ?? 0;
        toast.success(
          `Extraction complete. ${created} new ${created === 1 ? 'suggestion' : 'suggestions'}`
        );
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Extraction failed');
      }
    });
  };

  const isGoogleConnected = [
    connectors[CONNECTOR_PROVIDERS.gmail],
    connectors[CONNECTOR_PROVIDERS.google_calendar],
  ].some(
    connector =>
      connector.status === 'connected' || connector.status === 'syncing'
  );

  const rows = CONNECTOR_DEFINITIONS.flatMap(definition => {
    const connector = connectors[definition.id];
    if (
      !connector ||
      (definition.id === CONNECTOR_PROVIDERS.youtube &&
        connector.available === false)
    ) {
      return [];
    }
    return [{ definition, connector }];
  });
  const setupUnavailableBundles = [
    ...new Set(
      rows
        .filter(
          ({ connector }) =>
            connector.available === false &&
            connector.reasonCode === 'deployment_setup'
        )
        .map(({ definition }) => definition.oauthBundle)
    ),
  ];
  const setupUnavailableLabels = setupUnavailableBundles.flatMap(bundle => {
    if (bundle === 'google') return ['Gmail', 'Google Calendar'];
    if (bundle === 'spotify') return ['Spotify'];
    return [];
  });

  return (
    <SettingsSection
      id='connectors'
      title='Integrations'
      // ui-casing-allow: sentence-case description (Found === Expected)
    >
      <SettingsPanel title='Connected accounts'>
        {oauthFailed && (
          <p role='alert' className='py-3 text-xs text-error'>
            The connection did not finish. Check the account status below, then
            try connecting again.
          </p>
        )}
        {oauthCanceled && (
          <p role='status' className='py-3 text-xs text-secondary'>
            Connection canceled. Nothing changed.
          </p>
        )}
        {setupUnavailableLabels.length > 0 && (
          <p
            role='status'
            className='py-3 text-xs text-secondary'
            data-testid='connector-setup-notice'
          >
            Connection setup is unavailable for{' '}
            {setupUnavailableLabels.join(', ')}. These accounts cannot be
            connected until setup is finished.
          </p>
        )}
        <p className='pb-3 text-xs text-tertiary'>
          Gmail and Calendar share a Google connection. Disconnecting either
          removes both.
        </p>
        <div className='divide-y divide-subtle'>
          {rows.map(({ definition, connector }) => {
            return (
              <ConnectorCard
                key={definition.id}
                provider={definition.id}
                status={
                  disconnected.includes(definition.oauthBundle)
                    ? 'disabled'
                    : connector.status
                }
                accountLabel={connector.accountLabel}
                scopes={connector.scopes}
                errorMessage={connector.errorMessage}
                actionError={actionErrors[definition.id]}
                available={
                  connector.available !== false &&
                  (definition.accountScope !== 'identity' ||
                    Boolean(creatorProfileId))
                }
                unavailableReason={
                  connector.unavailableReason ??
                  (definition.accountScope === 'identity' && !creatorProfileId
                    ? 'Select an identity to connect this account.'
                    : undefined)
                }
                lastSyncAt={connector.lastSyncAt}
                pending={pendingBundle === definition.oauthBundle}
                actionDisabled={
                  Boolean(pendingBundle) &&
                  pendingBundle !== definition.oauthBundle
                }
                pendingAction={pendingAction}
                onConnect={() => handleConnect(definition.id)}
                onDisconnect={() => handleDisconnect(definition.id)}
              />
            );
          })}
        </div>
      </SettingsPanel>

      {isDev && isGoogleConnected && (
        <SettingsPanel title='Developer tools'>
          <div>
            <Button
              variant='outline'
              size='sm'
              onClick={handleExtractNow}
              disabled={isPendingExtract}
            >
              {isPendingExtract ? 'Extracting…' : 'Extract now (dev)'}
            </Button>
            <p className='mt-1 text-xs text-tertiary'>
              Triggers Gmail extraction immediately. Only available in
              development.
            </p>
          </div>
        </SettingsPanel>
      )}
    </SettingsSection>
  );
}
