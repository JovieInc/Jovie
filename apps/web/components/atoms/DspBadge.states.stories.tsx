import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DspStatusBadgeStack, type DspStatusEntry } from './DspBadge';

const live: DspStatusEntry = {
  id: 'spotify',
  label: 'Spotify',
  status: 'live',
};
const pending: DspStatusEntry = {
  id: 'apple_music',
  label: 'Apple Music',
  status: 'pending',
};
const failed: DspStatusEntry = {
  id: 'youtube_music',
  label: 'YouTube Music',
  status: 'error',
};
const missing: DspStatusEntry = {
  id: 'tidal',
  label: 'TIDAL',
  status: 'missing',
};

const meta = {
  title: 'Atoms/DspBadge/States',
  component: DspStatusBadgeStack,
  parameters: { layout: 'centered' },
  args: { entries: [live] },
} satisfies Meta<typeof DspStatusBadgeStack>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Links still resolving show the warning tone and say Pending in the list. */
export const Loading: Story = {
  args: {
    entries: [
      pending,
      { ...pending, id: 'amazon_music', label: 'Amazon Music' },
    ],
  },
};

/** A release with no DSPs renders nothing, so the cell stays blank. */
export const Empty: Story = { args: { entries: [] } };

export const Error: Story = { args: { entries: [failed, live] } };

/** Live first, then pending and failed, then missing, faded, behind +N. */
export const Partial: Story = {
  args: { entries: [missing, failed, pending, live], maxVisible: 2 },
};

export const LongContent: Story = {
  args: {
    entries: [
      {
        ...live,
        label:
          'A Distribution Partner With An Exceptionally Long Display Name That Wraps',
      },
      missing,
    ],
  },
};

export const Rtl: Story = {
  args: { entries: [{ ...live, label: 'سبوتيفاي' }, missing] },
  decorators: [
    function WithRtl(StoryComponent) {
      return (
        <div dir='rtl'>
          <StoryComponent />
        </div>
      );
    },
  ],
};

export const Offline: Story = {
  args: { entries: [failed, pending] },
};
