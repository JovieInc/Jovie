import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { CommonDropdown } from './common-dropdown';
import type { CommonDropdownItem } from './common-dropdown-types';

it('browses nested actions until a search query is entered', async () => {
  const user = userEvent.setup();
  const items: CommonDropdownItem[] = [
    {
      type: 'submenu',
      id: 'copy',
      label: 'Copy',
      items: [
        {
          type: 'submenu',
          id: 'tracked-link',
          label: 'Tracked Link',
          items: [
            {
              type: 'action',
              id: 'instagram-story',
              label: 'Instagram Story',
              onClick: vi.fn(),
            },
          ],
        },
      ],
    },
    { type: 'separator', id: 'separator-archive' },
    {
      type: 'action',
      id: 'archive',
      label: 'Archive',
      variant: 'destructive',
      onClick: vi.fn(),
    },
  ];

  render(
    <CommonDropdown items={items} open searchable searchMode='recursive' />
  );

  const copy = screen.getByRole('menuitem', { name: 'Copy' });
  expect(copy).toHaveAttribute('aria-haspopup', 'menu');
  expect(screen.queryByText(/Instagram Story/)).not.toBeInTheDocument();
  expect(screen.getByRole('separator').nextElementSibling).toBe(
    screen.getByRole('menuitem', { name: 'Archive' })
  );

  const search = screen.getByPlaceholderText('Search...');
  await waitFor(() => expect(search).toHaveFocus());
  copy.focus();
  await user.keyboard('{ArrowRight}');
  const trackedLink = await screen.findByRole('menuitem', {
    name: 'Tracked Link',
  });
  trackedLink.focus();
  await user.keyboard('{ArrowRight}');
  await screen.findByRole('menuitem', { name: 'Instagram Story' });
  await user.keyboard('{ArrowLeft}{ArrowLeft}');

  await user.type(search, 'instagram');
  expect(
    screen.getByRole('menuitem', {
      name: 'Copy › Tracked Link › Instagram Story',
    })
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('menuitem', { name: 'Archive' })
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(screen.getByRole('menuitem', { name: 'Copy' })).toBeInTheDocument();
  expect(screen.queryByText(/Instagram Story/)).not.toBeInTheDocument();
});
