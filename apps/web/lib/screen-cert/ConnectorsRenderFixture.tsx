'use client';

import '@/styles/system-b-app.css';
import { Suspense } from 'react';
import { ConnectorsClient } from '@/app/app/(shell)/settings/connectors/ConnectorsClient';
import { CONNECTOR_NOT_OFFERED_REASON } from '@/lib/connectors/availability-copy';
import { GOOGLE_OAUTH_SCOPE } from '@/lib/connectors/registry';

/**
 * Connections settings over explicit state: Google connected, YouTube ready
 * to connect, Spotify not offered because its server setup is missing. The
 * real ConnectorsClient renders it; nothing here reads a credential.
 */
export const CONNECTORS_FIXTURE_STATE = {
  gmail: {
    status: 'connected',
    accountLabel: 'artist@example.com',
    scopes: [GOOGLE_OAUTH_SCOPE.gmailReadonly],
    lastSyncAt: '2026-11-28T18:30:00.000Z',
  },
  google_calendar: {
    status: 'connected',
    accountLabel: 'artist@example.com',
    scopes: [GOOGLE_OAUTH_SCOPE.calendarEventsReadonly],
    lastSyncAt: '2026-11-28T18:30:00.000Z',
  },
  youtube: { status: 'not_connected' },
  spotify: {
    status: 'not_connected',
    available: false,
    unavailableReason: CONNECTOR_NOT_OFFERED_REASON,
  },
} as const;

export function ConnectorsRenderFixture() {
  return (
    <main
      data-testid='connectors-render-fixture'
      className='min-h-screen bg-base p-4 text-primary-token'
    >
      <Suspense fallback={null}>
        <ConnectorsClient
          connectors={CONNECTORS_FIXTURE_STATE}
          creatorProfileId='fixture-profile'
          isDev={false}
        />
      </Suspense>
    </main>
  );
}
