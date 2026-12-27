import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

function Menu({ children }: { readonly children: ReactNode }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger>Sort</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup value='newest'>
          {children}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

describe('ToolbarMenuPrimitives certificate', () => {
  it('calls onSelect when a choice row is picked and closes the menu', async () => {
    const user = userEvent.setup();
    const onNewest = vi.fn();
    const onOldest = vi.fn();
    render(
      <Menu>
        <DropdownMenuRadioItem value='newest' onSelect={onNewest}>
          <span className='truncate'>Newest first</span>
        </DropdownMenuRadioItem>
        <DropdownMenuRadioItem value='oldest' onSelect={onOldest}>
          <span className='truncate'>Oldest first</span>
        </DropdownMenuRadioItem>
      </Menu>
    );
    await user.click(screen.getByRole('button', { name: 'Sort' }));
    expect(
      screen.getByRole('menuitemradio', { name: 'Newest first' })
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('menuitemradio', { name: 'Oldest first' })
    ).toHaveAttribute('aria-checked', 'false');
    await expectNoA11yViolations(screen.getByRole('menu'));
    await user.click(
      screen.getByRole('menuitemradio', { name: 'Oldest first' })
    );
    expect(onOldest).toHaveBeenCalledTimes(1);
    expect(onNewest).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('selects a row from the keyboard', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Menu>
        <DropdownMenuRadioItem value='oldest' onSelect={onSelect}>
          <span className='truncate'>Newest first</span>
        </DropdownMenuRadioItem>
      </Menu>
    );
    await user.click(screen.getByRole('button', { name: 'Sort' }));
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('never calls onSelect for a disabled row', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <Menu>
        <DropdownMenuRadioItem value='oldest' disabled onSelect={onSelect}>
          <span className='truncate'>Most played</span>
        </DropdownMenuRadioItem>
      </Menu>
    );
    await user.click(screen.getByRole('button', { name: 'Sort' }));
    await user.click(
      screen.getByRole('menuitemradio', { name: 'Most played' })
    );
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('keeps long and RTL rows axe-clean with the trailing check', async () => {
    const user = userEvent.setup();
    const long =
      'Sort by the most recently released single, EP or album across every connected artist profile';
    render(
      <div dir='rtl' lang='ar'>
        <Menu>
          <DropdownMenuRadioItem value='newest' onSelect={vi.fn()}>
            <span className='truncate'>{long}</span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value='oldest' onSelect={vi.fn()}>
            <span className='truncate'>الأحدث أولاً</span>
            <span>12</span>
          </DropdownMenuRadioItem>
        </Menu>
      </div>
    );
    await user.click(screen.getByRole('button', { name: 'Sort' }));
    const longRow = screen.getByRole('menuitemradio', { name: long });
    expect(longRow.querySelector('.truncate')).toHaveTextContent(long);
    expect(longRow.querySelector('svg')).toBeTruthy();
    expect(
      screen.getByRole('menuitemradio', { name: /الأحدث أولاً/ })
    ).toHaveTextContent('12');
    await expectNoA11yViolations(screen.getByRole('menu'));
  });
});
