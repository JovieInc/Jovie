import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { DisplayDropdown } from './LibraryViewControls';

it('offers sorting and view selection from the same compact trigger', async () => {
  const user = userEvent.setup();
  const onSort = vi.fn();
  const onView = vi.fn();
  const onColumns = vi.fn();
  render(
    <TooltipProvider>
      <DisplayDropdown
        sortLabels={{
          releaseDate: 'Date',
          title: 'Title',
          status: 'Status',
          providers: 'Providers',
        }}
        sort='releaseDate'
        onSort={onSort}
        columns={{ expanded: false, onChange: onColumns }}
        compactView={{ view: 'table', onView }}
      />
    </TooltipProvider>
  );
  const trigger = screen.getByRole('button', { name: 'Display' });
  await user.click(trigger);
  expect(await screen.findByText('Sort By')).toBeVisible();
  await user.click(await screen.findByRole('menuitem', { name: 'Title' }));
  expect(onSort).toHaveBeenCalledWith('title');
  expect(onView).not.toHaveBeenCalled();
  await user.click(trigger);
  await user.click(await screen.findByRole('menuitem', { name: 'Grid View' }));
  expect(onView).toHaveBeenCalledWith('grid');
  expect(onSort).toHaveBeenCalledTimes(1);

  trigger.focus();
  await user.keyboard('{Enter}');
  expect(await screen.findByText('View')).toBeVisible();
  const views = await screen.findAllByRole('menuitem', { name: / View$/ });
  expect(views.map(item => item.textContent)).toEqual([
    'Grid View',
    'List View',
    'Table View',
  ]);
  expect(views.filter(item => item.dataset.selected === 'true')).toEqual([
    views[2],
  ]);
  await user.keyboard('{End}{ArrowUp}');
  expect(views[1]).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onView).toHaveBeenLastCalledWith('list');
  await user.click(trigger);
  const columns = await screen.findByRole('menuitem', {
    name: 'More Columns',
  });
  expect(columns).not.toHaveAttribute('data-selected', 'true');
  await user.click(columns);
  expect(onColumns).toHaveBeenCalledWith(true);
  expect(onSort).toHaveBeenCalledTimes(1);
});
