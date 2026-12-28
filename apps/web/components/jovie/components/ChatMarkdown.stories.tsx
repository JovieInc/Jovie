import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ChatMarkdown } from './ChatMarkdown';

const meta = {
  title: 'Jovie/ChatMarkdown',
  component: ChatMarkdown,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => (
      <div className='w-96 bg-base p-4'>
        <Story />
      </div>
    ),
  ],
  args: {
    content:
      "Here's what I found for your release:\n\n- **Midnight Drive**: single, live now\n- 6 DSPs connected",
  },
} satisfies Meta<typeof ChatMarkdown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Streaming: Story = {
  args: {
    isStreaming: true,
    content: "Here's what I fou",
  },
};

/** Nothing written yet: no box, no gap. */
export const Empty: Story = { args: { content: '' } };

/** A name sits inside the sentence and the list item that mention it. */
export const WithMentions: Story = {
  args: {
    content:
      '[mention](#mention-0) is out Friday.\n\n- Pitch [mention](#mention-0) **today**\n- Pin the clip',
    mentions: [<strong key='release'>Night Swim</strong>],
  },
};

/**
 * Loading: the first streamed chunk of a reply, cut off inside a bold span
 * and a list. The streaming parser renders it without raw markdown markers.
 */
export const PendingFirstStreamedChunk: Story = {
  args: {
    isStreaming: true,
    content: "Here's what I found:\n\n- **Midnight Dri",
  },
};
