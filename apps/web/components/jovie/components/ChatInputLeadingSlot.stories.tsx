import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { OPresenceProvider } from '@/components/organisms/o-presence/OPresenceProvider';
import { PageComposerHost } from '@/components/organisms/o-presence/PageComposerHost';
import { ChatInputLeadingSlot } from './ChatInputLeadingSlot';

const meta = {
  title: 'Jovie/ChatInputLeadingSlot',
  component: ChatInputLeadingSlot,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ChatInputLeadingSlot>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Inside a page composer the 28 px anchor leads the field row with the O. */
export const InPageComposer: Story = {
  args: { placement: 'field' },
  decorators: [
    Story => (
      <OPresenceProvider>
        <PageComposerHost>
          <div className='flex items-center gap-2'>
            <Story />
            <span className='text-sm'>Ask Jovie</span>
          </div>
        </PageComposerHost>
      </OPresenceProvider>
    ),
  ],
};

/** Outside a page composer it renders nothing. */
export const Bare: Story = { args: { placement: 'field' } };
