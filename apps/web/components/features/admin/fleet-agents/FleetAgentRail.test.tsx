import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FleetAgentTableRow } from '@/lib/ovie/fleet-agents';
import { FleetAgentRail } from './FleetAgentRail';

const row: FleetAgentTableRow = {
  id: 'summer',
  fleetId: 'summer',
  role: 'Company governor',
  kind: 'agent',
  defaultDisplayName: 'Summer',
  status: 'degraded',
  readinessSummary: '3 gaps',
  readinessGaps: ['Gbrain', 'Company context', 'Registry'],
  presence: 'active',
};

vi.mock('@/features/admin/layout/AdminDetailRail', () => ({
  AdminDetailRail: ({
    children,
    isOpen,
    title,
  }: {
    readonly children: React.ReactNode;
    readonly isOpen: boolean;
    readonly title: string;
  }) =>
    isOpen ? (
      <section aria-label={title} data-testid='fleet-agent-rail'>
        {children}
      </section>
    ) : null,
}));

describe('FleetAgentRail', () => {
  it('labels local display names and stub readiness gaps', () => {
    const onDisplayNameChange = vi.fn();
    render(
      <FleetAgentRail
        row={row}
        displayName='Summer'
        onDisplayNameChange={onDisplayNameChange}
        onClose={vi.fn()}
      />
    );

    expect(
      screen.getByText(
        /Saves locally for now; persistence lands with fleet agent profiles/i
      )
    ).toBeVisible();
    expect(
      screen.getByText(/Stub gate labels only; not a live readiness verdict/i)
    ).toBeVisible();
    expect(screen.getAllByText('Pending verification').length).toBe(
      row.readinessGaps.length
    );

    fireEvent.change(screen.getByTestId('fleet-agent-display-name'), {
      target: { value: 'Summer (local)' },
    });
    expect(onDisplayNameChange).toHaveBeenCalledWith('Summer (local)');
  });

  it('renders closed when no row is selected', () => {
    render(
      <FleetAgentRail
        row={null}
        displayName=''
        onDisplayNameChange={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByTestId('fleet-agent-rail')).not.toBeInTheDocument();
  });
});
