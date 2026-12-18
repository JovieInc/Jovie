import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { OperatorMobileNavigation } from './OperatorMobileNavigation';

const meta = {
  title: 'Organisms/OperatorMobileNavigation/States',
  component: OperatorMobileNavigation,
  parameters: {
    layout: 'fullscreen',
  },
  decorators: [
    Story => (
      <div className='relative h-32 bg-base'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof OperatorMobileNavigation>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Primary bar with no expanded destinations beyond registry overflow. */
export const Empty: Story = {};

/** Fixed navigation labels at the mobile viewport (see Default story). */
export const LongContent: Story = {};

/** Bottom bar in a right-to-left document. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='relative h-32 bg-base'>
        <Story />
      </div>
    ),
  ],
};
