import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ChatInputLeadingSlot } from '@/components/jovie/components/ChatInputLeadingSlot';
import { OPresenceProvider, useOPresence } from './OPresenceProvider';
import { PageComposerHost } from './PageComposerHost';

function State() {
  const { state } = useOPresence();
  return <p className='text-xs text-secondary-token'>O state: {state.id}</p>;
}

const meta = {
  title: 'Organisms/PageComposerHost',
  component: PageComposerHost,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <OPresenceProvider>
        <State />
        <Story />
      </OPresenceProvider>
    ),
  ],
} satisfies Meta<typeof PageComposerHost>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A mounted page composer: the O leads it (state S3). */
export const Mounted: Story = {
  args: {
    children: <textarea aria-label='Composer' className='w-64 border' />,
  },
};

/**
 * A reply is pending: the O in the composer breathes once (1.00 to 1.03 to
 * 1.00, 2.6 s) and is still again. Reload the story to see it replay.
 */
export const ReplyPending: Story = {
  args: {
    replyPending: true,
    children: (
      <div className='flex items-center gap-2'>
        <ChatInputLeadingSlot placement='field' />
        <textarea aria-label='Composer' className='w-64 border' />
      </div>
    ),
  },
};
