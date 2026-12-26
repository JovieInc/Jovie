import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AudienceTableLoadingShell } from './AudienceTableLoadingShell';

describe('AudienceTableLoadingShell', () => {
  it('announces itself as a busy Audience region', () => {
    render(<AudienceTableLoadingShell />);
    const shell = screen.getByTestId('dashboard-audience-loading');
    expect(shell).toHaveAttribute('aria-busy', 'true');
    expect(shell).toHaveAttribute('aria-label', 'Loading Audience');
    const toolbar = within(shell).getByTestId('audience-table-toolbar');
    expect(within(toolbar).getAllByRole('tab')).toHaveLength(3);
    expect(
      within(toolbar).getByRole('tab', { name: 'Audience' })
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the skeleton table header columns named for assistive tech', () => {
    render(<AudienceTableLoadingShell />);
    const headers = screen.getAllByRole('columnheader');
    expect(headers.length).toBeGreaterThan(0);
    for (const header of headers) {
      expect(header.textContent?.trim().length).toBeGreaterThan(0);
    }
  });

  it('stays inert while loading: a click on the shell changes nothing', async () => {
    const user = userEvent.setup();
    const { container } = render(<AudienceTableLoadingShell />);
    const shell = screen.getByTestId('dashboard-audience-loading');
    await user.click(shell);
    expect(shell).toHaveAttribute('aria-busy', 'true');
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations in a right-to-left page', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <AudienceTableLoadingShell />
      </div>
    );
    await expectNoA11yViolations(container);
  });

  it('matches the 40px primary rows during loading', () => {
    const { container } = render(<AudienceTableLoadingShell />);
    const table = container.querySelector('table');
    expect(table).toHaveAttribute('data-table-row-mode', 'compact');
    expect(table?.style.getPropertyValue('--table-row-height')).toBe('40px');
    const rows = table?.querySelectorAll('tbody tr') ?? [];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row).toHaveClass('system-b-table-row-height');
      expect(row).toHaveStyle({ height: '40px' });
    }
  });
});
