import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { EntityChip } from './EntityChip';

const meta = {
  title: 'Jovie/EntityChip',
  component: EntityChip,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => (
      <div className='bg-base p-3'>
        <Story />
      </div>
    ),
  ],
  args: {
    data: {
      kind: 'release',
      id: 'rel_1',
      label: 'Midnight Drive',
    },
  },
} satisfies Meta<typeof EntityChip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Artist: Story = {
  args: {
    data: { kind: 'artist', id: 'artist_1', label: 'Example Artist' },
  },
};

/** Every accent group side by side: people, work and events. */
export const AllGroups: Story = {
  render: args => (
    <div className='flex flex-wrap gap-2'>
      <EntityChip
        {...args}
        data={{ kind: 'artist', id: 'a', label: 'Example Artist' }}
      />
      <EntityChip
        {...args}
        data={{ kind: 'release', id: 'r', label: 'Midnight Drive' }}
      />
      <EntityChip
        {...args}
        data={{ kind: 'track', id: 't', label: 'Daylight' }}
      />
      <EntityChip
        {...args}
        data={{ kind: 'event', id: 'e', label: 'Brooklyn Steel' }}
      />
    </div>
  ),
};

/** Inside a user bubble the chip inherits the bubble's ink. */
export const InUserBubble: Story = {
  args: { variant: 'transcript' },
  decorators: [
    function UserBubble(Story) {
      return (
        <div className='rounded-2xl bg-surface-2 p-3 text-primary-token'>
          <Story />
        </div>
      );
    },
  ],
};

export const Removable: Story = {
  args: {
    onRemove: fn(),
  },
};

export const WithThumbnail: Story = {
  args: {
    data: {
      kind: 'track',
      id: 'track_1',
      label: 'Daylight',
      thumbnail: 'https://placehold.co/32x32',
    },
  },
};

/** Partial: a track chip with no thumbnail falls back to the kind icon. */
export const PartialNoThumbnail: Story = {
  args: {
    data: { kind: 'track', id: 'track_2', label: 'Daylight' },
    variant: 'transcript',
  },
};

/** Long content: a label past the chip width truncates. */
export const LongContentTruncated: Story = {
  args: {
    data: {
      kind: 'release',
      id: 'rel_long',
      label:
        'Midnight Drive (Extended Club Mix featuring a very long list of guest artists)',
    },
    onRemove: fn(),
  },
  decorators: [
    function NarrowFrame(Story) {
      return (
        <div className='w-56'>
          <Story />
        </div>
      );
    },
  ],
};

/** Rtl: a right-to-left label keeps the remove button at the inline end. */
export const RtlLabel: Story = {
  args: {
    data: { kind: 'release', id: 'rel_rtl', label: 'قيادة منتصف الليل' },
    onRemove: fn(),
  },
  decorators: [
    function RtlFrame(Story) {
      return (
        <div dir='rtl'>
          <Story />
        </div>
      );
    },
  ],
};

/** Empty: a chip with no label shows its kind name instead of a blank pill. */
export const EmptyLabel: Story = {
  args: {
    data: { kind: 'event', id: 'event_empty', label: '' },
    variant: 'transcript',
  },
};

/** Error: a thumbnail that fails to load falls back to the kind icon. */
export const ErrorThumbnail: Story = {
  args: {
    data: {
      kind: 'artist',
      id: 'artist_broken',
      label: 'Example Artist',
      thumbnail: 'https://placehold.co/0x0/missing.png',
    },
  },
};

export const ErrorUnavailable: Story = {
  args: {
    data: {
      kind: 'release',
      id: 'rel_missing',
      label: 'Unavailable reference',
    },
    state: 'unavailable',
    variant: 'transcript',
  },
};
