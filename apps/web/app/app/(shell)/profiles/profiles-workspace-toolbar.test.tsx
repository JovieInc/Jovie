import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE_TOOLBAR_ACTION_BUTTON_CLASS } from '@/components/molecules/page-toolbar-classes';
import { ARTIST_VISIBILITY_OFFER, toCents } from '@/lib/config/plan-prices';
import { queryKeys } from '@/lib/queries/keys';
import { ProfilesWorkspace } from './ProfilesWorkspace';
import { dataWithConnector } from './profiles-workspace-fixtures';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: vi.fn(),
}));

function createQueryClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const offer = ARTIST_VISIBILITY_OFFER.pro;
  client.setQueryData(queryKeys.billing.pricingOptions(), {
    priceLock: null,
    options: [
      {
        priceId: 'price_profiles',
        plan: 'pro',
        amount: toCents(offer.monthlyUsd),
        currency: offer.currency,
        interval: offer.interval,
        description: offer.displayName,
      },
    ],
  });
  return client;
}

describe('ProfilesWorkspace toolbar', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise(() => {})
    );
  });

  it('uses canonical PageToolbar action chrome and mobile wrap layout', () => {
    render(
      <QueryClientProvider client={createQueryClient()}>
        <TooltipProvider>
          <ProfilesWorkspace
            scope={{
              actorId: 'test-actor',
              workspaceId: 'test-workspace',
              target: 'creator',
            }}
            data={dataWithConnector}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );

    const toolbar = screen.getByTestId('connections-workspace-toolbar');
    const toolbarActionToken = PAGE_TOOLBAR_ACTION_BUTTON_CLASS.split(/\s+/)[0];
    for (const name of [/Review Suggestions/, 'Add Profile Or Site']) {
      const button = within(toolbar).getByRole('button', { name });
      expect(button.className).toContain(toolbarActionToken);
    }
    expect(toolbar).toHaveClass('max-sm:flex-wrap');
    expect(toolbar.className).not.toContain('max-sm:flex-col');
  });
});
