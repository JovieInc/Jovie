import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OnboardingRenderFixture } from './OnboardingRenderFixture';

describe('onboarding source render fixtures', () => {
  it('opens step 1 with a blank artist query after the category answer', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <OnboardingRenderFixture surfaceId='onboarding-picker' />
        </TooltipProvider>
      </QueryClientProvider>
    );
    expect(
      await screen.findByRole('combobox', { name: 'Who are you?' })
    ).toHaveValue('');
    expect(
      screen.queryByRole('textbox', { name: 'Chat Message Input' })
    ).toBeNull();
    expect(
      screen.queryByRole('complementary', { name: 'Profile Preview' })
    ).toBeNull();
  });

  it('opens step 2 on the confirmed artist with real covers', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <OnboardingRenderFixture surfaceId='onboarding-music' />
        </TooltipProvider>
      </QueryClientProvider>
    );
    expect(await screen.findByText('Alex Rivers')).toBeVisible();
    expect(screen.getByRole('img', { name: 'Release 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'That’s Me' })).toBeEnabled();
  });

  it('opens step 3 on the suggested address', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <OnboardingRenderFixture surfaceId='onboarding-address' />
        </TooltipProvider>
      </QueryClientProvider>
    );
    expect(
      await screen.findByRole('textbox', { name: 'Your Address' })
    ).toHaveValue('alexrivers');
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
});
