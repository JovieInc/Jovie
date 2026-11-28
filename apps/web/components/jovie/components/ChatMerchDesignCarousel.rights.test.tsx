import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatMerchDesignCarousel } from './ChatMerchDesignCarousel';
import { result } from './ChatMerchDesignCarousel.fixtures';

const mutateMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/queries', () => ({
  useConfirmChatMerchActionMutation: () => ({ mutate: mutateMock }),
}));

describe('ChatMerchDesignCarousel rights check', () => {
  beforeEach(() => mutateMock.mockReset());

  it('asks the artist to confirm the rights before Publish appears', async () => {
    const user = userEvent.setup();
    const attestation =
      'I own or control the rights to sell merch made from “Static Bloom”.';
    mutateMock.mockImplementation(
      (
        input?: { action: string },
        callbacks?: { onSuccess: (response: Record<string, unknown>) => void }
      ) => {
        if (!input || !callbacks) return;
        if (input.action === 'products') {
          callbacks.onSuccess({
            success: true,
            products: [
              {
                catalogProductId: 71,
                productName: 'Unisex Staple T-Shirt',
                productType: 't-shirt',
                colorway: 'Black',
              },
            ],
          });
          return;
        }
        if (input.action === 'select') {
          callbacks.onSuccess({
            success: true,
            merchCardId: '00000000-0000-4000-8000-000000000020',
            status: 'draft',
            selectedOptionId: result.designs[0].id,
            title: 'Signal Vintage',
            publicUrl: null,
            publishBlockedReasons: ['Confirm you own the rights.'],
            rightsCheck: {
              required: true,
              releaseTitle: 'Static Bloom',
              attestation,
            },
            product: {
              productType: 't-shirt',
              productName: 'Unisex Staple T-Shirt',
              colorway: 'Black',
              artworkUrl: 'https://blob.example.com/one.png',
              mockupUrl: null,
              mockupStatus: 'pending',
              retailPrice: '$30.00',
              artistProfit: '$10.00',
              publishEligible: false,
            },
          });
          return;
        }
        if (input.action === 'confirm_rights') {
          callbacks.onSuccess({
            success: true,
            merchCardId: '00000000-0000-4000-8000-000000000020',
            rightsConfirmed: true,
            publishBlockedReasons: [],
            publishEligible: true,
          });
        }
      }
    );

    render(
      <ChatMerchDesignCarousel
        result={result}
        profileId='00000000-0000-4000-8000-000000000001'
      />
    );
    await user.click(screen.getAllByRole('button', { name: 'Select' })[0]);
    await user.click(
      screen.getByRole('button', { name: 'Unisex Staple T-Shirt' })
    );

    expect(screen.getByText(attestation)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Publish to profile' })
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'I own these rights' })
    );
    expect(mutateMock).toHaveBeenCalledWith(
      {
        profileId: '00000000-0000-4000-8000-000000000001',
        merchCardId: '00000000-0000-4000-8000-000000000020',
        action: 'confirm_rights',
      },
      expect.any(Object)
    );
    expect(screen.queryByText(attestation)).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Publish to profile' })
    ).toBeEnabled();
  });
});
