import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseCreditsDialog } from './ReleaseCreditsDialog';

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }));

const credits = [
  {
    role: 'producer' as const,
    label: 'Producer',
    entries: [
      {
        artistId: 'ada',
        name: 'Ada Lovelace',
        handle: 'ada',
        role: 'producer' as const,
        position: 1,
      },
    ],
  },
];

describe('ReleaseCreditsDialog', () => {
  it('opens the credits dialog from its trigger', async () => {
    const user = userEvent.setup();
    render(<ReleaseCreditsDialog credits={credits} />);

    await user.click(screen.getByRole('button', { name: 'View Credits' }));

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ada Lovelace' })).toHaveAttribute(
      'href',
      '/ada'
    );
  });

  it('renders no trigger when no credit group has entries', () => {
    render(<ReleaseCreditsDialog credits={[]} />);
    expect(screen.queryByRole('button', { name: 'View Credits' })).toBeNull();
  });

  it('has no axe violations with the credits open', async () => {
    const user = userEvent.setup();
    const { container } = render(<ReleaseCreditsDialog credits={credits} />);
    await user.click(screen.getByRole('button', { name: 'View Credits' }));
    await expectNoA11yViolations(container.ownerDocument.body, {
      iframes: false,
    });
  });
});
