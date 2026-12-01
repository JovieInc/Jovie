'use client';

import '@/styles/system-b-app.css';
import { OvieFleetAgentsWorkspace } from '@/components/features/admin/fleet-agents/OvieFleetAgentsWorkspace';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { fleetAgentRowsFromRoster } from '@/lib/ovie/fleet-agents';

/** Supplemental roster presentation; no room read or inspector certification. */
export function FleetAgentsRenderFixture() {
  const rows = fleetAgentRowsFromRoster();
  return (
    <RightPanelProvider>
      <div
        data-testid='fleet-agents-render-fixture'
        className='flex h-screen min-h-0 flex-col bg-(--app-shell-content-canvas) text-primary-token'
      >
        <OvieFleetAgentsWorkspace rows={rows} />
      </div>
    </RightPanelProvider>
  );
}
