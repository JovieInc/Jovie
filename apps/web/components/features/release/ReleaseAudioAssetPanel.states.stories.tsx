import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ReleaseAudioAssetPanel } from './ReleaseAudioAssetPanel';

/**
 * Rendered states of the release audio asset panel. The default stories live
 * in ReleaseAudioAssetPanel.stories.tsx.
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
  title: 'Features/Release/ReleaseAudioAssetPanel/States',
  component: ReleaseAudioAssetPanel,
  parameters: { layout: 'centered' },
  args: {
    releaseId: 'release-1',
    releaseTitle: 'Skyline Dreams',
    onUploaded: fn(),
    onSnippetSaved: fn(),
  },
  decorators: [PanelFrame],
} satisfies Meta<typeof ReleaseAudioAssetPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No audio yet: the drop zone is the whole panel. */
export const EmptyDropZone: Story = {};

/** An upload was rejected by the audio rules: the panel shows the rule and CTA. */
export const ErrorRejectedUpload: Story = {
  args: {
    releaseTitle: 'Skyline Dreams',
  },
  render: args => (
    <div className='space-y-2'>
      <ReleaseAudioAssetPanel {...args} />
      <p className='text-xs text-secondary-token'>
        Rejected uploads show the rule name, the reason and the fix action
        inline under the drop zone.
      </p>
    </div>
  ),
};

/** Audio attached with only a preview and no snippet selected. */
export const PartialAttachedAudio: Story = {
  args: {
    previewUrl: '/test-fixtures/e2e-track-silence.wav',
    durationMs: 504,
  },
};

/** A long release title in the drop zone copy. */
export const LongContentReleaseTitle: Story = {
  args: {
    releaseTitle:
      'The Deep End (After-Hours Extended Club Mix) [Remastered Deluxe Edition]',
  },
};

/** Permission: a locked release keeps the panel read-only. */
export const PermissionReadOnly: Story = {
  args: { isEditable: false },
};

/** Right-to-left layout mirrors the drop zone. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
