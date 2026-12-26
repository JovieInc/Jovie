import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn } from 'storybook/test';
import { ReleaseMetadata } from './ReleaseMetadata';
import type { Release } from './types';

const mockRelease = {
  id: 'rel_1',
  title: 'Midnight Drive',
  releaseType: 'single',
  releaseDate: '2026-11-14',
  totalTracks: 1,
  totalDurationMs: 214000,
  isExplicit: false,
  upc: '888880123456',
  primaryIsrc: 'USRC17607839',
  label: 'Independent',
  distributor: 'DistroKid',
  genres: ['pop', 'electronic'],
  copyrightLine: '2026 Example Artist',
  spotifyPopularity: 42,
  canvasStatus: 'not_set',
} as unknown as Release;

const meta = {
  title: 'Organisms/ReleaseSidebar/ReleaseMetadata',
  component: ReleaseMetadata,
  parameters: {
    layout: 'centered',
    jovie: { uncoveredProps: ['releaseId', 'values'] },
  },
  decorators: [
    Story => (
      <div className='w-80'>
        <Story />
      </div>
    ),
  ],
  args: {
    release: mockRelease,
  },
} satisfies Meta<typeof ReleaseMetadata>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ReadOnly: Story = {};

export const Editable: Story = {
  args: {
    isEditable: true,
    onSaveMetadata: fn(() => Promise.resolve()),
    onSavePrimaryIsrc: fn(() => Promise.resolve()),
    onCanvasStatusChange: fn(),
  },
};

export const FlatVariant: Story = {
  args: {
    variant: 'flat',
  },
};

export const NewYearRelease: Story = {
  args: {
    release: {
      ...mockRelease,
      title: 'Future Glow',
      status: 'scheduled',
      releaseDate: '2036-01-01T00:00:00.000Z',
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Release date')).toBeVisible();
    await expect(canvas.getByText('Jan 1, 2036')).toBeVisible();
  },
};
