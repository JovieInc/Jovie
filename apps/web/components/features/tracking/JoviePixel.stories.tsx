import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { JoviePixel } from './JoviePixel';

/** Storybook has no /api/px, so accept the beacon without sending it. */
function stubBeacon() {
  Object.defineProperty(navigator, 'sendBeacon', {
    configurable: true,
    value: () => true,
  });
  return () => {
    Reflect.deleteProperty(navigator, 'sendBeacon');
  };
}

const meta = {
  title: 'Tracking/JoviePixel',
  component: JoviePixel,
  beforeEach: stubBeacon,
  decorators: [
    Story => (
      <>
        <p className='p-6 text-sm text-secondary-token'>
          Renderless: records profile visits and link clicks.
        </p>
        <Story />
      </>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'Renderless first-party event collector. The story certifies its mounted, idle state; interaction behavior is covered by component tests.',
      },
    },
  },
} satisfies Meta<typeof JoviePixel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Mounted: Story = {
  args: { profileId: '00000000-0000-4000-8000-000000000001' },
};
