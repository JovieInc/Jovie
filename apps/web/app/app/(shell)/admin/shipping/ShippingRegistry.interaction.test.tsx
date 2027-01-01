import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shippingRegistryStoryView } from './fixtures/registry-story-view';
import { ShippingRegistry } from './ShippingRegistry';

const view = shippingRegistryStoryView;

describe('ShippingRegistry', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps the last good values and warns when a refresh fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => view,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        json: async () => ({}),
      });
    vi.stubGlobal('fetch', fetchMock);

    render(<ShippingRegistry />);
    await waitFor(() => {
      expect(
        screen.getByTestId('shipping-field-merges-per-hour-1h')
      ).toHaveTextContent('6');
    });

    window.dispatchEvent(new Event('focus'));
    await waitFor(() => {
      expect(screen.getByTestId('shipping-registry-warning')).toHaveTextContent(
        'last good values'
      );
    });
    expect(
      screen.getByTestId('shipping-field-merges-per-hour-1h')
    ).toHaveTextContent('6');
  });
});
