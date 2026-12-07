import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AgentRoom } from './AgentRoom';
import { FLEET_ROOM_FIXTURE_EVENTS, fleetRoomFixtureView } from './fixtures';

describe('AgentRoom certificate', () => {
  it('keeps the grid and selected detail axe-clean', async () => {
    const user = userEvent.setup();
    const { container } = render(<AgentRoom view={fleetRoomFixtureView()} />);
    await expectNoA11yViolations(container);

    await user.click(screen.getByTestId('room-row-linear-comment:f79d0e91'));
    const detail = within(screen.getByRole('region', { name: 'Room Detail' }));
    expect(detail.getByText('Failed')).toBeInTheDocument();
    const link = detail.getByRole('link', { name: 'JOV-12296' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
    await expectNoA11yViolations(container);
  });

  it('announces a failed activity read while keeping the roster reachable', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AgentRoom
        view={fleetRoomFixtureView([])}
        unavailableReason='Activity could not be read just now.'
      />
    );

    expect(
      screen.getByText('Activity could not be read just now.')
    ).toHaveAttribute('role', 'status');
    expect(
      screen.queryByText('No fleet messages yet.')
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Roster' }));
    expect(screen.getByTestId('room-row-summer')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('announces an empty room', async () => {
    const { container } = render(<AgentRoom view={fleetRoomFixtureView([])} />);
    expect(screen.getByText('No fleet messages yet.')).toHaveAttribute(
      'role',
      'status'
    );
    await expectNoA11yViolations(container);
  });

  it('opens a legacy excerpt with no thread URL in a right-to-left document', async () => {
    const user = userEvent.setup();
    const event = {
      ...FLEET_ROOM_FIXTURE_EVENTS[1],
      excerpt: 'A legacy excerpt used as the message detail.',
      thread: { ref: 'JOV-1', title: null, url: null },
    };
    const { container } = render(
      <div dir='rtl'>
        <AgentRoom view={fleetRoomFixtureView([event])} />
      </div>
    );

    await user.click(screen.getByTestId(`room-row-${event.id}`));
    const detail = within(screen.getByRole('region', { name: 'Room Detail' }));
    expect(detail.getByText(event.excerpt)).toBeInTheDocument();
    expect(detail.queryByRole('link')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
