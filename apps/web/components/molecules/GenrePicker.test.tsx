import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  cloneElement,
  isValidElement,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

let popoverOpen = false;
let popoverOnOpenChange: ((open: boolean) => void) | undefined;

vi.mock('@jovie/ui', async importOriginal => {
  const actual = await importOriginal<typeof import('@jovie/ui')>();
  return {
    ...actual,
    Popover: ({
      children,
      open,
      onOpenChange,
    }: {
      children: ReactNode;
      open?: boolean;
      onOpenChange?: (open: boolean) => void;
    }) => {
      popoverOpen = open ?? false;
      popoverOnOpenChange = onOpenChange;
      return <div data-testid='popover-root'>{children}</div>;
    },
    PopoverTrigger: ({
      children,
      asChild,
    }: {
      children: ReactNode;
      asChild?: boolean;
    }) => {
      const open = () => popoverOnOpenChange?.(!popoverOpen);
      if (asChild && isValidElement(children)) {
        const child = children as ReactElement<{
          onClick?: (event: MouseEvent) => void;
        }>;
        return cloneElement(child, {
          'data-testid': 'popover-trigger',
          onClick: (event: MouseEvent) => {
            child.props.onClick?.(event);
            open();
          },
        } as never);
      }
      return (
        <button data-testid='popover-trigger' type='button' onClick={open}>
          {children}
        </button>
      );
    },
    PopoverContent: ({
      children,
      size,
    }: {
      children: ReactNode;
      [key: string]: unknown;
    }) =>
      popoverOpen ? (
        <div data-testid='popover-content' data-size={String(size)}>
          {children}
        </div>
      ) : null,
  };
});

import { GenrePicker } from './GenrePicker';

function renderPicker(
  props: Partial<React.ComponentProps<typeof GenrePicker>> = {}
) {
  const defaultProps = {
    selected: [] as string[],
    onChange: vi.fn(),
    trigger: <button type='button'>Edit genres</button>,
    ...props,
  };
  return {
    ...render(<GenrePicker {...defaultProps} />),
    onChange: defaultProps.onChange,
  };
}

describe('GenrePicker', () => {
  it('has no axe violations when closed and open', async () => {
    const user = userEvent.setup();
    const { container } = renderPicker();
    await expectNoA11yViolations(container);
    await user.click(screen.getByText('Edit genres'));
    expect(screen.getByTestId('popover-content')).toHaveAttribute(
      'data-size',
      'undefined'
    );
    await expectNoA11yViolations(container);
  });

  it('has no axe violations in an RTL overflow frame', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <div dir='rtl' className='w-56'>
        <GenrePicker
          selected={['pop']}
          onChange={vi.fn()}
          trigger={<button type='button'>اختيار</button>}
        />
      </div>
    );
    await user.click(screen.getByText('اختيار'));
    await expectNoA11yViolations(container);
  });

  it('keeps typed search across parent rerender and Escape', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <GenrePicker
        selected={[]}
        onChange={onChange}
        trigger={<button type='button'>Edit genres</button>}
      />
    );
    await user.click(screen.getByText('Edit genres'));
    const input = screen.getByPlaceholderText('Search genres…');
    // The rounded container draws the focus ring, never the bare input.
    expect(input.closest('[data-component="composite-field"]')).not.toBeNull();
    await user.type(input, 'jazz');
    expect(input).toHaveValue('jazz');
    expect(input).toHaveFocus();
    rerender(
      <GenrePicker
        selected={[]}
        onChange={onChange}
        trigger={<button type='button'>Edit genres</button>}
      />
    );
    expect(screen.getByPlaceholderText('Search genres…')).toHaveValue('jazz');
    expect(screen.getByPlaceholderText('Search genres…')).toHaveFocus();
    await user.keyboard('{Escape}');
    // Escape blurs; value must still match until the popover close clears it.
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses PlainButton options and HostDrawnInput search', async () => {
    const user = userEvent.setup();
    renderPicker();
    await user.click(screen.getByText('Edit genres'));
    const search = screen.getByPlaceholderText('Search genres…');
    expect(search.getAttribute('data-host-drawn')).toBe('');
    expect(search.parentElement).toHaveClass('px-2.5', 'gap-2');
    expect(search.previousElementSibling).toHaveClass('size-4');
    const option = screen.getAllByTestId('genre-picker-option')[0];
    expect(option?.getAttribute('data-slot')).toBe('plain-button');
  });
});
