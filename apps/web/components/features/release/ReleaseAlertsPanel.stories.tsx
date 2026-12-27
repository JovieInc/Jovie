import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { RELEASE_ALERTS_ARTIST } from './ReleaseAlerts.stories';
import { ReleaseAlertsPanel } from './ReleaseAlertsPanel';

const meta = {
  title: 'Features/Release/ReleaseAlertsPanel',
  component: ReleaseAlertsPanel,
  parameters: { layout: 'fullscreen' },
  args: {
    artist: RELEASE_ALERTS_ARTIST,
    releaseId: 'demo-release',
    openRequest: 1,
    onStatusChange: () => {},
    onClosed: () => {},
  },
  // The sheet opens over a page, never on its own.
  decorators: [
    Story => (
      <div className='min-h-dvh bg-surface-0'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ReleaseAlertsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The sheet as it opens from a song page. */
export const Default: Story = {};

/** Loaded to look a fan up; nothing shows until they ask. */
export const Empty: Story = { args: { openRequest: 0 } };

export const LongContent: Story = {
  args: {
    artist: {
      ...RELEASE_ALERTS_ARTIST,
      name: 'An Artist With An Unusually Long Stage Name That Wraps',
    },
  },
};
