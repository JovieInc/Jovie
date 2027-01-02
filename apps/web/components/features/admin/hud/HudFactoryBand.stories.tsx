import '@/app/globals.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  FACTORY_NOW,
  factoryCaptains,
  factoryReadings,
  factoryShipping,
  minutesBefore,
} from '@/tests/fixtures/hud-factory-band';
import { HudFactoryBandView } from './HudFactoryBand';

const meta = {
  title: 'Features/Admin/Hud/HudFactoryBand',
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

export const Default: Story = {};

/** The last captain reading is older than 90 minutes. */
export const StaleReading: Story = {
  args: {
    readings: {
      ...factoryReadings,
      captains: { ...factoryCaptains, readAt: minutesBefore(130) },
    },
  },
};

/** The watchdog has never posted a reading. */
export const MissingReading: Story = {
  args: {
    readings: {
      ...factoryReadings,
      captains: { state: 'missing', lastReadAt: null },
    },
  },
};

/** The comment is there but does not match the schema. */
export const UnreadableReading: Story = {
  args: {
    readings: {
      ...factoryReadings,
      captains: { state: 'unreadable', lastReadAt: minutesBefore(75) },
    },
  },
};

/** Ops answered without any factory readings. */
export const NoReadings: Story = { args: { readings: undefined } };

/** The kiosk link: counts and states, no titles or messages. */
export const Kiosk: Story = { args: { accessMode: 'kiosk' } };
