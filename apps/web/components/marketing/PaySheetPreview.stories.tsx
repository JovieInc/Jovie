import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PAY_PAGE_COPY } from '@/data/marketing/payPageCopy';
import { PaySheetPreview } from './PaySheetPreview';

const meta = {
  title: 'Marketing/PaySheetPreview',
  component: PaySheetPreview,
  parameters: {
    layout: 'centered',
  },
  args: {
    label: PAY_PAGE_COPY.hero.productLabel,
  },
  decorators: [
    Story => (
      <div className='h-dvh w-96'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PaySheetPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
