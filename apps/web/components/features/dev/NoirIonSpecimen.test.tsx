import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { expectNoA11yViolations } from '../../../tests/utils/a11y';
import { NoirIonSpecimen, type NoirIonSpecimenProps } from './NoirIonSpecimen';

describe('NoirIonSpecimen', () => {
  it('renders the dark palette specimen with bounded table headers', () => {
    render(<NoirIonSpecimen />);

    expect(screen.getByTestId('noir-ion-specimen')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Jovie Noir Ion' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Primary Action' })
    ).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'State' })).toHaveClass(
      'whitespace-nowrap'
    );
    expect(screen.getByText('Canvas')).toBeInTheDocument();
    expect(screen.getByText('Shell')).toBeInTheDocument();
    expect(screen.getByText('Card')).toBeInTheDocument();
    expect(screen.getByText('Elevated')).toBeInTheDocument();
    expect(screen.getByText('Floating')).toBeInTheDocument();
    expect(screen.queryByText('Panel')).not.toBeInTheDocument();
    expect(screen.getByText('Mint')).toBeInTheDocument();
    expect(screen.getByText('Orange')).toBeInTheDocument();
    expect(screen.getByText('Red')).toBeInTheDocument();
    expect(screen.getByText('Success (aqua aliases mint)')).toBeInTheDocument();
    expect(
      screen.getByText('Warning (gold aliases orange)')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Danger / error (flare aliases red)')
    ).toBeInTheDocument();
    expect(screen.queryByText('Aqua')).not.toBeInTheDocument();
    expect(screen.queryByText('Gold')).not.toBeInTheDocument();
    expect(screen.queryByText('Flare')).not.toBeInTheDocument();
    expect(screen.getByText('Ion focus ring')).toBeInTheDocument();
  });
});

describe('NoirIonSpecimen text contrast (JOV-8873)', () => {
  it('renders accent labels with the AA text variants where defined', () => {
    const { container } = render(<NoirIonSpecimen />);
    expect(
      container.querySelector('[style*="--color-accent-purple-text"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[style*="--color-error-text"]')
    ).not.toBeNull();
  });
});

describe('NoirIonSpecimen layout and typography', () => {
  it('renders the surface swatch border once per card, not nested', () => {
    const { container } = render(<NoirIonSpecimen />);
    const cards = container.querySelectorAll('[data-surface-card]');
    expect(cards).toHaveLength(5);
    for (const card of cards) {
      expect(card.className).toContain('rounded-lg');
      expect(card.className).not.toContain('border');
      expect(card.firstElementChild?.className).toContain('border');
    }
  });

  it('keeps production-length token names inside the same cards', () => {
    const { container } = render(<NoirIonSpecimen longTokenNames />);
    expect(
      screen.getByText('Floating --noir-ion-floating')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Ultra --noir-ion-ultra', { exact: false })
    ).toBeInTheDocument();
    const cards = container.querySelectorAll('[data-surface-card]');
    expect(cards).toHaveLength(5);
    for (const card of cards) {
      expect(card.textContent).toContain('--noir-ion-');
    }
    expect(screen.getByText('Floating --noir-ion-floating')).toHaveClass(
      'break-words'
    );
  });

  it('uses semantic tokens only, never a raw hex colour', () => {
    const { container } = render(<NoirIonSpecimen />);
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(screen.getByRole('heading', { name: 'Jovie Noir Ion' })).toHaveClass(
      'text-xl',
      'font-semibold'
    );
  });

  it('mirrors into RTL with logical table alignment', () => {
    const { container } = render(<NoirIonSpecimen dir='rtl' />);
    expect(screen.getByTestId('noir-ion-specimen')).toHaveAttribute(
      'dir',
      'rtl'
    );
    const table = container.querySelector('table');
    expect(table?.className).toContain('text-start');
    expect(table?.className).not.toContain('text-left');
    expect(container.querySelectorAll('[data-surface-card]')).toHaveLength(5);
  });
});

describe('NoirIonSpecimen interaction and a11y', () => {
  it('focuses the primary action and skips the disabled control', async () => {
    const user = userEvent.setup();
    render(<NoirIonSpecimen />);
    await user.tab();
    expect(
      screen.getByRole('button', { name: 'Primary Action' })
    ).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Disabled' })).not.toHaveFocus();
    expect(screen.getByRole('link', { name: 'Ion link' })).toHaveFocus();
  });

  it('has no a11y violations in the default, long and RTL passes', async () => {
    for (const props of [
      {},
      { longTokenNames: true },
      { dir: 'rtl' as const },
    ]) {
      const { container, unmount } = render(<NoirIonSpecimen {...props} />);
      await expectNoA11yViolations(container);
      unmount();
    }
  });
});

describe('NoirIonSpecimen prop contract', () => {
  it('takes exactly two optional presentational props and no data model', () => {
    expectTypeOf<NoirIonSpecimenProps>().toEqualTypeOf<{
      readonly longTokenNames?: boolean;
      readonly dir?: 'ltr' | 'rtl';
    }>();
  });

  it('defaults to the left-to-right palette without token names', () => {
    const { container } = render(<NoirIonSpecimen />);
    expect(screen.getByTestId('noir-ion-specimen')).toHaveAttribute(
      'dir',
      'ltr'
    );
    expect(container.textContent).toContain('Canvas');
    expect(container.textContent).not.toContain('--noir-ion-canvas');
  });

  it('switches both controls independently', () => {
    render(<NoirIonSpecimen longTokenNames dir='rtl' />);
    expect(screen.getByTestId('noir-ion-specimen')).toHaveAttribute(
      'dir',
      'rtl'
    );
    expect(screen.getByText('Canvas --noir-ion-canvas')).toBeInTheDocument();
  });
});

// The specimen's job is to show the palette, so the palette itself is the
// behaviour under test. Expected tokens are written out here as canon rather
// than read from the component's own tables: a regression in the tables must
// fail these assertions, not move with them.
const styleOf = (element: Element | null | undefined): string =>
  (element?.getAttribute('style') ?? '')
    .split(';')
    .map(declaration => declaration.trim())
    .filter(Boolean)
    .map(declaration => declaration.replace(/\s*:\s*/, ':'))
    .join(';');

/** Compares declared style against canon without depending on spacing. */
const expectStyle = (
  element: Element | null | undefined,
  expected: string
): void => {
  expect(styleOf(element)).toBe(expected.replace(/;\s+/g, ';'));
};

const SURFACE_CANON = [
  ['Canvas', '--noir-ion-canvas'],
  ['Shell', '--noir-ion-shell'],
  ['Card', '--noir-ion-card'],
  ['Elevated', '--noir-ion-elevated'],
  ['Floating', '--noir-ion-floating'],
] as const;

const TEXT_CANON = [
  '--noir-ion-text-strong',
  '--noir-ion-text-primary',
  '--noir-ion-text-secondary',
  '--noir-ion-text-muted',
  '--noir-ion-text-tertiary',
  '--noir-ion-text-disabled',
] as const;

const ACCENT_CANON = [
  {
    name: 'Ion',
    swatch: '--noir-ion-ion',
    soft: '--noir-ion-ion-soft',
    label: '--noir-ion-ion',
  },
  {
    name: 'Ultra',
    swatch: '--noir-ion-ultra',
    soft: '--noir-ion-ultra-soft',
    label: '--color-accent-purple-text',
  },
  {
    name: 'Pulse',
    swatch: '--noir-ion-pulse',
    soft: '--noir-ion-pulse-soft',
    label: '--noir-ion-pulse',
  },
  {
    name: 'Mint',
    swatch: '--noir-ion-mint',
    soft: '--noir-ion-mint-soft',
    label: '--noir-ion-mint',
  },
  {
    name: 'Orange',
    swatch: '--noir-ion-orange',
    soft: '--noir-ion-gold-soft',
    label: '--noir-ion-orange',
  },
  {
    name: 'Red',
    swatch: '--noir-ion-red',
    soft: '--noir-ion-flare-soft',
    label: '--color-error-text',
  },
] as const;

const section = (container: HTMLElement, id: string): Element => {
  const heading = container.querySelector(`#${id}`);
  expect(heading).not.toBeNull();
  return heading?.parentElement as Element;
};

describe('NoirIonSpecimen token paint', () => {
  it('paints the root, the shell and every heading from the canvas and text tokens', () => {
    const { container } = render(<NoirIonSpecimen />);
    const root = screen.getByTestId('noir-ion-specimen');

    expectStyle(
      root,
      'background:var(--noir-ion-canvas); color:var(--noir-ion-text-primary); font-family:var(--font-sans, Inter, system-ui, sans-serif)'
    );
    expectStyle(
      root.firstElementChild,
      'background:var(--noir-ion-card); border-color:var(--noir-ion-border-default)'
    );

    const header = root.querySelector('header');
    expectStyle(
      header?.children[0]?.children[0],
      'color:var(--noir-ion-text-muted)'
    );
    expectStyle(
      header?.querySelector('h1'),
      'color:var(--noir-ion-text-strong)'
    );
    expectStyle(
      header?.children[0]?.children[2],
      'color:var(--noir-ion-text-secondary)'
    );

    for (const id of [
      'noir-surfaces',
      'noir-text',
      'noir-accents',
      'noir-states',
      'noir-link',
    ]) {
      expectStyle(
        container.querySelector(`#${id}`),
        'color:var(--noir-ion-text-secondary)'
      );
    }
  });

  it('paints each surface card and its swatch with that surface token', () => {
    const { container } = render(<NoirIonSpecimen />);
    const cards = section(container, 'noir-surfaces').lastElementChild
      ?.children as HTMLCollection;

    expect(cards).toHaveLength(SURFACE_CANON.length);

    SURFACE_CANON.forEach(([name, token], index) => {
      const card = cards[index];
      expect(card.children[1]?.textContent?.trim() ?? '').toBe(name);
      expectStyle(card, `background:var(${token})`);
      expectStyle(
        card.firstElementChild,
        `background:var(${token}); border-color:var(--noir-ion-border-default)`
      );
      expectStyle(card.lastElementChild, 'color:var(--noir-ion-text-tertiary)');
    });
  });

  it('paints every text role with its own hierarchy token', () => {
    const { container } = render(<NoirIonSpecimen />);
    const rows = section(container, 'noir-text').querySelectorAll('p');

    expect(rows).toHaveLength(TEXT_CANON.length);
    TEXT_CANON.forEach((token, index) => {
      expectStyle(rows[index], `color:var(${token})`);
    });
  });

  it('paints the accent swatches, labels and the alias families', () => {
    const { container } = render(<NoirIonSpecimen />);
    const cards = section(container, 'noir-accents').lastElementChild
      ?.children as HTMLCollection;

    expect(cards).toHaveLength(ACCENT_CANON.length);

    ACCENT_CANON.forEach((accent, index) => {
      const card = cards[index];
      expectStyle(
        card,
        `background:var(${accent.soft}); border-color:var(--noir-ion-border-subtle)`
      );
      const swatch = card.querySelector('span');
      expectStyle(swatch, `background:var(${accent.swatch})`);
      expectStyle(swatch?.nextElementSibling, `color:var(${accent.label})`);
      expectStyle(card.querySelector('p'), 'color:var(--noir-ion-text-muted)');
    });
  });

  it('paints the row-state matrix from its row tokens', () => {
    const { container } = render(<NoirIonSpecimen />);
    const shell = container.querySelector('table')?.parentElement;
    expectStyle(
      shell,
      'background:var(--noir-ion-card); border-color:var(--noir-ion-border-default)'
    );
    expectStyle(
      container.querySelector('thead tr'),
      'border-bottom:1px solid var(--noir-ion-border-subtle); color:var(--noir-ion-text-muted)'
    );

    const rows = container.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(6);
    expectStyle(
      rows[0],
      'border-bottom:1px solid var(--noir-ion-border-subtle)'
    );
    expectStyle(
      rows[1],
      'background:var(--linear-row-hover); border-bottom:1px solid var(--noir-ion-border-subtle)'
    );
    expectStyle(
      rows[2],
      'background:var(--noir-ion-selected); border-bottom:1px solid var(--noir-ion-border-subtle)'
    );
    expectStyle(
      rows[3],
      'background:var(--noir-ion-selected-strong); border-bottom:1px solid var(--noir-ion-border-subtle)'
    );
    expectStyle(rows[0].children[1], 'color:var(--noir-ion-text-secondary)');
    expectStyle(rows[4].children[1], 'color:var(--noir-ion-ion)');
  });

  it('paints the focus ring and the three status chips', () => {
    const { container } = render(<NoirIonSpecimen />);
    const rows = container.querySelectorAll('tbody tr');

    expectStyle(
      rows[4],
      'outline:2px solid var(--noir-ion-focus-ring); outline-offset:-2px'
    );
    expectStyle(rows[5], '');

    const chip = (row: Element) => row.lastElementChild?.firstElementChild;
    expectStyle(
      chip(rows[0]),
      'background:var(--noir-ion-mint-soft); color:var(--noir-ion-mint)'
    );
    expectStyle(
      chip(rows[0])?.firstElementChild,
      'background:var(--noir-ion-mint)'
    );
    expectStyle(
      chip(rows[4]),
      'background:var(--noir-ion-gold-soft); color:var(--noir-ion-gold)'
    );
    expectStyle(
      chip(rows[4])?.firstElementChild,
      'background:var(--noir-ion-gold)'
    );
    expectStyle(
      chip(rows[5]),
      'background:var(--noir-ion-flare-soft); color:var(--noir-ion-flare)'
    );
    expectStyle(
      chip(rows[5])?.firstElementChild,
      'background:var(--noir-ion-flare)'
    );
  });

  it('paints the link token and the interactive border chip', () => {
    const { container } = render(<NoirIonSpecimen />);
    const linkSection = section(container, 'noir-link');

    expectStyle(
      linkSection.querySelector('a'),
      'color:var(--color-link-default)'
    );
    expectStyle(
      linkSection.querySelector('span[style]'),
      'color:var(--noir-ion-ion); border-color:var(--noir-ion-border-interactive); background:var(--noir-ion-ion-soft)'
    );
  });
});
