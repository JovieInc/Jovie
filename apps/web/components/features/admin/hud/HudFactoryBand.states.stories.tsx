import '@/app/globals.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { createEmptyShippingStateView } from '@/lib/ovie/shipping-state-client';
import {
  FACTORY_NOW,
  factoryCaptains,
  factoryReadings,
  factoryShipping,
} from '@/tests/fixtures/hud-factory-band';
import {
  HudFactoryBandView,
  type HudFactoryBandViewProps,
} from './HudFactoryBand';

const LONG =
  'A very long sample sentence that keeps going well past the width of its row so the band has to shorten it without pushing anything else out of place';

const meta = {
  title: 'Features/Admin/Hud/HudFactoryBand States',
  component: HudFactoryBandView,
  args: {
    readings: factoryReadings,
    shipping: factoryShipping(),
    accessMode: 'admin',
    now: FACTORY_NOW,
  },
  parameters: { layout: 'padded' },
} satisfies Meta<typeof HudFactoryBandView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Fresh readings that hold nothing: no questions, no plans, no merges. */
export const EmptyReadings: Story = {
  args: {
    readings: {
      ...factoryReadings,
      design: { done: 0, total: 0 },
      waiting: { count: 0, more: false, titles: [] },
      plans: [],
    },
    shipping: createEmptyShippingStateView(),
  },
};

/** Linear cannot be reached and the shipping feed is down. */
export const ErrorSourcesDown: Story = {
  args: {
    readings: {
      ...factoryReadings,
      linearReadAt: null,
      captains: { state: 'unavailable', lastReadAt: null },
      design: null,
      waiting: null,
    },
    shipping: { ...factoryShipping(), connection: 'disconnected' },
  },
};

/** The shipping feed refuses this screen; the rest still shows. */
export const PermissionDeniedShipping: Story = {
  args: {
    shipping: {
      ...createEmptyShippingStateView(),
      connection: 'unauthorized',
    },
  },
};

const longArgs = {
  readings: {
    ...factoryReadings,
    captains: {
      ...factoryCaptains,
      captains: factoryCaptains.captains.map(captain => ({
        ...captain,
        name: `${captain.name} with a long sample name`,
        item: LONG,
        blocker: LONG,
      })),
    },
    waiting: {
      count: 50,
      more: true,
      titles: Array.from({ length: 50 }, (_, index) => ({
        identifier: `DEMO-${index + 1}`,
        title: `${index + 1}. ${LONG}`,
      })),
    },
  },
} satisfies Partial<HudFactoryBandViewProps>;

function NarrowBand(args: HudFactoryBandViewProps) {
  return (
    <div className='w-80'>
      <HudFactoryBandView {...args} />
    </div>
  );
}

export const LongContent: Story = { args: longArgs };

export const LongContentNarrow: Story = { args: longArgs, render: NarrowBand };

function RtlBand(args: HudFactoryBandViewProps) {
  return (
    <div dir='rtl' lang='ar'>
      <HudFactoryBandView {...args} />
    </div>
  );
}

export const RtlBandOverflow: Story = { args: longArgs, render: RtlBand };
