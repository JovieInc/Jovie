import type {
  CaptainReading,
  FactoryReadings,
} from '@/lib/hud/factory-band/contract';
import { measuredCount } from '@/lib/ovie/shipping-state/contract';
import type { ShippingStateView } from '@/lib/ovie/shipping-state-client';
import { cockpitShipping } from './hud-cockpit';

/** Invented readings for factory band tests and stories. Nothing here is real. */
export const FACTORY_NOW = Date.parse('2026-03-02T18:00:00.000Z');

export function minutesBefore(minutes: number): string {
  return new Date(FACTORY_NOW - minutes * 60_000).toISOString();
}

export const factoryCaptains: Extract<CaptainReading, { state: 'read' }> = {
  state: 'read',
  readAt: minutesBefore(12),
  writer: 'capy-automation',
  captains: [
    {
      name: 'Harbor',
      thread: 'DEMO-101',
      status: 'working',
      model: 'example/model-large',
      lastTurnAt: minutesBefore(14),
      item: 'Tidy the sample settings page',
      blocker: null,
    },
    {
      name: 'Lantern',
      thread: 'DEMO-102',
      status: 'waiting',
      model: 'example/model-small',
      lastTurnAt: minutesBefore(48),
      item: 'Refresh the sample email footer',
      blocker: 'Needs a sample logo',
    },
    {
      name: 'Meadow',
      thread: 'DEMO-103',
      status: 'failed',
      model: null,
      lastTurnAt: minutesBefore(190),
      item: null,
      blocker: 'The sample plan ran out',
    },
    {
      name: 'Orchard',
      thread: 'DEMO-104',
      status: 'idle',
      model: 'example/model-small',
      lastTurnAt: null,
      item: null,
      blocker: null,
    },
  ],
};

export const factoryReadings: FactoryReadings = {
  linearReadAt: minutesBefore(1),
  captains: factoryCaptains,
  design: { done: 14, total: 40 },
  waiting: {
    count: 2,
    more: false,
    titles: [
      { identifier: 'DEMO-1', title: 'Pick the sample cover colour' },
      { identifier: 'DEMO-2', title: 'Approve the sample help text' },
    ],
  },
  plans: [
    {
      id: 'sample-a',
      label: 'Sample plan A',
      remainingPercent: 62,
      resetsAt: new Date(FACTORY_NOW + 3 * 86_400_000).toISOString(),
      observedAt: minutesBefore(20),
      fresh: true,
    },
    {
      id: 'sample-b',
      label: 'Sample plan B',
      remainingPercent: 8,
      resetsAt: minutesBefore(60),
      observedAt: minutesBefore(9 * 24 * 60),
      fresh: false,
    },
  ],
};

export function factoryShipping(lastMergeMinutes = 6): ShippingStateView {
  return {
    ...cockpitShipping,
    connection: 'connected',
    sources: {
      'github-merges': {
        state: 'fresh',
        code: null,
        lastSuccessAt: minutesBefore(1),
      },
      'github-native-merge-queue': {
        state: 'fresh',
        code: null,
        lastSuccessAt: minutesBefore(1),
      },
    },
    delivery: {
      ...cockpitShipping.delivery,
      merges: {
        ...cockpitShipping.delivery.merges,
        today: measuredCount(3),
        recent: [0, 35, 90].map((later, index) => ({
          repo: 'ExampleOrg/sample',
          number: 300 - index,
          title: `Sample change ${index + 1}`,
          url: `https://example.com/sample/${300 - index}`,
          mergedAt: minutesBefore(lastMergeMinutes + later),
        })),
      },
    },
  };
}
