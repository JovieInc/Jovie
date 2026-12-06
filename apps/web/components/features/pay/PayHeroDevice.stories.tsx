import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PayHeroDevice } from './PayHeroDevice';

const meta = {
  title: 'Marketing/Routes/Pay/HeroDevice',
  component: PayHeroDevice,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='bg-base p-16'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PayHeroDevice>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The open pay sheet on Tim White's profile, as on the /pay hero. */
export const OpenPaySheet: Story = {};
