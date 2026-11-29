import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PageToolbar, PageToolbarTabButton } from './PageToolbar';
import {
  PageToolbarDivider,
  PageToolbarFilterChip,
  PageToolbarPrimaryAction,
} from './PageToolbarParts';

describe('PageToolbarParts states', () => {
  it('empty: a toolbar with no slots renders no dividers', async () => {
    const { container } = render(<PageToolbar />);
    expect(
      container.querySelectorAll('[data-page-toolbar-divider]')
    ).toHaveLength(0);
    await expectNoA11yViolations(container);
  });

  it('partial: tabs, one chip and the primary action stay accessible', async () => {
    const onRemove = vi.fn();
    const { container } = render(
      <PageToolbar
        tabs={<PageToolbarTabButton label='All' active onClick={vi.fn()} />}
        filters={
          <PageToolbarFilterChip
            field='Type'
            value='Releases'
            onRemove={onRemove}
          />
        }
        primaryAction={<PageToolbarPrimaryAction label='Add' />}
      />
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Type filter' })
    );
    expect(onRemove).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('long content: a long value stays on one line in the chip', async () => {
    const { container } = render(
      <PageToolbarFilterChip
        field='Type'
        value='Releases scheduled for the next ninety days'
        onRemove={vi.fn()}
      />
    );
    const chip = container.querySelector('[data-page-toolbar-filter-chip]');
    expect(chip?.className).toContain('whitespace-nowrap');
    await expectNoA11yViolations(container);
  });

  it('rtl: the chip and divider render inside a right-to-left frame', async () => {
    const { container } = render(
      <div dir='rtl'>
        <PageToolbarFilterChip
          field='النوع'
          value='إصدارات'
          onRemove={vi.fn()}
        />
        <PageToolbarDivider />
      </div>
    );
    expect(screen.getByText('إصدارات')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
