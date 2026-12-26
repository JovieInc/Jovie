import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberSignup } from '@/lib/notifications/fan-confirmation-client';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SubscriptionConfirmedBanner } from './SubscriptionConfirmedBanner';

const sourcePath = resolve(__dirname, './SubscriptionConfirmedBanner.tsx');

describe('SubscriptionConfirmedBanner', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/tim');
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionStorage.clear();
    vi.useRealTimers();
    window.history.replaceState({}, '', '/');
  });

  it('waits for a tap before confirming, removes the fragment, then stays on the artist page', async () => {
    const post = vi.fn(async () =>
      Response.json({ state: 'confirmed', receipt: 'status' })
    );
    vi.stubGlobal('fetch', post);
    window.history.replaceState({}, '', '/tim#confirm-updates=fixture');
    render(<SubscriptionConfirmedBanner artistId='one' />);
    expect(location.hash).toBe('');
    expect(post).not.toHaveBeenCalled();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    );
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
    expect(location.pathname).toBe('/tim');
    act(() => vi.advanceTimersByTime(60000));
    expect(screen.getByRole('status')).toHaveTextContent('Notifications on!');
    expect(sessionStorage.getItem('fan-confirmation:one')).toBe('status');
  });

  it('explains how to replace an expired link without showing success', async () => {
    const post = vi.fn(async () =>
      Response.json({ state: 'invalid' }, { status: 400 })
    );
    vi.stubGlobal('fetch', post);
    window.history.replaceState({}, '', '/tim#confirm-updates=expired');
    render(<SubscriptionConfirmedBanner artistId='expired' />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'One tap to join the list.'
    );
    expect(post).not.toHaveBeenCalled();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Sign up again for a new link.'
    );
    expect(screen.queryByText('Notifications on!')).toBeNull();
    expect(sessionStorage.getItem('fan-confirmation:expired')).toBeNull();
  });

  it('handles a link opened in the current tab without requesting confirmation', () => {
    const post = vi.fn();
    vi.stubGlobal('fetch', post);
    render(<SubscriptionConfirmedBanner artistId='same-tab' />);
    window.history.replaceState({}, '', '/tim#confirm-updates=fixture');
    act(() => {
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(location.hash).toBe('');
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeVisible();
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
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
    expect(pending).toHaveTextContent('Check your email to confirm');
    expect(pending).not.toHaveTextContent('You’re on the list');
    expect(pending).toHaveAttribute('data-variant', 'info');
    expect(pending).toHaveClass('bg-surface-1', 'border-default');
    expect(pending.querySelector('.lucide-circle-check')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resend' })).toBeNull();
    act(() => vi.advanceTimersByTime(30000));
    expect(screen.getByRole('button', { name: 'Resend' })).toBeEnabled();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(screen.getByRole('status')).toHaveTextContent('Notifications on!');
    cleanup();
    sessionStorage.setItem('fan-confirmation:three', 'only-status');
    await act(async () => {
      render(<SubscriptionConfirmedBanner artistId='three' />);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Notifications on!');
    expect(post).toHaveBeenCalledTimes(2);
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
          pendingConfirmation: true,
        },
        vi.fn()
      )
    );
    const failure = screen.getByRole('status');
    expect(failure).not.toHaveTextContent('You’re on the list');
    expect(failure).toHaveTextContent('We couldn’t send the email');
    expect(failure).not.toHaveAttribute('data-variant', 'success');
  });

  it('renders nothing when the confirmation query is absent', () => {
    render(<SubscriptionConfirmedBanner />);

    expect(screen.queryByText(/Notifications on!/)).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('subscription-confirmed-banner-viewport')
    ).not.toBeInTheDocument();
  });

  it('overlays the confirmation out of flow until manual dismissal', async () => {
    // Regression (JOV-6454): the banner used to render an in-flow spacing
    // wrapper after first paint, pushing the profile down and pulling it
    // back up on dismissal — two layout shifts on the post-subscribe visit.
    window.history.replaceState({}, '', '/tim?subscribed=confirmed');
    render(
      <div>
        <p>Profile</p>
        <SubscriptionConfirmedBanner />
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
    expect(screen.getByText(/Notifications on!/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByText(/Notifications on!/)).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('subscription-confirmed-banner-viewport')
    ).not.toBeInTheDocument();
    expect(document.querySelector('.shrink-0.pb-3')).not.toBeInTheDocument();
  });

  it('announces the confirmation without axe violations and dismisses on press', async () => {
    window.history.replaceState({}, '', '/tim?subscribed=confirmed');
    const { container } = render(<SubscriptionConfirmedBanner />);
    await act(async () => {});

    expect(screen.getByRole('status')).toHaveTextContent('Notifications on!');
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
