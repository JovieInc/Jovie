import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { RowWaveform } from './RowWaveform';
import type { RowWaveformDatum } from './row-waveform.types';

const silentTrack: RowWaveformDatum = {
  id: 'track-silent',
  title: 'Untitled demo',
  durationSec: 0,
  waveformSeed: 7,
  cues: [],
};

const longTrack: RowWaveformDatum = {
  id: 'track-long',
  title:
    'Midnight Drive Through the Neon City (Extended Club Mix featuring the Late Night Strings)',
  durationSec: 768,
  waveformSeed: 11,
  cues: [
    { at: 0, kind: 'intro', label: 'Intro' },
    { at: 120, kind: 'verse', label: 'Verse' },
  ],
};

/** State coverage for the row waveform; Playing lives in RowWaveform.stories.tsx. */
const meta = {
  title: 'Shell/RowWaveform States',
  component: RowWaveform,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-80 bg-base p-3'>
        <Story />
      </div>
    ),
  ],
  args: {
    track: silentTrack,
    currentTimeSec: 0,
    isCurrentTrack: false,
    onSeek: fn(),
  },
} satisfies Meta<typeof RowWaveform>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: an unanalysed track (no duration, no cue markers), so only the raw strip paints. */
export const EmptyUnanalysedTrack: Story = {};

/** LongContent: a long title and cue labels beside a twelve-minute duration. */
export const LongContentTrack: Story = {
  args: {
    track: longTrack,
    currentTimeSec: 300,
    isCurrentTrack: true,
  },
};

/** RtlOverflow: the waveform row inside a right-to-left list. */
export const RtlArabicFrame: Story = {
  render: args => (
    <div dir='rtl' lang='ar'>
      <RowWaveform {...args} />
    </div>
  ),
  args: { track: longTrack },
};
