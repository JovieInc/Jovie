// JOV-17012: count/date copy uses shared date-formatting helpers.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TableIssueSummary } from './TableIssueSummary';

describe('TableIssueSummary', () => {
  it('opens the full issue list by keyboard without selecting the parent row', async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(
      <table>
        <tbody>
          <tr onClick={onRowClick}>
            <td>
              <TableIssueSummary
                issues={[
                  { label: 'No artwork' },
                  { label: 'No providers' },
                  { label: 'A long issue that must remain available' },
                ]}
              />
            </td>
          </tr>
        </tbody>
      </table>
    );
    const trigger = screen.getByRole('button', { name: 'View 3 issues' });
    expect(screen.queryByText('No artwork')).toBeNull();
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByText('No artwork')).toBeVisible();
    // Issue rows must render with the WCAG-AA error text token
    // (text-error-text), not the raw accent red — 4.37:1 fails AA on the
    // elevated dark popover surface.
    expect(screen.getByText('No artwork').closest('li')).toHaveClass(
      'text-error-text'
    );
    expect(
      screen.getByText('A long issue that must remain available')
    ).toBeVisible();
    expect(onRowClick).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
  });
  it('uses singular issue grammar for a single issue', () => {
    render(<TableIssueSummary issues={[{ label: 'Missing artwork' }]} />);
    expect(
      screen.getByRole('button', { name: 'View 1 issue' })
    ).toHaveTextContent('1 issue');
  });

  it('renders no action when there are no issues', () => {
    render(<TableIssueSummary issues={[]} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
