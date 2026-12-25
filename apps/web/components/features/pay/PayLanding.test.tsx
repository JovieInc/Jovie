import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PayLanding } from './PayLanding';

vi.mock('@/features/home/claim-handle', () => ({
  ClaimHandleForm: () => (
    <form>
      <label>
        Choose your handle
        <input name='handle' type='text' />
      </label>
      <button type='submit'>Claim</button>
    </form>
  ),
}));

describe('PayLanding', () => {
  it('renders the hero, the how-it-works steps and the final claim', async () => {
    const { container } = render(<PayLanding />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Turn every payment into a follower.',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: 'Start turning payments into followers.',
      })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('textbox', { name: 'Choose your handle' })
    ).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Claim' })).toHaveLength(1);
    for (const image of screen.getAllByRole('img')) {
      expect(image).toHaveAccessibleName();
    }
    expect(
      screen.getByRole('heading', {
        name: 'Payments are just the beginning.',
      })
    ).toBeInTheDocument();
    // The live pay content brings Venmo's own mark; the page adds no icons.
    const pageIcons = [...container.querySelectorAll('svg')].filter(
      icon => !screen.getByTestId('pay-hero').contains(icon)
    );
    expect(pageIcons).toEqual([]);
    for (const eyebrow of container.querySelectorAll(
      '.homepage-section-eyebrow'
    )) {
      expect(eyebrow.className).not.toMatch(/\buppercase\b/);
    }
    await expectNoA11yViolations(container);
  });

  it('keeps typed handle text in the final claim form', async () => {
    const user = userEvent.setup();
    render(<PayLanding />);

    const finalSection = screen
      .getByRole('heading', { name: 'Start turning payments into followers.' })
      .closest('section') as HTMLElement;
    const input = within(finalSection).getByRole('textbox', {
      name: 'Choose your handle',
    });

    await user.type(input, 'tim');
    expect(input).toHaveValue('tim');
  });

  it('keeps the final claim and its copy in one unboxed column', () => {
    render(<PayLanding />);

    const section = screen
      .getByRole('heading', { name: 'Start turning payments into followers.' })
      .closest('section') as HTMLElement;

    expect(section.querySelector('.grid')).toBeNull();
    expect(section.querySelector('.homepage-surface-card')).toBeNull();
    expect(
      within(section).getByRole('button', { name: 'Claim' })
    ).toBeVisible();
  });

  it('stays axe-clean in a right-to-left document', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <PayLanding />
      </div>
    );

    expect(container.firstElementChild).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Turn every payment into a follower.'
    );
    await expectNoA11yViolations(container);
  });
});
