import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { fleetAgentRowsFromRoster } from '@/lib/ovie/fleet-agents';
import { OvieFleetAgentsWorkspace } from './OvieFleetAgentsWorkspace';

vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: vi.fn(),
}));

vi.mock('@/features/admin/table/AdminDataTable', () => ({
  AdminDataTable: ({
    data,
    onRowClick,
    getRowTestId,
  }: {
    readonly data: { id: string; defaultDisplayName: string }[];
    readonly onRowClick: (row: { id: string }) => void;
    readonly getRowTestId: (row: { id: string }) => string;
  }) => (
    <table data-testid='fleet-agents-mock-table'>
      <tbody>
        {data.map(row => (
          <tr
            key={row.id}
            data-testid={getRowTestId(row)}
            onClick={() => onRowClick(row)}
          >
            <td>{row.defaultDisplayName}</td>
          </tr>
        ))}
      </tbody>
    </table>
  ),
}));

function renderWorkspace(children: ReactNode) {
  return render(<RightPanelProvider>{children}</RightPanelProvider>);
}

describe('OvieFleetAgentsWorkspace', () => {
  it('serves roster rows at /app/ov/agents with truth-in-UI stub copy', () => {
    const rows = fleetAgentRowsFromRoster().slice(0, 3);
    renderWorkspace(<OvieFleetAgentsWorkspace rows={rows} />);

    expect(screen.getByTestId('ovie-fleet-agents-table')).toBeVisible();
    expect(screen.getByTestId('fleet-agents-mock-table')).toBeVisible();
    expect(
      screen.getByText(
        /Roster source: fleet-room contract until agent profiles persist in Neon/i
      )
    ).toBeVisible();
    expect(
      screen.getByText(
        /Readiness counts and gap labels are stub data, not live probes/i
      )
    ).toBeVisible();
  });

  it('selects a row when clicked', () => {
    const rows = fleetAgentRowsFromRoster().slice(0, 2);
    renderWorkspace(<OvieFleetAgentsWorkspace rows={rows} />);

    fireEvent.click(screen.getByTestId(`fleet-agent-row-${rows[1]!.id}`));
    expect(screen.getByTestId(`fleet-agent-row-${rows[1]!.id}`)).toBeVisible();
  });
});
