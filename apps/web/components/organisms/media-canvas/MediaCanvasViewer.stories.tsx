import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { type MediaCanvasItem, MediaCanvasViewer } from './MediaCanvasViewer';

const items: readonly MediaCanvasItem[] = [
  {
    kind: 'image',
    src: 'https://picsum.photos/seed/evidence-a/1600/900',
    alt: 'Registry capture, desktop',
    label: 'founder-review-desktop.png',
  },
  {
    kind: 'video',
    src: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',
    poster: 'https://picsum.photos/seed/evidence-b/1600/900',
    alt: 'Walkthrough recording',
    label: 'walkthrough.mp4',
  },
  {
    kind: 'image',
    src: 'https://picsum.photos/seed/evidence-c/900/1600',
    alt: 'Registry capture, mobile',
    label: 'founder-review-mobile.png',
  },
];

function ViewerHarness({
  start,
  items: shown = items,
}: {
  readonly start: number | null;
  readonly items?: readonly MediaCanvasItem[];
}) {
  const [index, setIndex] = useState<number | null>(start);
  return (
    <div>
      <button
        type='button'
        onClick={() => setIndex(0)}
        className='rounded-md border border-subtle px-3 py-1.5 text-sm'
      >
        Open viewer
      </button>
      <MediaCanvasViewer
        items={shown}
        index={index}
        onIndexChange={setIndex}
        onClose={() => setIndex(null)}
      />
    </div>
  );
}

const meta: Meta<typeof MediaCanvasViewer> = {
  title: 'Organisms/MediaCanvas/MediaCanvasViewer',
  component: MediaCanvasViewer,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof MediaCanvasViewer>;

export const Open: Story = {
  render: () => <ViewerHarness start={0} />,
};

export const Closed: Story = {
  render: () => <ViewerHarness start={null} />,
};

function SingleItemHarness() {
  const [index, setIndex] = useState<number | null>(0);
  return (
    <MediaCanvasViewer
      items={[items[0]]}
      index={index}
      onIndexChange={setIndex}
      onClose={() => setIndex(null)}
    />
  );
}

export const SingleItem: Story = {
  render: () => <SingleItemHarness />,
};

export const VideoTransport: Story = {
  render: () => <ViewerHarness start={1} />,
};

/** Loading: a video with no poster, before its first frame arrives. */
export const LoadingVideo: Story = {
  render: () => (
    <ViewerHarness
      start={0}
      items={[
        { kind: 'video', src: items[1].src, alt: 'Walkthrough recording' },
      ]}
    />
  ),
};

/** Empty: no items, so pressing Open shows nothing and the canvas stays shut. */
export const EmptyItems: Story = {
  render: () => <ViewerHarness start={0} items={[]} />,
};

/** Error: a file the browser can't decode says so and offers the original. */
export const ErrorUndecodable: Story = {
  render: () => (
    <ViewerHarness
      start={0}
      items={[
        {
          kind: 'video',
          src: '/does-not-exist/iphone-clip.mov',
          alt: 'iPhone clip',
          label: 'IMG_0412.MOV',
        },
      ]}
    />
  ),
};

/** Partial: items without a label or poster fall back to alt text and a blank thumb. */
export const PartialMetadata: Story = {
  render: () => (
    <ViewerHarness
      start={0}
      items={[
        { kind: 'image', src: items[0].src, alt: 'Untitled photo' },
        { kind: 'video', src: items[1].src, alt: 'Untitled video' },
      ]}
    />
  ),
};

/** Long content: a long label truncates in the header. */
export const LongContentLabel: Story = {
  render: () => (
    <ViewerHarness
      start={0}
      items={[
        {
          ...items[0],
          label:
            'founder-review-desktop-capture-from-the-golden-path-walk-on-staging-after-the-shell-refactor.png',
        },
        items[2],
      ]}
    />
  ),
};

/** RTL: a right-to-left label and document direction. */
export const RtlLabel: Story = {
  render: () => (
    <div dir='rtl'>
      <ViewerHarness
        start={0}
        items={[
          { ...items[0], label: 'لقطة المراجعة على سطح المكتب.png' },
          items[2],
        ]}
      />
    </div>
  ),
};

const artworkGallery = Array.from(
  { length: 17 },
  (_, index): MediaCanvasItem => {
    const dimensions = ['1200/1200', '900/1600', '1600/900'][index % 3];
    return {
      kind: 'image',
      src: `https://picsum.photos/seed/viewer-artwork-${index + 1}/${dimensions}`,
      alt: `Artwork ${index + 1}`,
      label: `Artwork ${index + 1}`,
    };
  }
);

export const ArtworkGallery: Story = {
  render: () => <ViewerHarness items={artworkGallery} start={14} />,
};
