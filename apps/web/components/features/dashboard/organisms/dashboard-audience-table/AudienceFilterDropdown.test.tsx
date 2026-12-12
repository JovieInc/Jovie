import { TooltipProvider } from '@jovie/ui';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AudienceFilterDropdown } from './AudienceFilterDropdown';
import { type AudienceFilters, DEFAULT_AUDIENCE_FILTERS } from './types';

function renderDropdown(filters: AudienceFilters, dir?: 'rtl') {
  const onFiltersChange = vi.fn();
  const view = render(
    <TooltipProvider>
      <div dir={dir}>
        <AudienceFilterDropdown
          filters={filters}
          onFiltersChange={onFiltersChange}
        />
      </div>
    </TooltipProvider>
  );
  return { ...view, onFiltersChange };
}

async function openSegments(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Filter' }));
  await user.click(await screen.findByRole('button', { name: /Segments/ }));
}

describe('AudienceFilterDropdown certificate', () => {
  it('adds a segment to the current filters', async () => {
    const user = userEvent.setup();
    const { container, onFiltersChange } = renderDropdown({ segments: [] });
    await expectNoA11yViolations(container);

    await openSegments(user);
    const item = await screen.findByRole('checkbox', {
      name: /High Intent/,
    });
    item.focus();
    await user.keyboard('{Enter}');

    expect(onFiltersChange).toHaveBeenCalledWith({ segments: ['highIntent'] });
  });

  it('removes an already selected segment', async () => {
    const user = userEvent.setup();
    const { onFiltersChange } = renderDropdown({
      segments: ['highIntent', 'returning'],
    });

    expect(screen.getByRole('button', { name: 'Filter' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await openSegments(user);
    const item = await screen.findByRole('checkbox', {
      name: /High Intent/,
    });
    item.focus();
    await user.keyboard('{Enter}');
    expect(onFiltersChange).toHaveBeenLastCalledWith({
      segments: ['returning'],
    });
  });

  it('clears every segment from the open menu', async () => {
    const user = userEvent.setup();
    const { container, onFiltersChange } = renderDropdown({
      segments: ['alertsOn', 'touringCity'],
    });

    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await user.click(
      await screen.findByRole('button', { name: /Clear All Filters/ })
    );

    expect(onFiltersChange).toHaveBeenCalledWith({ segments: [] });
    await expectNoA11yViolations(container);
  });

  it('renders the trigger inside an RTL document', async () => {
    const { container } = renderDropdown({ segments: ['frequent'] }, 'rtl');
    expect(screen.getByRole('button', { name: 'Filter' })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

it('preserves real Audience segment checks across search, back and reopen', async () => {
  const user = userEvent.setup();
  function AudienceFixture() {
    const [filters, setFilters] = useState<AudienceFilters>(
      DEFAULT_AUDIENCE_FILTERS
    );
    return (
      <TooltipProvider>
        <AudienceFilterDropdown
          filters={filters}
          onFiltersChange={setFilters}
        />
      </TooltipProvider>
    );
  }

  render(<AudienceFixture />);
  const trigger = screen.getByRole('button', { name: 'Filter' });
  await user.click(trigger);
  const dialog = within(
    screen.getByRole('dialog', { name: 'Filter Audience' })
  );
  await user.click(dialog.getByRole('button', { name: 'Segments' }));
  const search = dialog.getByRole('textbox', { name: 'Search segments...' });
  expect(search).toHaveFocus();
  await user.type(search, 'return');
  await user.keyboard('{ArrowDown}');
  const returning = dialog.getByRole('checkbox', { name: 'Returning' });
  expect(returning).toHaveFocus();
  await user.keyboard(' ');
  expect(returning).toBeChecked();
  await user.click(dialog.getByRole('button', { name: 'Clear Search' }));
  expect(search).toHaveFocus();
  await user.click(dialog.getByRole('checkbox', { name: 'High Intent' }));
  expect(dialog.getAllByRole('checkbox', { checked: true })).toHaveLength(2);
  await user.click(dialog.getByRole('button', { name: 'Back' }));
  expect(dialog.getByRole('button', { name: /^Segments/ })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(dialog.getByRole('checkbox', { name: 'Returning' })).toBeChecked();
  expect(dialog.getByRole('checkbox', { name: 'High Intent' })).toBeChecked();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.click(trigger);
  await user.click(screen.getByRole('button', { name: 'Clear All Filters' }));
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveAttribute('aria-pressed', 'false');
});
