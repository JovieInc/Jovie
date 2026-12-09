import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SpotifyAccountIdentity } from './SpotifyAccountIdentity';

function wrap(node: ReactNode) {
  return render(<TooltipProvider>{node}</TooltipProvider>);
}

describe('SpotifyAccountIdentity certificate', () => {
  it('opens the Spotify profile in a new tab without an opener', async () => {
    const user = userEvent.setup();
    const { container } = wrap(
      <SpotifyAccountIdentity
        displayName='Jovie Artist'
        href='https://open.spotify.com/artist/1'
      />
    );

    const link = screen.getByRole('link', { name: 'Spotify: Jovie Artist' });
    expect(link).toHaveAttribute('href', 'https://open.spotify.com/artist/1');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');

    const activate = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener('click', activate, { once: true });
    await user.tab();
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(activate).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
  });

  it('renders a static pill when there is no link', async () => {
    const { container } = wrap(<SpotifyAccountIdentity handle='@jovie' />);

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByTestId('spotify-account-identity')).toHaveTextContent(
      '@jovie'
    );
    await expectNoA11yViolations(container);
  });

  it('falls back to a generic label with no identity', async () => {
    const { container } = wrap(
      <SpotifyAccountIdentity displayName='  ' handle='' accountId={null} />
    );

    expect(screen.getByTestId('spotify-account-identity')).toHaveTextContent(
      'Spotify account'
    );
    await expectNoA11yViolations(container);
  });

  it('keeps a long name and RTL copy axe-clean', async () => {
    const long =
      'The Extraordinarily Long Named Orchestra and Friends Featuring Everyone';
    const { container } = wrap(
      <div dir='rtl' lang='ar'>
        <SpotifyAccountIdentity
          displayName={long}
          href='https://open.spotify.com/artist/1'
        />
        <SpotifyAccountIdentity displayName='فنان جوفي' />
      </div>
    );

    expect(screen.getByText(long)).toBeInTheDocument();
    expect(screen.getByText('فنان جوفي')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
