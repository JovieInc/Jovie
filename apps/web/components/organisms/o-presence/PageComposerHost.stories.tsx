import type { Meta, StoryObj } from '@storybook/nextjs-vite';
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
