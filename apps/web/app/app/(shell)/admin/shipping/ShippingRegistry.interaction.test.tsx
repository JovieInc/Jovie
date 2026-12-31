import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShippingRegistry } from './ShippingRegistry';

const view = {
  schema: 'jovie.shipping-registry/v1',
  fetchedAt: '2026-12-31T02:20:00.000Z',
  registryPath: '.github/factory/ratchets.json',
  registryEmittedAt: '2026-12-31T01:08:06.181Z',
  sections: [
    {
      id: 'merges',
      title: 'Merges',
      source: 'lanes gist',
      sourceAt: '2026-12-31T02:13:11.000Z',
      state: 'measured',
      fields: [
        {
          id: 'merges-per-hour-1h',
          label: 'Merges/h, last hour',
          value: '6',
          state: 'measured',
          source: 'lanes gist mergeThroughput.mergedPerHour',
          sourceAt: '2026-12-31T02:12:17.000Z',
          window: 'trailing 1 hour',
          reason: null,
        },
      ],
    },
  ],
};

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
