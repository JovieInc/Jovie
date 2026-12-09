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
