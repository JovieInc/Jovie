import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AudienceMember } from '@/types';
import { AudienceAlertsCell } from './AudienceAlertsCell';

function memberWithAlerts(): AudienceMember {
  return {
    id: 'member-1',
    hasActiveAlerts: true,
    activeAlertChannels: ['sms', 'email'],
  } as unknown as AudienceMember;
}

describe('AudienceAlertsCell', () => {
  it('opens the complete alert stack with the keyboard', async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    const onRowKeyDown = vi.fn();
    render(
      <table>
        <tbody>
          <tr onClick={onRowClick} onKeyDown={onRowKeyDown}>
            <td>
              <AudienceAlertsCell
                member={{
                  ...memberWithAlerts(),
                  activeAlertChannels: ['sms', 'email', 'push'],
                }}
              />
            </td>
          </tr>
        </tbody>
      </table>
    );

    const stack = screen.getByRole('group', {
      name: 'Alerts on: SMS, Email, Web push',
    });
    expect(stack).toHaveAttribute('data-muted', 'true');

    await user.tab();
    const overflow = within(stack).getByRole('button', { name: 'Show 1 more' });
    expect(overflow).toHaveFocus();
    await user.keyboard('{Enter}');

    const list = await screen.findByRole('list', { name: 'All items' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual(['SMS', 'Email', 'Web push']);
    await user.keyboard('{Escape}');
    expect(overflow).toHaveFocus();
    expect(onRowClick).not.toHaveBeenCalled();
    expect(onRowKeyDown).not.toHaveBeenCalled();
  });

  it('stays visually silent when alerts are inactive', () => {
    render(
      <AudienceAlertsCell
        member={
          { id: 'm-2', hasActiveAlerts: false } as unknown as AudienceMember
        }
      />
    );

    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.getByText('No alerts')).toHaveClass('sr-only');
  });
});
