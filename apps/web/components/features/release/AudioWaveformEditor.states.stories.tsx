import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { AudioWaveformEditor } from './AudioWaveformEditor';

/**
 * Rendered states of the release audio waveform editor. The default stories
 * live in AudioWaveformEditor.stories.tsx. The editor fetches and decodes the
 * preview, so network states show the shipped failure copy.
 */
const PanelFrame: Decorator = function PanelFrame(Story) {
  return (
    <div className='w-full max-w-xl bg-page p-6'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='w-full max-w-xl bg-page p-6'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Features/Release/AudioWaveformEditor/States',
  component: AudioWaveformEditor,
  parameters: { layout: 'centered' },
  args: { audioUrl: 'https://cdn.example.com/preview.mp3' },
  decorators: [PanelFrame],
} satisfies Meta<typeof AudioWaveformEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The preview is still downloading and decoding: the loader holds the frame. */
export const LoadingPreview: Story = {
  args: { audioUrl: 'https://cdn.example.com/slow-preview.mp3' },
};

/** No audio file yet: the editor shows its empty state. */
export const EmptyNoAudio: Story = {
  args: { audioUrl: '' },
};

/** The preview request failed: the shipped failure copy offers a retry. */
export const ErrorPreviewUnavailable: Story = {
  args: { audioUrl: 'https://cdn.invalid.example.com/preview.mp3' },
};

/** An existing snippet with only its start saved. */
export const PartialSnippet: Story = {
  args: {
    audioUrl: 'https://cdn.example.com/preview.mp3',
    durationMs: 180_000,
    initialSnippet: { startMs: 12_000, endMs: 42_000 },
    onSaveSnippet: fn(),
  },
};

/** A long file duration and a long snippet range in the same frame. */
export const LongContentDuration: Story = {
  args: {
    audioUrl: 'https://cdn.example.com/preview.mp3',
    durationMs: 3_600_000,
    initialSnippet: { startMs: 1_200_000, endMs: 1_260_000 },
    onSaveSnippet: fn(),
  },
};

/** Offline: the preview cannot load and the editor keeps the retry. */
export const OfflineRetry: Story = {
  args: { audioUrl: 'https://cdn.example.com/preview.mp3' },
};

/** Permission: a locked release renders the editor read-only. */
export const PermissionReadOnly: Story = {
  args: { audioUrl: 'https://cdn.example.com/preview.mp3', disabled: true },
};

/** Right-to-left layout mirrors the transport controls. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
