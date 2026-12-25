import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { SortDropdown } from './LibraryViewControls';

it('offers sorting and view selection from the same compact trigger', async () => {
  const user = userEvent.setup();
  const onSort = vi.fn();
  const onView = vi.fn();
  render(
    <TooltipProvider>
      <SortDropdown
        sortLabels={{
          releaseDate: 'Date',
          title: 'Title',
          status: 'Status',
          providers: 'Providers',
        }}
        sort='releaseDate'
        onSort={onSort}
        compactView={{ view: 'table', onView }}
      />
    </TooltipProvider>
  );
  const trigger = screen.getByRole('button', { name: 'Sort and View' });
  await user.click(trigger);
  await user.click(await screen.findByRole('menuitem', { name: 'Title' }));
  expect(onSort).toHaveBeenCalledWith('title');
  expect(onView).not.toHaveBeenCalled();
  await user.click(trigger);
  await user.click(await screen.findByRole('menuitem', { name: 'Grid View' }));
  expect(onView).toHaveBeenCalledWith('grid');
  expect(onSort).toHaveBeenCalledTimes(1);
});
