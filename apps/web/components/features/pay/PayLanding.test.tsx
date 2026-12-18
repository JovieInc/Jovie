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
    ).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Claim' })).toHaveLength(2);
    expect(screen.getByRole('img')).toHaveAttribute('alt');
    expect(
      screen.getByRole('heading', {
        name: 'Give fans a way to support you',
      })
    ).toBeInTheDocument();
    expect(container.querySelector('svg')).toBeNull();
    const eyebrows = container.querySelectorAll('.homepage-section-eyebrow');
    expect(eyebrows.length).toBeGreaterThan(0);
    for (const eyebrow of eyebrows) {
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

  it('places the final claim and its copy in one explicit compact track', () => {
    render(<PayLanding />);

    const heading = screen.getByRole('heading', {
      name: 'Start turning payments into followers.',
    });
    const grid = heading.closest('.grid') as HTMLElement;

    expect(grid).toHaveClass('grid-cols-1');
    expect(within(grid).getByRole('button', { name: 'Claim' })).toBeVisible();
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
