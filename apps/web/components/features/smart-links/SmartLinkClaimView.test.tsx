import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SmartLinkClaimView } from './SmartLinkClaimView';

describe('SmartLinkClaimView', () => {
  it('sends each claimable artist to their own verified claim route', async () => {
    const { container } = render(
      <SmartLinkClaimView
        code='abcd2345'
        title='Midnight Drive'
        claimAction={vi.fn()}
        rows={[
          {
            name: 'Nova Reyes',
            profile: { handle: 'novareyes', isClaimed: false },
          },
          { name: 'Kairo', profile: { handle: 'kairo', isClaimed: true } },
          { name: 'Guest', profile: null },
        ]}
      />
    );

    expect(screen.getByRole('link', { name: 'Nova Reyes' })).toHaveAttribute(
      'href',
      '/novareyes'
    );
    expect(screen.getByRole('link', { name: 'Claim' })).toHaveAttribute(
      'href',
      '/novareyes/claim'
    );
    expect(screen.getByText('Claimed')).toBeVisible();
    expect(screen.getByText('Setting up')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Guest' })).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Back to the link' })
    ).toHaveAttribute('href', '/l/abcd2345');
    expect(
      screen.getByRole('link', { name: 'Find your artist' })
    ).toHaveAttribute('href', '/start');
    await expectNoA11yViolations(container);
  });

  it('claims an artist without a profile by their exact credit', async () => {
    const claimAction = vi.fn(async (_form: FormData) => undefined);
    const { container } = render(
      <SmartLinkClaimView
        code='abcd2345'
        title='Midnight Drive'
        failed
        claimAction={claimAction}
        rows={[
          {
            name: 'Nova Reyes',
            spotifyId: '4Z8W4fKeB5YxbusRsdQVPb',
            profile: null,
          },
        ]}
      />
    );
    expect(screen.queryByText('Setting up')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(/Try again/);
    await userEvent.click(screen.getByRole('button', { name: 'Claim' }));
    const form = claimAction.mock.calls[0]?.[0];
    expect(Object.fromEntries(form ?? new FormData())).toEqual({
      code: 'abcd2345',
      spotifyId: '4Z8W4fKeB5YxbusRsdQVPb',
    });
    await expectNoA11yViolations(container);
  });

  it('promises the artist profile and fan sign-ups, never the link itself', () => {
    const { container } = render(
      <SmartLinkClaimView
        code='abcd2345'
        title='Midnight Drive'
        claimAction={vi.fn()}
        rows={[]}
      />
    );
    const text = container.textContent ?? '';
    expect(text).toContain('Claim yours to edit it and collect fans');
    expect(text).not.toMatch(/own this link|ownership/i);
  });

  it('still offers a way forward when no artist is known', () => {
    render(
      <SmartLinkClaimView
        code='abcd2345'
        title={null}
        claimAction={vi.fn()}
        rows={[]}
      />
    );
    expect(screen.queryByRole('list')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Find your artist' })
    ).toBeVisible();
  });
});
