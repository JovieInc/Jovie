import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingLinkList } from './MarketingLinkList';

const meta = {
  title: 'Marketing/MarketingLinkList',
  component: MarketingLinkList,
  parameters: {
    layout: 'padded',
  },
} satisfies Meta<typeof MarketingLinkList>;

export default meta;
type Story = StoryObj<typeof meta>;

// Real /developers machine-readable resources.
export const DeveloperResources: Story = {
  args: {
    items: [
      {
        href: '/openapi.json',
        label: 'OpenAPI 3.1 contract',
        description:
          'The machine-readable contract for the public profile API.',
      },
      {
        href: '/llms.txt',
        label: 'llms.txt',
        description:
          'A concise guide to Jovie’s public site and agent surfaces.',
      },
      {
        href: '/llms-full.txt',
        label: 'llms-full.txt',
        description: 'The expanded version of the site guide.',
      },
    ],
  },
};
