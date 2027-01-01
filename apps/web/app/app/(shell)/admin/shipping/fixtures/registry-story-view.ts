import type { ShippingRegistryView } from '@/lib/ovie/shipping-registry/fields';

const at = '2099-06-15T11:58:00.000Z';

export const shippingRegistryStoryView: ShippingRegistryView = {
  schema: 'jovie.shipping-registry/v1',
  fetchedAt: '2099-06-15T12:00:00.000Z',
  registryPath: '.github/factory/ratchets.json',
  registryEmittedAt: '2099-06-15T11:30:00.000Z',
  sections: [
    {
      id: 'merges',
      title: 'Merges',
      source: 'lanes gist',
      sourceAt: at,
      state: 'measured',
      fields: [
        {
          id: 'merges-per-hour-1h',
          label: 'Hourly Merge Rate',
          value: '6',
          state: 'measured',
          source: 'lanes gist mergeThroughput.mergedPerHour',
          sourceAt: at,
          window: 'trailing 1 hour',
          reason: null,
        },
      ],
    },
  ],
};
