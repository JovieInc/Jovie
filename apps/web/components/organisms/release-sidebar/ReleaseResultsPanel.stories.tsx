import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseResultsSummary } from './ReleaseResultsPanel';

const report = {
  timeZone: 'America/New_York',
  complete: true,
  throughDay: 7,
  taps: [
    { provider: 'spotify', taps: 68 },
    { provider: 'apple_music', taps: 23 },
  ],
};

const meta = {
  title: 'Organisms/ReleaseSidebar/ReleaseResultsPanel',
  component: ReleaseResultsSummary,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-80 bg-surface-1 p-3'>
        <Story />
      </div>
    ),
  ],
  args: {
    release: { id: 'song', providers: [] },
    report,
  },
} satisfies Meta<typeof ReleaseResultsSummary>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Full: Story = {};
export const Partial: Story = {
  args: {
    report: {
      ...report,
      complete: false,
      throughDay: 2,
      taps: [{ provider: 'spotify', taps: 1 }],
    },
  },
};
export const Empty: Story = { args: { report: { ...report, taps: [] } } };
