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
  readiness: 'unverified',
  presence: 'active',
  lastAt: '2026-12-01T00:00:00.000Z',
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
  it('keeps observed activity separate from unverified readiness and session edits', () => {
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
        /Session only. Edits last until you leave or reload this page/i
      )
    ).toBeVisible();
    expect(screen.getByText(/Readiness is unverified/i)).toBeVisible();
    expect(screen.getByText('Active', { exact: true })).toBeVisible();
    expect(screen.getByText('Unverified', { exact: true })).toBeVisible();
    expect(screen.getByText('2026-12-01 00:00 UTC')).toHaveAttribute(
      'datetime',
      row.lastAt
    );
    expect(screen.queryByText(/^(Ready|Live|Degraded|3 gaps)$/)).toBeNull();

    fireEvent.change(screen.getByTestId('fleet-agent-display-name'), {
      target: { value: 'Summer (local)' },
    });
    expect(onDisplayNameChange).toHaveBeenCalledWith('Summer (local)');
  });

  it('labels missing activity as unknown without inventing a readiness verdict', () => {
    render(
      <FleetAgentRail
        row={{ ...row, presence: null, lastAt: null }}
        displayName='Summer'
        onDisplayNameChange={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('Unknown', { exact: true })).toBeVisible();
    expect(screen.getByText('Unverified', { exact: true })).toBeVisible();
    expect(screen.queryByText(/Last message:/)).toBeNull();
    expect(screen.queryByText('No gaps on record.')).toBeNull();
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
