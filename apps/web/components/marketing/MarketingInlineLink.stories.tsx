import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingInlineLink } from './MarketingInlineLink';

const meta = {
  title: 'Marketing/MarketingInlineLink',
  component: MarketingInlineLink,
  parameters: {
    layout: 'padded',
  },
  render: args => (
    <p className='text-base leading-relaxed text-secondary-token'>
      For a human-oriented overview, visit <MarketingInlineLink {...args} />.
    </p>
  ),
} satisfies Meta<typeof MarketingInlineLink>;

export default meta;
type Story = StoryObj<typeof meta>;

// Real /developers support link.
export const InProse: Story = {
  args: {
    href: '/support',
    children: 'Support',
  },
};
