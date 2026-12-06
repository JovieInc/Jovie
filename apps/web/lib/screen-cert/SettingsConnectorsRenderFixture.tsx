'use client';

import { Suspense } from 'react';
import '@/styles/system-b-app.css';
import { ConnectorsClient } from '@/app/app/(shell)/settings/connectors/ConnectorsClient';
import type { ConnectorProviderId } from '@/lib/connectors/registry';

type FixtureConnectorState = {
  readonly status:
    | 'not_connected'
    | 'connected'
    | 'syncing'
    | 'error'
    | 'needs_reauth'
    | 'disabled'
    | 'unavailable';
  readonly accountLabel?: string;
  readonly scopes?: readonly string[];
  readonly errorMessage?: string;
  readonly available?: boolean;
  readonly unavailableReason?: string;
  readonly reasonCode?: 'deployment_setup' | 'schema_unavailable';
  readonly lastSyncAt?: string;
};

/**
 * Settings → Integrations as the route composes it: one available Connect
 * path, one connected account, and a deployment_setup unavailable bundle so
 * capture proves Connect stays hidden when setup is unfinished (JOV-7363).
 * Presentation only: no OAuth start or token write. Setup notice copy comes
 * from ConnectorsClient when reasonCode is deployment_setup.
 */
const FIXTURE_CONNECTORS = {
  gmail: {
    status: 'connected',
    accountLabel: 'artist@example.com',
    scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
    lastSyncAt: '2026-11-10T18:30:00.000Z',
  },
  google_calendar: {
    status: 'connected',
    accountLabel: 'artist@example.com',
    scopes: ['https://www.googleapis.com/auth/calendar.events.readonly'],
    lastSyncAt: '2026-11-10T18:30:00.000Z',
  },
  spotify: {
    status: 'not_connected',
    available: false,
    reasonCode: 'deployment_setup',
  },
  youtube: {
    status: 'not_connected',
  },
} as const satisfies Record<ConnectorProviderId, FixtureConnectorState>;

export function SettingsConnectorsRenderFixture() {
  return (
    <div
      data-testid='settings-connectors-render-fixture'
      className='min-h-screen bg-base p-4 text-primary-token'
    >
      <Suspense fallback={null}>
        <ConnectorsClient
          connectors={FIXTURE_CONNECTORS}
          creatorProfileId='profile-fixture'
          isDev={false}
        />
      </Suspense>
    </div>
  );
}
