import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseAudioAssetPanel } from './ReleaseAudioAssetPanel';

const meta = {
  title: 'Features/Release/ReleaseAudioAssetPanel',
  component: ReleaseAudioAssetPanel,
  parameters: {
    layout: 'centered',
    jovie: {
      uncoveredProps: ['releaseId', 'releaseTitle', 'pendingFile'],
    },
  },
} satisfies Meta<typeof ReleaseAudioAssetPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    releaseId: 'release-1',
    releaseTitle: 'Skyline Dreams',
  },
};

export const AttachedAudio: Story = {
  args: {
    ...Default.args,
    previewUrl: '/test-fixtures/e2e-track-silence.wav',
    durationMs: 504,
  },
};
