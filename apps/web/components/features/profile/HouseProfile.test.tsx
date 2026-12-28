import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ChloePage from '@/app/chloe/page';
import JoviePage from '@/app/jovie/page';
import { isDedicatedRootSegment } from '@/lib/routing/proxy-routing';
import { validateUsernameCore } from '@/lib/validation/username-core';
import { ProfileIdentityHeader } from './ProfileIdentityHeader';

describe('house profiles', () => {
  it.each(['jovie', 'chloe'])('reserves %s for its own page', handle => {
    expect(isDedicatedRootSegment(handle)).toBe(true);
    expect(validateUsernameCore(handle).isValid).toBe(false);
    expect(validateUsernameCore(handle.toUpperCase()).isValid).toBe(false);
  });

  it('puts the disclosure directly after Chloe and offers help, not music', async () => {
    const { container } = render(await ChloePage());
    expect(screen.queryByTestId('profile-cover-accent-line')).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Chloe Virtual' })
    ).toBeVisible();
    expect(container).toHaveTextContent('Not a real person.');
    expect(container).toHaveTextContent(
      'Charges and canceling. A person approves refunds'
    );
    expect(container).not.toHaveTextContent(/spotify|listener|artist/i);
    expect(screen.getByRole('link', { name: 'Get Help' })).toHaveAttribute(
      'href',
      '/support'
    );
    expect(screen.queryByTestId('profile-tab-bar')).toBeNull();
  });

  it('labels the support link but not the verified company or other people', async () => {
    const { rerender } = render(await JoviePage());
    expect(screen.queryByTestId('profile-cover-accent-line')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Jovie' })).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Chloe Virtual Support' })
    ).toHaveAttribute('href', '/chloe');
    expect(
      screen.getByRole('link', { name: 'Get Your Free Profile' })
    ).toHaveAttribute('href', '/signup');
    fireEvent.click(screen.getByRole('button', { name: 'About' }));
    expect(screen.getByText('Made by Jovie Technology Inc.')).toBeVisible();
    rerender(
      <ProfileIdentityHeader
        name='Chloe'
        handle='anotherchloe'
        imageUrl={null}
        profileHref='/anotherchloe'
        listenHref='/anotherchloe/listen'
      />
    );
    expect(screen.queryByText('Virtual')).toBeNull();
  });
});
