import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FounderFunnelEvidenceRenderFixture } from './FounderFunnelEvidenceRenderFixture';

const OBSERVED_AT = '2026-12-02T00:00:00.000Z';

describe('founder funnel render evidence', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('renders the verified claims gap and chat rate, but no unmeasured rates', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(OBSERVED_AT));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { rerender } = render(
      <QueryClientProvider client={new QueryClient()}>
        <FounderFunnelEvidenceRenderFixture
          observedAt={OBSERVED_AT}
          captureState='observed'
        />
      </QueryClientProvider>
    );
    const growth = within(screen.getByTestId('founder-funnel-growth'));
    expect(growth.getByTestId('founder-funnel-stage-paid')).toHaveTextContent(
      'Subscription reference'
    );
    const ops = within(screen.getByTestId('hud-bottlenecks'));
    expect(ops.getByText('Signups without a claimed profile')).toBeVisible();
    expect(
      ops.getByText(/25 accounts without a recorded owned claim/)
    ).toBeVisible();
    expect(ops.queryByText(/users lost/)).not.toBeInTheDocument();

    const fresh = screen.getByTestId('founder-funnel-chat-observed');
    const rates = (element: HTMLElement) =>
      Array.from(element.querySelectorAll('[data-funnel-rate]'))
        .map(node => node.textContent?.trim())
        .filter(Boolean);
    expect(rates(fresh)).toEqual(['· 75%']);
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <FounderFunnelEvidenceRenderFixture
          observedAt={OBSERVED_AT}
          captureState='unknown'
        />
      </QueryClientProvider>
    );
    const stale = screen.getByTestId('founder-funnel-chat-unknown');
    expect(screen.getByTestId('hud-bottlenecks')).toHaveTextContent(
      'No bottlenecks detected.'
    );
    expect(rates(stale)).toEqual([]);
    expect(
      within(stale).getByTestId('chat-ops-data-card-state')
    ).toHaveAttribute('data-state', 'unknown');
    expect(stale).not.toHaveTextContent('3,255');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
