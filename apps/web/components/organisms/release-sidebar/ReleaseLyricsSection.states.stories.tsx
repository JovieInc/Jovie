import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useState } from 'react';
import { fn } from 'storybook/test';
import { ReleaseLyricsSection } from './ReleaseLyricsSection';

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
}

function SaveFailureHarness({ failWith }: { readonly failWith: Error }) {
  const [, setStatus] = useState<'idle' | 'saving' | 'error'>('idle');
  return (
    <div className='w-96'>
      <ReleaseLyricsSection
        releaseId='release-1'
        lyrics='Verse one'
        isEditable
        onSaveLyrics={async () => {
          setStatus('saving');
          throw failWith;
        }}
        onFormatLyrics={fn(() => Promise.resolve([]))}
      />
    </div>
  );
}

/**
 * Rendered states of the release lyrics section: a save in flight, a failed
 * save, a release with no lyrics yet, long lyrics, an offline save, and RTL.
 */
const meta = {
  title: 'Organisms/ReleaseSidebar/ReleaseLyricsSection/States',
  component: ReleaseLyricsSection,
  parameters: {
    layout: 'centered',
    jovie: { uncoveredProps: ['format'] },
  },
  decorators: [
    Story => (
      <div className='w-96'>
        <Story />
      </div>
    ),
  ],
  args: {
    releaseId: 'release-1',
    lyrics: 'Verse one\nDriving through the midnight glow\n',
    isEditable: true,
    onSaveLyrics: fn(() => Promise.resolve()),
    onFormatLyrics: fn(() => Promise.resolve([])),
  },
} satisfies Meta<typeof ReleaseLyricsSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the current lyrics are being saved. */
export const LoadingSaveInFlight: Story = {
  args: { isSaving: true },
};

/** Error: the save request fails. */
export const ErrorSaveFailed: Story = {
  render: () => (
    <SaveFailureHarness failWith={new Error('Unable to save lyrics')} />
  ),
};

/** Partial: the release has no lyrics yet, only the placeholder. */
export const PartialNoLyrics: Story = {
  args: { lyrics: undefined },
};

/** Long content: lyrics far longer than the editor viewport. */
export const LongContentLyrics: Story = {
  args: {
    lyrics: Array.from(
      { length: 40 },
      (_, index) => `Line ${index + 1} of a very long lyric sheet`
    ).join('\n'),
  },
};

/** Offline: the save fails because the client is offline. */
export const OfflineSaveFailed: Story = {
  render: () => (
    <SaveFailureHarness failWith={new TypeError('Failed to fetch')} />
  ),
};

/** Right to left: the lyrics editor in an Arabic document. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
