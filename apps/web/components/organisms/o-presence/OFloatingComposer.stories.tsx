import '../../../styles/system-b-app.css';
import { TooltipProvider } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useEffect } from 'react';
import OFloatingComposer from './OFloatingComposer';
import { OPresenceProvider, useOPresence } from './OPresenceProvider';

function OpenOnMount() {
  const { floating } = useOPresence();
  const { openFrom } = floating;
  useEffect(() => openFrom('keyboard'), [openFrom]);
  return null;
}

const meta = {
  title: 'Organisms/OFloatingComposer',
  component: OFloatingComposer,
  parameters: {
    layout: 'centered',
    nextjs: { navigation: { pathname: '/app/library' } },
  },
  decorators: [
    Story => (
      <TooltipProvider>
        <OPresenceProvider>
          <OpenOnMount />
          <div className='relative h-48 w-64 bg-sidebar pt-40'>
            <Story />
          </div>
        </OPresenceProvider>
      </TooltipProvider>
    ),
  ],
} satisfies Meta<typeof OFloatingComposer>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Open above the O on library: the chat input only, no transcript. */
export const Open: Story = {
  args: { chatHref: '/app/chat', placeholder: 'Ask Jovie' },
};

/** The Ovie skin sends to the Ovie chat page. */
export const Ovie: Story = {
  args: { chatHref: '/app/ov/chat', placeholder: 'Ask Ovie' },
};
