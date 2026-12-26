import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchMock, searchParamsMock, useBillingStatusQueryMock } = vi.hoisted(
  () => ({
    fetchMock: vi.fn(),
    searchParamsMock: vi.fn(() => new URLSearchParams()),
    useBillingStatusQueryMock: vi.fn(),
  })
);

vi.stubGlobal('fetch', fetchMock);

vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParamsMock(),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
  }: {
    readonly children: React.ReactNode;
    readonly href: string;
  }) => <a href={href}>{children}</a>,
}));

vi.mock('@/components/atoms/Confetti', () => ({
  ConfettiOverlay: () => null,
}));

vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({ children }: { readonly children?: string }) => (
    <button type='button'>{children}</button>
  ),
}));

vi.mock('@/components/organisms/billing/UpgradeProfilePreview', () => ({
  UpgradeProfilePreview: () => <div data-testid='upgrade-profile-preview' />,
}));

vi.mock('@/lib/analytics', () => ({
  page: vi.fn(),
  track: vi.fn(),
}));

vi.mock('@/lib/queries', () => ({
  useBillingStatusQuery: useBillingStatusQueryMock,
}));

import { CheckoutSuccessClient } from './CheckoutSuccessClient';

function appendHiddenRecoveryCopy(): HTMLDivElement {
  const streamed = document.createElement('div');
  streamed.hidden = true;
  streamed.id = 'S:0';
  streamed.innerHTML =
    '<main><div data-testid="checkout-success-recovery">We couldn\'t check your payment yet</div></main>';
  document.body.appendChild(streamed);
  return streamed;
}

function recoveryCount(): number {
  return document.querySelectorAll('[data-testid="checkout-success-recovery"]')
    .length;
}

describe('CheckoutSuccessClient recovery region', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    searchParamsMock.mockReset();
    searchParamsMock.mockReturnValue(new URLSearchParams());
    useBillingStatusQueryMock.mockReset();
    useBillingStatusQueryMock.mockReturnValue({
      data: { isPro: false, plan: null },
      isLoading: false,
      isFetched: true,
      error: null,
    });
  });

  it('keeps one recovery region when a hidden streamed copy is already in the document', async () => {
    const streamed = appendHiddenRecoveryCopy();
    try {
      render(<CheckoutSuccessClient />);
      expect(
        await screen.findByRole('heading', {
          name: "We couldn't check your payment yet",
        })
      ).toBeInTheDocument();

      await waitFor(() => {
        expect(recoveryCount()).toBe(1);
      });
      expect(
        document
          .querySelector('[data-testid="checkout-success-recovery"]')
          ?.closest('[hidden]')
      ).toBeNull();
    } finally {
      streamed.remove();
    }
  });

  it('drops a hidden streamed copy that arrives after the live recovery region', async () => {
    render(<CheckoutSuccessClient />);
    expect(
      await screen.findByRole('heading', {
        name: "We couldn't check your payment yet",
      })
    ).toBeInTheDocument();
    expect(recoveryCount()).toBe(1);

    const streamed = appendHiddenRecoveryCopy();
    try {
      expect(recoveryCount()).toBe(2);
      await waitFor(() => {
        expect(recoveryCount()).toBe(1);
      });
      expect(
        document
          .querySelector('[data-testid="checkout-success-recovery"]')
          ?.closest('[hidden]')
      ).toBeNull();
    } finally {
      streamed.remove();
    }
  });
});
