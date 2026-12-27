import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseResultsBreakdown } from './ReleaseResultsBreakdown';

const meta = {
  title: 'Organisms/ReleaseSidebar/ReleaseResultsBreakdown',
  component: ReleaseResultsBreakdown,
  args: {
    release: { providers: [] },
    report: {
      timeZone: 'Europe/Stockholm',
      complete: true,
      throughDay: 7,
      taps: [
        { provider: 'spotify', taps: 412 },
        { provider: 'apple_music', taps: 187 },
        { provider: 'youtube_music', taps: 96 },
        { provider: 'soundcloud', taps: 31 },
        { provider: 'tidal', taps: 8 },
      ],
    },
  },
} satisfies Meta<typeof ReleaseResultsBreakdown>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Pricing: Story = { args: { showTimeZone: false } };
export const Dashboard: Story = {};
export const Empty: Story = {
  args: { report: { ...meta.args.report, taps: [] } },
};
export const LongContent: Story = {
  args: {
    report: {
      ...meta.args.report,
      timeZone: 'America/Argentina/Buenos_Aires',
      taps: [{ provider: 'youtube_music', taps: 123456789 }],
    },
  },
};
export const RtlOverflow: Story = {
  ...LongContent,
  decorators: [
    Story => (
      <div dir='rtl' className='w-64'>
        <Story />
      </div>
    ),
  ],
};
