import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Plus } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import {
  PageToolbar,
  PageToolbarActionButton,
  PageToolbarTabButton,
} from '@/components/organisms/table/molecules/PageToolbar';
import {
  PAGE_TOOLBAR_DIVIDER_CLASS,
  PAGE_TOOLBAR_FILTER_CHIP_CLASS,
  PageToolbarDivider,
  PageToolbarFilterChip,
  PageToolbarPrimaryAction,
} from '@/components/organisms/table/molecules/PageToolbarParts';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { findPageToolbarPrimaryCtaViolations } from '../../app/app-ia-static-guard';

describe('PageToolbar parts', () => {
  it('draws an applied filter as an outlined 28px chip that removes itself', async () => {
    const onRemove = vi.fn();
    const { container } = render(
      <PageToolbarFilterChip
        field='Status'
        value='Released'
        onRemove={onRemove}
      />
    );
    const chip = container.querySelector('[data-page-toolbar-filter-chip]');
    expect(chip).toHaveTextContent('Status·Released');
    // Outlined, never filled: a filled chip reads as an active tab.
    expect(PAGE_TOOLBAR_FILTER_CHIP_CLASS).toContain('h-7');
    expect(PAGE_TOOLBAR_FILTER_CHIP_CLASS).toContain('border-subtle');
    expect(PAGE_TOOLBAR_FILTER_CHIP_CLASS).toContain('bg-transparent');

    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Status filter' })
    );
    expect(onRemove).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it('keeps the primary action on the primary button at the shared height', async () => {
    const onClick = vi.fn();
    render(
      <PageToolbarPrimaryAction
        label='Add'
        icon={<Plus aria-hidden='true' />}
        onClick={onClick}
      />
    );
    const button = screen.getByRole('button', { name: 'Add' });
    expect(button).toHaveAttribute('data-page-toolbar-primary');
    expect(button.className).toContain('bg-btn-primary');
    expect(button.className).toContain('min-h-7');
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('draws the divider as a hidden 1x16 rule', () => {
    const { container } = render(<PageToolbarDivider />);
    const divider = container.firstElementChild;
    expect(divider).toHaveAttribute('aria-hidden', 'true');
    expect(PAGE_TOOLBAR_DIVIDER_CLASS).toContain('h-4 w-px');
  });
});

describe('PageToolbar slots', () => {
  it('lays slots out in the canonical order with dividers only between filled groups', () => {
    render(
      <PageToolbar
        data-testid='toolbar'
        primaryAction={<PageToolbarPrimaryAction label='Add' />}
        actions={<PageToolbarActionButton label='Export' />}
        view={<PageToolbarActionButton label='Sort' />}
        meta={<span data-testid='meta'>42 Releases</span>}
        filters={
          <PageToolbarFilterChip
            field='Type'
            value='Releases'
            onRemove={() => {}}
          />
        }
        tabs={<PageToolbarTabButton label='All' active />}
      />
    );
    const toolbar = screen.getByTestId('toolbar');
    const order = Array.from(
      toolbar.querySelectorAll(
        'button, [data-page-toolbar-divider], [data-testid="meta"]'
      )
    )
      .map(node =>
        node.hasAttribute('data-page-toolbar-divider')
          ? '|'
          : node.tagName === 'BUTTON'
            ? (node.getAttribute('aria-label') ?? node.textContent)
            : 'meta'
      )
      .filter(Boolean);
    expect(order).toEqual([
      'All',
      '|',
      'Remove Type filter',
      '|',
      'meta',
      'Sort',
      '|',
      'Export',
      'Add',
    ]);
  });

  it('draws no divider for a toolbar with a single group per side', () => {
    const { container } = render(
      <PageToolbar
        meta={<span>3 Contacts</span>}
        primaryAction={<PageToolbarPrimaryAction label='Add Contact' />}
      />
    );
    expect(container.querySelector('[data-page-toolbar-divider]')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Add Contact' })
    ).toBeInTheDocument();
  });

  it('still counts a primary action passed through a slot against the one-primary rule', () => {
    const violation = `
      export function Fixture() {
        return (
          <PageToolbar
            actions={<Button variant='primary'>Import</Button>}
            primaryAction={<PageToolbarPrimaryAction label='Add' />}
          />
        );
      }
    `;
    expect(
      findPageToolbarPrimaryCtaViolations([
        { path: 'SlotToolbar.tsx', source: violation },
      ])
    ).toEqual([
      'SlotToolbar.tsx: PageToolbar has 2 primary pill CTAs (maximum 1)',
    ]);
  });

  it('counts the Add menu as the primary against the one-primary rule', () => {
    const violation = `
      export function Fixture() {
        return (
          <PageToolbar
            actions={<PageToolbarPrimaryAction label='Import' />}
            primaryAction={<PageToolbarAddMenu options={options} />}
          />
        );
      }
    `;
    expect(
      findPageToolbarPrimaryCtaViolations([
        { path: 'AddMenuToolbar.tsx', source: violation },
      ])
    ).toEqual([
      'AddMenuToolbar.tsx: PageToolbar has 2 primary pill CTAs (maximum 1)',
    ]);
  });
});
