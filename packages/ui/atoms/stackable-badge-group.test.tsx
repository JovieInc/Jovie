import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test-utils/a11y';

import {
  StackableBadgeGroup,
  type StackableBadgeItem,
} from './stackable-badge-group';

const ITEMS: readonly StackableBadgeItem[] = [
  { id: 'spotify', label: 'Spotify', icon: <span>Sp</span> },
  { id: 'apple', label: 'Apple Music', icon: <span>Am</span> },
  {
    id: 'deezer',
    label: 'Deezer with a deliberately long label',
    icon: <span>Dz</span>,
  },
  { id: 'youtube', label: 'YouTube', icon: <span>Yt</span>, disabled: true },
];

const entry = (container: HTMLElement, id: string) => {
  const node = container.querySelector<HTMLElement>(
    `[data-stack-entry="${id}"]`
  );
  if (!node) throw new Error(`missing stack entry ${id}`);
  return node;
};

const mouse = { pointerType: 'mouse' } as const;

afterEach(() => {
  vi.useRealTimers();
});

describe('StackableBadgeGroup', () => {
  it('returns null for an empty list', () => {
    const { container } = render(<StackableBadgeGroup items={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('keeps a compact fixed table slot and truncates the active label', () => {
    render(<StackableBadgeGroup items={ITEMS} />);

    const group = screen.getByRole('group');
    expect(group).toHaveClass('h-5', 'w-32', 'overflow-visible');
    expect(group).toHaveAttribute('data-density', 'dense');
    expect(group).toHaveAttribute('data-width', 'compact');
    expect(entry(group, 'apple')).toHaveAttribute(
      'data-overlap',
      'intentional'
    );
    expect(screen.getByText('Am').parentElement).toHaveClass('min-w-3.5');
    expect(screen.getByText(ITEMS[2].label)).toHaveClass(
      'truncate',
      'max-w-24'
    );
  });

  it('keeps the consumer-selected standard slot stable as item counts change', () => {
    const { rerender } = render(
      <StackableBadgeGroup items={ITEMS.slice(0, 1)} width='standard' />
    );

    expect(screen.getByRole('group')).toHaveClass('w-40');
    rerender(<StackableBadgeGroup items={ITEMS} width='standard' />);
    expect(screen.getByRole('group')).toHaveClass('w-40');
  });

  it('hugs its content with the auto width', () => {
    render(<StackableBadgeGroup items={ITEMS} width='auto' />);
    const group = screen.getByRole('group');
    expect(group).not.toHaveClass('w-32');
    expect(group).not.toHaveClass('w-40');
  });

  it('labels the last visible entry at rest and stacks the rest as marks', () => {
    const { container } = render(<StackableBadgeGroup items={ITEMS} />);

    expect(entry(container, 'deezer')).toHaveAttribute('data-expanded', 'true');
    expect(entry(container, 'spotify')).not.toHaveAttribute('data-expanded');
    expect(entry(container, 'apple')).not.toHaveAttribute('data-expanded');
    expect(entry(container, 'apple')).toHaveClass('-ms-1.5');
    expect(entry(container, 'spotify')).not.toHaveClass('-ms-1.5');
  });

  it('slides out the hovered name and tucks the resting one away', () => {
    const { container } = render(<StackableBadgeGroup items={ITEMS} />);

    fireEvent.pointerEnter(entry(container, 'apple'), mouse);
    expect(entry(container, 'apple')).toHaveAttribute('data-expanded', 'true');
    expect(entry(container, 'deezer')).not.toHaveAttribute('data-expanded');

    fireEvent.pointerLeave(screen.getByRole('group'), mouse);
    expect(entry(container, 'deezer')).toHaveAttribute('data-expanded', 'true');
  });

  it('rests muted and restores color on group hover or focus', () => {
    const { container, rerender } = render(
      <StackableBadgeGroup items={ITEMS} />
    );

    const group = screen.getByRole('group');
    expect(group).toHaveClass('group/muted');
    expect(group).toHaveAttribute('data-muted', 'true');
    const mark = entry(container, 'spotify');
    expect(mark).toHaveClass('saturate-30', 'opacity-70');
    expect(mark.lastElementChild).toHaveClass('text-primary-token');
    expect(mark).toHaveClass('group-hover/muted:saturate-100');
    expect(mark).toHaveClass('group-focus-within/muted:saturate-100');

    rerender(<StackableBadgeGroup items={ITEMS} muted={false} />);
    expect(entry(container, 'spotify')).not.toHaveClass('saturate-30');
  });

  it('preserves input order and supports duplicate icons and labels', async () => {
    const user = userEvent.setup();
    const items = [
      ...ITEMS,
      { id: 'apple-duplicate', label: 'Apple Music', icon: <span>Am</span> },
    ];
    render(<StackableBadgeGroup items={items} maxVisible={2} />);

    await user.click(screen.getByRole('button', { name: 'Show 3 more' }));

    const rows = screen.getAllByRole('listitem');
    items.forEach((item, index) => {
      expect(within(rows[index]).getByText(item.label)).toBeInTheDocument();
    });
  });

  it('caps visible entries and shows the exact overflow count', () => {
    render(<StackableBadgeGroup items={ITEMS} maxVisible={2} />);

    const trigger = screen.getByRole('button', { name: 'Show 2 more' });
    expect(trigger).toHaveTextContent('+2');
    expect(trigger).not.toHaveTextContent('more');
    expect(trigger.className).toContain('before:min-w-11');
  });

  it('keeps the overflow control inside the fixed slot height', () => {
    const { rerender } = render(
      <StackableBadgeGroup items={ITEMS} maxVisible={2} />
    );

    const trigger = screen.getByRole('button', { name: 'Show 2 more' });
    expect(trigger).toHaveClass('min-h-0', 'h-5');
    expect(trigger).not.toHaveClass('min-h-7');

    rerender(
      <StackableBadgeGroup items={ITEMS} maxVisible={2} density='standard' />
    );
    expect(trigger).toHaveClass('min-h-0', 'h-6');
  });

  it('does not render a disclosure when every item is visible', () => {
    render(<StackableBadgeGroup items={ITEMS} maxVisible={4} />);
    expect(screen.queryByRole('button', { name: /show .* more/i })).toBeNull();
  });

  it('opens the full list on mouse hover and closes after leaving', () => {
    vi.useFakeTimers();
    render(<StackableBadgeGroup items={ITEMS} maxVisible={1} />);

    const trigger = screen.getByRole('button', { name: 'Show 3 more' });
    fireEvent.pointerEnter(trigger, mouse);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.getByRole('list', { name: 'All items' })).toBeInTheDocument();

    fireEvent.pointerLeave(trigger, mouse);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByRole('list', { name: 'All items' })).toBeNull();
  });

  it('pins a hover-opened list when the trigger is pressed', () => {
    vi.useFakeTimers();
    render(<StackableBadgeGroup items={ITEMS} maxVisible={1} />);

    const trigger = screen.getByRole('button', { name: 'Show 3 more' });
    fireEvent.pointerEnter(trigger, mouse);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    fireEvent.click(trigger);
    fireEvent.pointerLeave(trigger, mouse);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByRole('list', { name: 'All items' })).toBeInTheDocument();
  });

  it('lists every entry inside a fading scroll body', async () => {
    const user = userEvent.setup();
    render(<StackableBadgeGroup items={ITEMS} maxVisible={1} />);

    await user.click(screen.getByRole('button', { name: 'Show 3 more' }));
    const list = screen.getByRole('list', { name: 'All items' });
    expect(
      list.closest('[data-slot="common-dropdown-scroll-body"]')
    ).not.toBeNull();
  });

  it('renders selected and disabled states with shared token classes', () => {
    const { container } = render(
      <StackableBadgeGroup
        items={[
          { id: 'selected', label: 'Selected', selected: true },
          { id: 'disabled', label: 'Disabled', disabled: true },
        ]}
        maxVisible={2}
      />
    );

    expect(entry(container, 'selected')).toHaveClass('ring-1');
    expect(entry(container, 'selected')).toHaveAttribute(
      'data-selected',
      'true'
    );
    expect(entry(container, 'disabled')).toHaveClass('text-tertiary-token');
    expect(entry(container, 'disabled')).toHaveAttribute(
      'data-disabled',
      'true'
    );
  });

  it('falls back to a useful group label when item labels are blank', () => {
    render(<StackableBadgeGroup items={[{ id: 'blank', label: '   ' }]} />);
    expect(screen.getByRole('group', { name: 'Badges' })).toBeInTheDocument();
  });

  it('exposes selected and disabled semantics in the disclosed list', async () => {
    const user = userEvent.setup();
    render(
      <StackableBadgeGroup
        items={[
          { id: 'first', label: 'First' },
          { id: 'selected', label: 'Selected', selected: true },
          { id: 'disabled', label: 'Disabled', disabled: true },
        ]}
        maxVisible={1}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Show 2 more' }));
    const list = screen.getByRole('list', { name: 'All items' });
    expect(within(list).getByText('Selected').closest('li')).toHaveAttribute(
      'aria-current',
      'true'
    );
    expect(within(list).getByText('Disabled').closest('li')).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('opens a keyboard-accessible full list through the overflow control', async () => {
    const user = userEvent.setup();
    render(<StackableBadgeGroup items={ITEMS} maxVisible={1} />);

    const trigger = screen.getByRole('button', { name: 'Show 3 more' });
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(screen.getByRole('list', { name: 'All items' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('list', { name: 'All items' })).toBeNull();
  });
});

describe('StackableBadgeGroup descriptions', () => {
  it('shows each description in the full list, never in the stack', async () => {
    const user = userEvent.setup();
    render(
      <StackableBadgeGroup
        items={ITEMS.map(item => ({ ...item, description: `${item.id} note` }))}
        maxVisible={1}
      />
    );
    expect(screen.queryByText('spotify note')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show 3 more' }));
    const list = screen.getByRole('list', { name: 'All items' });
    expect(within(list).getByText('youtube note')).toBeInTheDocument();
  });
});

describe('StackableBadgeGroup state stories', () => {
  it('uses error tone tokens for failed items', () => {
    const { container } = render(
      <StackableBadgeGroup
        items={[
          { id: 'sync', label: 'Sync failed', tone: 'error' },
          { id: 'spotify', label: 'Spotify' },
        ]}
      />
    );

    expect(screen.getByRole('group', { name: 'Sync failed, Spotify' })).toBe(
      screen.getByRole('group')
    );
    expect(entry(container, 'sync').className).toMatch(/error/);
  });

  it('falls back to dot marks for items without icons', () => {
    const { container } = render(
      <StackableBadgeGroup
        items={[
          { id: 'spotify', label: 'Spotify' },
          { id: 'tidal', label: 'Tidal' },
        ]}
      />
    );

    expect(
      entry(container, 'tidal').querySelector('.rounded-full.bg-current')
    ).not.toBeNull();
  });

  it('overlaps stacked items at the logical start edge for RTL', () => {
    const { container } = render(
      <div dir='rtl'>
        <StackableBadgeGroup
          items={[
            { id: 'anghami', label: 'أنغامي', tone: 'success' },
            { id: 'spotify', label: 'سبوتيفاي' },
          ]}
        />
      </div>
    );

    expect(entry(container, 'spotify')).toHaveClass('-ms-1.5');
    expect(screen.getByText('سبوتيفاي')).toHaveClass('truncate');
  });
});

describe('StackableBadgeGroup accessibility', () => {
  it('has no axe violations for default, overflow, error and RTL stacks', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <div>
        <StackableBadgeGroup items={ITEMS} maxVisible={2} />
        <StackableBadgeGroup
          items={[
            { id: 'sync', label: 'Sync failed', tone: 'error' },
            { id: 'tidal', label: 'Tidal' },
          ]}
        />
        <div dir='rtl' lang='ar'>
          <StackableBadgeGroup
            items={[
              { id: 'anghami', label: 'أنغامي', tone: 'success' },
              { id: 'spotify', label: 'سبوتيفاي' },
            ]}
          />
        </div>
      </div>
    );

    await expectNoA11yViolations(container);

    await user.click(screen.getByRole('button', { name: 'Show 2 more' }));
    const disclosure = await screen.findByRole('dialog', {
      name: 'All items',
    });
    expect(
      within(disclosure).getByRole('list', { name: 'All items' })
    ).toBeVisible();
    await expectNoA11yViolations(disclosure);
  });
});
