'use client';

import '@/styles/system-b-app.css';
import { RoomClient } from '@/app/app/(shell)/admin/room/RoomClient';
import { fleetRoomFixtureView } from '@/components/features/agent-room/fixtures';

const view = fleetRoomFixtureView();

export function FleetRoomRenderFixture() {
  return (
    <div
      className='flex h-dvh flex-col bg-base p-4 text-primary-token'
      data-testid='fleet-room-render-fixture'
    >
      <RoomClient
        view={view}
        composer={{
          agents: [{ id: 'elsa', name: 'Elsa', threadRef: 'JOV-12296' }],
          action: async () => ({
            status: 'sent',
            message: 'Fixture message recorded.',
          }),
        }}
      />
    </div>
  );
}
