import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useRef } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import {
  CHAT_TRANSCRIPT_WINDOW,
  measureChatTranscriptRow,
} from '@/lib/chat/transcript-window';
import { ChatFilm } from './ChatFilm';

function Thread({ children }: { readonly children: React.ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const rows = useVirtualizer({
    count: CHAT_TRANSCRIPT_WINDOW.virtualizeAfterMessageCount + 12,
    getScrollElement: () => panel.current,
    estimateSize: () => 80,
    useAnimationFrameWithResizeObserver: true,
    overscan: CHAT_TRANSCRIPT_WINDOW.overscanRowCount,
    measureElement: row => measureChatTranscriptRow(row, panel.current),
  });
  return (
    <div
      data-testid='chat-workspace'
      className='relative h-screen overflow-hidden'
    >
      <div
        ref={panel}
        data-testid='chat-message-scroll'
        className='absolute inset-0 overflow-y-auto px-4'
      >
        <div
          className='system-b-chat-message-content-shell relative mx-auto'
          style={{
            height: rows.getTotalSize(),
            maxWidth: '45rem',
            overflow: 'visible',
          }}
        >
          {rows.getVirtualItems().map(row => (
            <div
              key={row.key}
              data-index={row.index}
              ref={rows.measureElement}
              className='absolute left-0 top-0 w-full py-3'
              style={{ transform: 'translateY(' + row.start + 'px)' }}
            >
              {row.index === 1 ? (
                children
              ) : row.index === 0 ? (
                <p>Here’s the final cut.</p>
              ) : (
                <div className='h-16' />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const meta = {
  title: 'Jovie/ChatFilm',
  component: ChatFilm,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <Thread>
        <Story />
      </Thread>
    ),
  ],
  args: {
    // WebM, because the browser CI tests with cannot play H.264.
    src: '/test-fixtures/chat-film.webm',
    poster: '/images/demo/artwork-video.jpg',
    title: 'North Window',
    width: 1280,
    height: 720,
    detail: 'Out January 15',
    action: { label: 'View release', href: '#release' },
  },
  // Storybook otherwise forces reduced motion for every story.
  beforeEach: ({ name }) => {
    if (name === 'Reduced Motion') return;
    const original = window.matchMedia;
    window.matchMedia = query =>
      original(query.includes('prefers-reduced-motion') ? 'not all' : query);
    return () => {
      window.matchMedia = original;
    };
  },
} satisfies Meta<typeof ChatFilm>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Wide: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Open to full width' })
    );
    await expect(
      canvas.getByRole('button', { name: 'Back to normal width' })
    ).toBeVisible();
  },
};
export const Loading: Story = { args: { src: '', poster: undefined } };
export const Error: Story = {
  args: { src: 'data:video/mp4;base64,AAAA' },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', { name: 'Try Again' })
    ).toBeVisible();
  },
};
export const ReducedMotion: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', {
        name: 'Play North Window',
      })
    ).toBeVisible();
  },
};
export const LongContent: Story = {
  args: {
    title:
      'North Window — Live from the studio, the extended edition with an alternate ending',
    detail: 'Out January 15 on all streaming platforms',
  },
};
export const Rtl: Story = {
  args: {
    title: 'النافذة الشمالية',
    detail: '١٥ يناير',
    action: { label: 'عرض', href: '#release' },
  },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
export const Empty: Story = { args: { detail: undefined, action: undefined } };
export const Partial: Story = {
  args: { poster: undefined, action: undefined },
};
export const PermissionDenied: Story = {
  beforeEach: () => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
    return () => {
      HTMLMediaElement.prototype.play = play;
    };
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', {
        name: 'Play North Window',
      })
    ).toBeVisible();
  },
};
