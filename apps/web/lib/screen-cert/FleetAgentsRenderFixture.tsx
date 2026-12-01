'use client';

import '@/styles/system-b-app.css';
import { OvieFleetAgentsWorkspace } from '@/components/features/admin/fleet-agents/OvieFleetAgentsWorkspace';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { fleetAgentRowsFromRoster } from '@/lib/ovie/fleet-agents';

/** Presentation-only fleet Agents workspace for PR visual capture (JOV-5459). */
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
