import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OnboardingRenderFixture } from './OnboardingRenderFixture';
import { ONBOARDING_RESTORED_ARTWORK_URL } from './onboarding-confirmed-profile';

describe('onboarding source render fixtures', () => {
  it('renders the real chat picker with a blank artist query after the category answer', async () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <OnboardingRenderFixture surfaceId='onboarding-picker' />
        </TooltipProvider>
      </QueryClientProvider>
    );
    expect(
      await screen.findByRole('textbox', { name: 'Search Spotify artists' })
    ).toHaveValue('');
    expect(
      screen.getByRole('textbox', { name: 'Chat Message Input' })
    ).toBeVisible();
    expect(
      container.querySelector('.system-b-onboarding-preview-column')
    ).toBeEmptyDOMElement();
    expect(screen.queryByTestId('onboarding-profile-rail')).toBeNull();
    expect(screen.getByTestId('onboarding-start-step-rail')).toHaveAttribute(
      'data-active-step',
      'find'
    );
    expect(screen.queryByTestId('onboarding-profile-peek-strip')).toBeNull();
  });

  it('renders the retained waitlist artist search with an empty query', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <OnboardingRenderFixture surfaceId='onboarding-waitlist-artist-search' />
      </QueryClientProvider>
    );
    expect(
      screen.getByRole('combobox', { name: 'Search Spotify artists' })
    ).toHaveValue('');
  });

  it('renders the server-confirmed address only in the reserved fixture', () => {
    render(
      <OnboardingRenderFixture surfaceId='onboarding-waitlist-reserved' />
    );
    expect(
      screen.getByRole('heading', {
        name: 'Your handle is reserved. You’re on the waitlist.',
      })
    ).toBeVisible();
    expect(screen.getByText('jov.ie/alexrivers')).toBeVisible();
  });

  it('mounts the real intake at its first question without preseeded answers', () => {
    render(<OnboardingRenderFixture surfaceId='onboarding-intake-retry' />);
    expect(
      screen.getByRole('textbox', {
        name: 'What handle should people use to find you?',
      })
    ).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Send answer' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('restores a confirmed catalog separately from the active picker', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <OnboardingRenderFixture surfaceId='onboarding-restored' />
        </TooltipProvider>
      </QueryClientProvider>
    );
    // Settle the real lazy profile module before checking its fixture state.
    await act(async () => vi.dynamicImportSettled());
    const rail = await screen.findByTestId('onboarding-profile-rail');
    expect(rail).toHaveAttribute('data-preview-state', 'ready');
    expect(rail).toHaveAttribute('data-catalog-releases', '1');
    expect(screen.getByTestId('onboarding-start-step-rail')).toHaveAttribute(
      'data-active-step',
      'claim'
    );
    expect(
      within(rail).getByText('Take Me Over', { exact: true })
    ).toBeVisible();
    expect(
      within(rail).getByRole('img', { name: 'Take Me Over artwork' })
    ).toHaveAttribute('src', ONBOARDING_RESTORED_ARTWORK_URL);
    expect(
      screen.getByTestId('onboarding-profile-peek-strip')
    ).toHaveTextContent('Tim White');
    expect(
      screen.getByRole('textbox', { name: 'Chat Message Input' })
    ).toBeVisible();
    expect(
      screen.queryByRole('textbox', { name: 'Search Spotify artists' })
    ).toBeNull();
  });
});
