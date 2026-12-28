import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { StrictMode } from 'react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ProfileNotificationsContext } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { rememberSignup } from '@/lib/notifications/fan-confirmation-client';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PROFILE_STORY_NOTIFICATIONS } from './profile-story-fixture';
import { SubscriptionConfirmedBanner } from './SubscriptionConfirmedBanner';

const sourcePath = resolve(__dirname, './SubscriptionConfirmedBanner.tsx');

describe('SubscriptionConfirmedBanner', () => {
  // The sharing question loads on demand; have it ready before timers are faked.
  beforeAll(async () => {
    await import('./artist-notifications-cta/ProfileInlineNotificationsCTA');
  });

  beforeEach(() => {
    window.history.replaceState({}, '', '/ivo');
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    vi.useRealTimers();
    window.history.replaceState({}, '', '/');
  });

  it('waits for a tap, confirms once across remounts and stays on the artist page', async () => {
    const post = vi.fn(async () =>
      Response.json({ state: 'confirmed', receipt: 'status' })
    );
    vi.stubGlobal('fetch', post);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    window.history.replaceState({}, '', '/lunarfern#confirm-updates=fixture');
    render(
      <StrictMode>
        <SubscriptionConfirmedBanner artistId='one' />
      </StrictMode>
    );
    expect(location.hash).toBe('');
    expect(post).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Turn On Alerts' })
    ).toBeVisible();
    hidden.mockReturnValue(false);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(post).not.toHaveBeenCalled();
    await act(async () => {
      const button = screen.getByRole('button', { name: 'Turn On Alerts' });
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      '/api/notifications/confirm',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          artist: 'one',
          token: 'fixture',
          action: 'confirm',
        }),
      })
    );
    expect(location.pathname).toBe('/lunarfern');
    act(() => vi.advanceTimersByTime(60000));
    expect(screen.getByRole('status')).toHaveTextContent('Alerts are on');
    expect(sessionStorage.getItem('fan-confirmation:one')).toBe('status');
  });

  it('does not submit from a prerender until activation, even if visible', async () => {
    const post = vi.fn(async () =>
      Response.json({ state: 'confirmed', receipt: 'read-only' })
    );
    vi.stubGlobal('fetch', post);
    Object.defineProperty(document, 'prerendering', {
      value: true,
      configurable: true,
    });
    try {
      window.history.replaceState({}, '', '/lunarfern#confirm-updates=preview');
      render(<SubscriptionConfirmedBanner artistId='preview' />);
      expect(post).not.toHaveBeenCalled();
      Reflect.deleteProperty(document, 'prerendering');
      await act(async () => {
        document.dispatchEvent(new Event('prerenderingchange'));
      });
      expect(post).not.toHaveBeenCalled();
      await act(async () => {
        const button = screen.getByRole('button', { name: 'Turn On Alerts' });
        fireEvent.click(button);
        fireEvent.click(button);
      });
      expect(post).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('status')).toHaveAttribute(
        'data-variant',
        'success'
      );
    } finally {
      Reflect.deleteProperty(document, 'prerendering');
    }
  });

  it('offers another tap after failure and never retries on focus', async () => {
    const post = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(
        Response.json({ state: 'confirmed', receipt: 'read-only' })
      );
    vi.stubGlobal('fetch', post);
    window.history.replaceState({}, '', '/lunarfern#confirm-updates=fallback');
    await act(async () => {
      render(
        <StrictMode>
          <SubscriptionConfirmedBanner artistId='fallback' />
        </StrictMode>
      );
    });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(post).not.toHaveBeenCalled();
    await act(async () => {
      const button = screen.getByRole('button', { name: 'Turn On Alerts' });
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent('couldn’t turn on');
    expect(sessionStorage.getItem('fan-confirmation:fallback')).toBeNull();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn On Alerts' }))
    );
    expect(post).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status')).toHaveTextContent('Alerts are on');
    expect(sessionStorage.getItem('fan-confirmation:fallback')).toBe(
      'read-only'
    );
  });

  it('explains how to replace an expired link without showing success', async () => {
    const post = vi.fn(async () =>
      Response.json({ state: 'invalid' }, { status: 400 })
    );
    vi.stubGlobal('fetch', post);
    window.history.replaceState({}, '', '/ivo#confirm-updates=expired');
    await act(async () => {
      render(<SubscriptionConfirmedBanner artistId='expired' />);
    });
    expect(post).not.toHaveBeenCalled();
    await act(async () => {
      const button = screen.getByRole('button', { name: 'Turn On Alerts' });
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'Get New Link' })).toHaveAttribute(
      'href',
      '?mode=subscribe'
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sign up again for a new link.'
    );
    expect(screen.getByRole('status')).toHaveClass(
      'bg-surface-1',
      'border-default'
    );
    expect(screen.queryByText('Alerts are on')).toBeNull();
    expect(sessionStorage.getItem('fan-confirmation:expired')).toBeNull();
  });

  it('handles a link opened in the current tab only on tap', async () => {
    const post = vi.fn(async () =>
      Response.json({ state: 'confirmed', receipt: 'status' })
    );
    vi.stubGlobal('fetch', post);
    render(<SubscriptionConfirmedBanner artistId='same-tab' />);
    window.history.replaceState({}, '', '/ivo#confirm-updates=fixture');
    await act(async () => {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(location.hash).toBe('');
    expect(
      screen.getByRole('button', { name: 'Turn On Alerts' })
    ).toBeVisible();
    expect(post).not.toHaveBeenCalled();
    await act(async () => {
      const button = screen.getByRole('button', { name: 'Turn On Alerts' });
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Alerts are on');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  });

  it.each(['Yes, Share It', 'No, Keep It Private', 'Close'])(
    'keeps sharing independent of activation for %s',
    async answer => {
      const post = vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            state: 'confirmed',
            email: 'nora@example.com',
            canShare: true,
            receipt: 'read-only',
          })
        )
        .mockResolvedValueOnce(Response.json({ success: true, updated: 1 }));
      vi.stubGlobal('fetch', post);
      window.history.replaceState({}, '', '/ivo#confirm-updates=proof');
      render(
        <SubscriptionConfirmedBanner
          artistId={answer}
          artistName='Ivo Lindqvist'
        />
      );
      await act(async () => {
        fireEvent.click(screen.getByText('Turn On Alerts'));
      });
      expect(screen.getByText('Alerts are on')).toBeVisible();
      await act(() => vi.dynamicImportSettled());
      expect(
        screen.getByText('Let Ivo Lindqvist have your email too?')
      ).toBeVisible();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: answer }));
      });
      expect(post).toHaveBeenCalledTimes(answer === 'Yes, Share It' ? 2 : 1);
      if (answer === 'Yes, Share It')
        expect(post).toHaveBeenLastCalledWith(
          '/api/notifications/preferences',
          expect.objectContaining({
            method: 'PATCH',
            body: JSON.stringify({
              artist_id: answer,
              email: 'nora@example.com',
              artist_email_opt_in: true,
            }),
          })
        );
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  );
  it('turns the page on for the email the link confirmed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          state: 'confirmed',
          email: 'nora@example.com',
          receipt: 'status',
        })
      )
    );
    const setSubscribedChannels = vi.fn();
    const setState = vi.fn();
    window.history.replaceState({}, '', '/ivo#confirm-updates=fixture');
    render(
      <ProfileNotificationsContext.Provider
        value={{
          ...PROFILE_STORY_NOTIFICATIONS,
          setSubscribedChannels,
          setState,
        }}
      >
        <SubscriptionConfirmedBanner artistId='page-on' />
      </ProfileNotificationsContext.Provider>
    );
    expect(setState).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Turn On Alerts' }));
    });
    expect(setState).toHaveBeenCalledWith('success');
    expect(setSubscribedChannels.mock.lastCall?.[0]({ sms: true })).toEqual({
      sms: true,
      email: true,
    });
  });

  it('skips the question when the artist is not ready', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          state: 'confirmed',
          canShare: false,
          email: 'nora@example.com',
        })
      )
    );
    window.history.replaceState({}, '', '/ivo#confirm-updates=new');
    render(<SubscriptionConfirmedBanner artistId='private' />);
    await act(async () => {
      fireEvent.click(screen.getByText('Turn On Alerts'));
    });
    expect(screen.getByText('Alerts are on')).toBeVisible();
    expect(screen.queryByText('Yes, Share It')).toBeNull();
  });
  it('does not trust a query parameter as proof for an artist', () => {
    window.history.replaceState({}, '', '/lunarfern?subscribed=confirmed');
    render(<SubscriptionConfirmedBanner artistId='no-receipt' />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('checks on return and on a fresh mount without storing a contact or management credential', async () => {
    const post = vi.fn(async () => Response.json({ state: 'confirmed' }));
    vi.stubGlobal('fetch', post);
    render(<SubscriptionConfirmedBanner artistId='two' />);
    act(() =>
      rememberSignup(
        'two',
        {
          success: true,
          message: '',
          durationMs: 1,
          emailDispatched: true,
          confirmationReceipt: 'only-status',
          pendingConfirmation: true,
        },
        vi.fn()
      )
    );
    const pending = screen.getByRole('status');
    expect(pending).toHaveTextContent('Check your email');
    expect(pending).not.toHaveTextContent('You’re on the list');
    expect(pending).toHaveAttribute('data-variant', 'info');
    expect(pending).toHaveClass('bg-surface-1', 'border-default');
    expect(pending.querySelector('.lucide-circle-check')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send Again' })).toBeNull();
    act(() => vi.advanceTimersByTime(30000));
    expect(screen.getByRole('button', { name: 'Send Again' })).toBeEnabled();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(screen.getByRole('status')).toHaveTextContent('Alerts are on');
    cleanup();
    sessionStorage.setItem('fan-confirmation:three', 'only-status');
    await act(async () => {
      render(<SubscriptionConfirmedBanner artistId='three' />);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Alerts are on');
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('offers a way to change or resend after a reload, without the address (JOV-18361)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ state: 'pending' }))
    );
    sessionStorage.setItem('fan-confirmation:four', 'only-status');
    await act(async () => {
      render(<SubscriptionConfirmedBanner artistId='four' />);
    });
    expect(
      screen.getByRole('link', { name: 'Change Or Send Again' })
    ).toHaveAttribute('href', '?mode=subscribe');
    expect(sessionStorage).toHaveLength(1);
  });

  it('never claims a signup succeeded when the email was not sent', () => {
    render(<SubscriptionConfirmedBanner artistId='send-failure' />);
    act(() =>
      rememberSignup(
        'send-failure',
        {
          success: true,
          message: '',
          durationMs: 1,
          emailDispatched: false,
          confirmationReceipt: 'unavailable',
          pendingConfirmation: true,
        },
        vi.fn()
      )
    );
    expect(sessionStorage.getItem('fan-confirmation:send-failure')).toBeNull();
    const failure = screen.getByRole('status');
    expect(failure).not.toHaveTextContent('You’re on the list');
    expect(failure).toHaveTextContent('We couldn’t send the email');
    expect(screen.getByRole('button', { name: 'Send Again' })).toBeEnabled();
    expect(failure).not.toHaveAttribute('data-variant', 'success');
  });

  it('renders nothing when the confirmation query is absent', () => {
    render(<SubscriptionConfirmedBanner />);

    expect(screen.queryByText(/Alerts are on/)).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('subscription-confirmed-banner-viewport')
    ).not.toBeInTheDocument();
  });

  it('overlays the confirmation out of flow until manual dismissal', async () => {
    // Regression (JOV-6454): the banner used to render an in-flow spacing
    // wrapper after first paint, pushing the profile down and pulling it
    // back up on dismissal — two layout shifts on the post-subscribe visit.
    sessionStorage.setItem('fan-confirmation:overlay', 'read-only');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ state: 'confirmed' }))
    );
    render(
      <div>
        <p>Profile</p>
        <SubscriptionConfirmedBanner artistId='overlay' />
      </div>
    );

    await act(async () => {});

    const viewport = screen.getByTestId(
      'subscription-confirmed-banner-viewport'
    );
    expect(viewport.className).toContain('absolute');
    expect(viewport.className).toContain('pointer-events-none');
    expect(document.querySelector('.shrink-0.pb-3')).not.toBeInTheDocument();

    const banner = screen.getByTestId('subscription-confirmed-banner');
    expect(banner).toHaveAttribute('data-variant', 'success');
    expect(banner.className).toContain('pointer-events-auto');
    expect(banner.className).toContain('bg-success-subtle');
    expect(banner.className).not.toMatch(/bg-green-|border-green-|text-green-/);

    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(screen.getByText(/Alerts are on/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByText(/Alerts are on/)).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('subscription-confirmed-banner-viewport')
    ).not.toBeInTheDocument();
    expect(document.querySelector('.shrink-0.pb-3')).not.toBeInTheDocument();
  });

  it('announces the confirmation without axe violations and dismisses on press', async () => {
    sessionStorage.setItem('fan-confirmation:accessible', 'read-only');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ state: 'confirmed' }))
    );
    const { container } = render(
      <SubscriptionConfirmedBanner artistId='accessible' />
    );
    await act(async () => {});

    expect(screen.getByRole('status')).toHaveTextContent('Alerts are on');
    vi.useRealTimers();
    await expectNoA11yViolations(container);

    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps the source on the canonical banner instead of raw green palette classes', () => {
    const source = readFileSync(sourcePath, 'utf8');
    expect(source).toContain('Banner');
    expect(source).not.toMatch(/bg-green-|border-green-|text-green-/);
  });
});
