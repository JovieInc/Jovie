import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DspServiceIcon } from './DspServiceIcon';

const meta = {
  title: 'Atoms/DspServiceIcon',
  component: DspServiceIcon,
  parameters: {
    layout: 'centered',
  },
  args: {
    provider: 'spotify',
  },
} satisfies Meta<typeof DspServiceIcon>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The mark in the surrounding text colour. */
export const Mono: Story = {
  args: {
    provider: 'apple_music',
    tone: 'mono',
  },
};

/** A provider with no brand mark draws a named generic glyph, never a gap. */
export const EmptyUnmappedProvider: Story = {
  args: {
    provider: 'unmapped-provider',
  },
};

/** Right-to-left pages draw the same glyph, unmirrored. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
