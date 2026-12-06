import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import PayHeroScreen from './PayHeroScreen';

const meta = {
  title: 'Marketing/Routes/Pay/HeroScreen',
  component: PayHeroScreen,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='relative h-192 w-95 overflow-hidden bg-base'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PayHeroScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The device screen alone: the profile with its pay sheet open. */
export const OpenPaySheet: Story = {};
