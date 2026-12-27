import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingGlassFlyout } from './MarketingGlassFlyout';
import './HeaderNav.css';

const meta: Meta<typeof MarketingGlassFlyout> = {
  title: 'Organisms/MarketingGlassFlyout',
  component: MarketingGlassFlyout,
  parameters: { nextjs: { appDirectory: true } },
  args: {
    open: true,
    pathname: '/pay',
    menu: {
      id: 'product',
      label: 'Product',
      heading: 'Product',
      links: [
        { label: 'Pay', href: '/pay' },
        { label: 'Pricing', href: '/pricing' },
      ],
    },
  },
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Compact: Story = {};
export const Detailed: Story = {
  args: {
    menu: {
      id: 'product',
      label: 'Product',
      heading: 'Product',
      links: [
        { label: 'Pay', href: '/pay', description: 'Accept tips' },
        { label: 'Pricing', href: '/pricing', description: 'Compare plans' },
      ],
    },
  },
};

export const EmptyDescriptions: Story = {
  args: {
    menu: {
      id: 'customers',
      label: 'Customers',
      heading: 'Customers',
      links: [
        { label: 'Artists', href: '/artist-profiles', description: '' },
        { label: 'Developers', href: '/developers', description: '' },
      ],
    },
  },
};
export const LongContent: Story = {
  args: {
    menu: {
      id: 'product',
      label: 'Product',
      heading: 'Product',
      links: [
        {
          label: 'Release scheduling and distribution',
          href: '/product/release-scheduling',
          description:
            'Schedule a release and see how each link is performing across platforms.',
        },
        {
          label: 'Link analytics',
          href: '/product/link-analytics',
          description: 'Compare traffic across all your links.',
        },
      ],
    },
  },
};
export const Rtl: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
  args: LongContent.args,
};
