'use client';

import '@/styles/system-b-app.css';
import {
  MetadataAgentPanel,
  type MetadataAgentPanelData,
} from '@/components/features/dashboard/release-tasks/MetadataAgentPanel';

/**
 * A prepared package with one missing field: the panel's populated state
 * when submission storage is on (signed-in audit DE-01). With storage off the
 * panel renders nothing, so there is no unavailable state to capture.
 * Presentation only: initialData skips every request.
 */
export const METADATA_AGENT_FIXTURE_DATA: MetadataAgentPanelData = {
  providers: [
    {
      id: 'xperi_allmusic_email',
      displayName: 'Xperi / AllMusic',
      transport: 'email',
      requiredInputs: [],
      launchReady: true,
    },
  ],
  requests: [
    {
      id: 'fixture-request',
      providerId: 'xperi_allmusic_email',
      status: 'awaiting_approval',
      createdAt: '2026-11-20T15:00:00.000Z',
      approvedAt: null,
      sentAt: null,
      latestSnapshotAt: null,
      providerMessageId: null,
      lastError: null,
      missingFields: [{ field: 'label_name', reason: 'Add the label name.' }],
      issues: [],
      targets: [],
    },
  ],
};

export function MetadataAgentRenderFixture() {
  return (
    <div
      data-testid='metadata-agent-render-fixture'
      className='min-h-screen bg-base p-4 text-primary-token'
    >
      <MetadataAgentPanel
        profileId='fixture-profile'
        releaseId='fixture-release'
        releaseTitle='Take Me Over'
        initialData={METADATA_AGENT_FIXTURE_DATA}
      />
    </div>
  );
}
