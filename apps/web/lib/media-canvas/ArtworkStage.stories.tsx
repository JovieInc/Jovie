import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useRef } from 'react';
import type { MediaCanvasItem } from '@/components/organisms/media-canvas/media-canvas-types';
import { ArtworkStage } from './ArtworkStage';

const item: MediaCanvasItem = {
  kind: 'image',
  src: '/img/demo-artists/ivo-lindqvist/first-frost.webp',
  alt: 'Synthetic landscape',
  label: 'Synthetic fixture · Photo 1',
};

function ArtworkStageHarness() {
  const zoomToggleRef = useRef<(() => void) | null>(null);
  return (
    <div className='flex h-screen flex-col bg-media'>
      <ArtworkStage
        item={item}
        zoomToggleRef={zoomToggleRef}
        enableZoomShortcut
      />
    </div>
  );
}

const meta: Meta<typeof ArtworkStage> = {
  title: 'Library/MediaCanvas/ArtworkStage',
  component: ArtworkStage,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof ArtworkStage>;

export const Fit: Story = {
  render: () => <ArtworkStageHarness />,
};
