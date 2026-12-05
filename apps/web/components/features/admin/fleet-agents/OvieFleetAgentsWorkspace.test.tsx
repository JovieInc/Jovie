import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import { fleetAgentRowsFromRoster } from '@/lib/ovie/fleet-agents';
import { OvieFleetAgentsWorkspace } from './OvieFleetAgentsWorkspace';

function RegisteredPanel() {
  return useRightPanel();
}

function renderWorkspace(children: ReactNode) {
  return render(
    <RightPanelProvider>
      {children}
      <RegisteredPanel />
    </RightPanelProvider>
  );
}

describe('OvieFleetAgentsWorkspace', () => {
  it('renders real table cells without inventing readiness or observed activity', async () => {
    const rows = fleetAgentRowsFromRoster().slice(0, 3);
    renderWorkspace(<OvieFleetAgentsWorkspace rows={rows} />);

    await screen.findByTestId('fleet-agent-display-name');
    const roster = await screen.findByRole('table');
    const table = within(roster);
    expect(screen.getByTestId('ovie-fleet-agents-table')).toBeVisible();
    expect(roster).toBeVisible();
    expect(table.getAllByText('Unverified', { exact: true })).toHaveLength(3);
    expect(table.getAllByText('Unknown', { exact: true })).toHaveLength(3);
    expect(screen.queryByText(/^(Ready|Live|Degraded|3 gaps)$/)).toBeNull();
  });

  it('loads the selected inspector and preserves session edits between rows', async () => {
    const rows = fleetAgentRowsFromRoster().slice(0, 2);
    renderWorkspace(<OvieFleetAgentsWorkspace rows={rows} />);

    const input = await screen.findByTestId('fleet-agent-display-name');
    const table = within(await screen.findByRole('table'));
    expect(input).toHaveValue(rows[0]!.defaultDisplayName);
    fireEvent.change(input, { target: { value: 'Session name' } });
    expect(table.getByText('Session name')).toBeVisible();
    fireEvent.click(screen.getByTestId(`fleet-agent-row-${rows[1]!.id}`));
    await waitFor(() =>
      expect(screen.getByTestId('fleet-agent-display-name')).toHaveValue(
        rows[1]!.defaultDisplayName
      )
    );
    fireEvent.click(screen.getByTestId(`fleet-agent-row-${rows[0]!.id}`));
    await waitFor(() =>
      expect(screen.getByTestId('fleet-agent-display-name')).toHaveValue(
        'Session name'
      )
    );
  });

  it('exposes a failed-source retry without confusing it with an empty room', async () => {
    renderWorkspace(
      <OvieFleetAgentsWorkspace
        rows={fleetAgentRowsFromRoster().slice(0, 1)}
        sourceStatus='unavailable'
        observedAt={null}
      />
    );
    await screen.findByTestId('fleet-agent-display-name');
    expect(screen.getByTestId('fleet-agent-observation')).toHaveAttribute(
      'data-source-status',
      'unavailable'
    );
    expect(screen.queryByText('Not seen', { exact: true })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(useRouter().refresh).toHaveBeenCalledOnce();
  });
});
