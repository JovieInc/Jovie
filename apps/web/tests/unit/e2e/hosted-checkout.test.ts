import type { Frame, Page } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import { fillStripeInput } from '../../e2e/helpers/hosted-checkout';

const SELECTOR = 'input[name="cardNumber"]';

function checkoutFrame(
  input: {
    count: () => Promise<number>;
    isVisible: () => Promise<boolean>;
    fill: (value: string) => Promise<void>;
  },
  isDetached = () => false
): Frame {
  return {
    isDetached,
    locator: () => ({
      filter: () => ({
        first: () => input,
      }),
    }),
  } as unknown as Frame;
}

describe('hosted Stripe Sandbox fields', () => {
  it.each(['lookup', 'fill'])(
    'continues on the replacement frame when the original detaches during %s',
    async phase => {
      let detached = false;
      const detach = async () => {
        detached = phase === 'fill';
        const operation = phase === 'lookup' ? 'count' : 'fill';
        throw new Error(`locator.${operation}: Frame was detached`);
      };
      const nextFill = vi.fn().mockResolvedValue(undefined);
      const first = checkoutFrame(
        {
          count: phase === 'lookup' ? detach : async () => 1,
          isVisible: phase === 'lookup' ? detach : async () => true,
          fill: phase === 'fill' ? detach : vi.fn(),
        },
        () => detached
      );
      const replacement = checkoutFrame({
        count: async () => 1,
        isVisible: async () => true,
        fill: nextFill,
      });
      const frames = vi
        .fn()
        .mockReturnValueOnce([first])
        .mockReturnValue([replacement]);
      const page = { frames } as unknown as Page;

      await fillStripeInput(page, SELECTOR, 'synthetic field value');

      expect(frames).toHaveBeenCalledTimes(2);
      expect(nextFill).toHaveBeenCalledExactlyOnceWith('synthetic field value');
    }
  );

  it('surfaces a field error from a still-attached frame', async () => {
    const error = new Error('Stripe input refused the fill');
    const fill = vi.fn().mockRejectedValue(error);
    const frame = checkoutFrame({
      count: async () => 1,
      isVisible: async () => true,
      fill,
    });

    await expect(
      fillStripeInput(
        { frames: () => [frame] } as unknown as Page,
        SELECTOR,
        'value'
      )
    ).rejects.toThrow(error);
    expect(fill).toHaveBeenCalledTimes(1);
  });

  it('opens the ordinary Card choice once when the card form is closed', async () => {
    let formOpen = false;
    const fill = vi.fn();
    const click = vi.fn(async () => {
      formOpen = true;
    });
    const choice = {
      or: () => choice,
      and: () => choice,
      filter: () => choice,
      count: async () => Number(!formOpen),
      isEnabled: async () => true,
      click,
    };
    const input = checkoutFrame({
      count: async () => Number(formOpen),
      isVisible: async () => formOpen,
      fill,
    });
    const frame = {
      ...input,
      url: () => 'https://checkout.stripe.com/fixture',
      locator: (selector: string) => {
        if (selector === SELECTOR) return input.locator(selector);
        if (selector.startsWith('input[autocomplete'))
          return { filter: () => ({ count: async () => 0 }) };
        return choice;
      },
      getByRole: () => choice,
    };
    const page = {
      frames: () => [frame],
      url: frame.url,
    } as unknown as Page;

    const field = { name: 'card number', autocomplete: 'cc-number' } as const;
    await fillStripeInput(page, SELECTOR, 'first fixture', field);
    await fillStripeInput(page, SELECTOR, 'second fixture', field);

    expect(click).toHaveBeenCalledTimes(1);
    expect(fill.mock.calls).toEqual([['first fixture'], ['second fixture']]);
  });

  it('fills the ordinary autocomplete field only on a Stripe frame', async () => {
    const trustedFill = vi.fn();
    const unrelatedFill = vi.fn();
    const frameWithField = (origin: string, fill: typeof trustedFill) => {
      const named = checkoutFrame({
        count: async () => 0,
        isVisible: async () => false,
        fill: vi.fn(),
      });
      return {
        ...named,
        url: () => `${origin}/fixture`,
        locator: (selector: string) =>
          selector === 'input[autocomplete~="cc-number"]'
            ? {
                filter: () => ({
                  count: async () => 1,
                  isEnabled: async () => true,
                  fill,
                }),
              }
            : named.locator(selector),
      };
    };
    const page = {
      url: () => 'https://checkout.stripe.com/fixture',
      frames: () => [
        frameWithField('https://other.example', unrelatedFill),
        frameWithField('https://js.stripe.com', trustedFill),
      ],
    } as unknown as Page;

    await fillStripeInput(page, SELECTOR, 'fixture value', {
      name: 'card number',
      autocomplete: 'cc-number',
    });

    expect(trustedFill).toHaveBeenCalledExactlyOnceWith('fixture value', {
      timeout: 2_000,
    });
    expect(unrelatedFill).not.toHaveBeenCalled();
  });
});
