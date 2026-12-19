import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { getComparison } from '@/content/comparisons';
import { buildBreadcrumbSchema, buildFaqSchema } from '@/lib/constants/schemas';
import { MarketingJsonLd } from './MarketingJsonLd';

const comparison = getComparison('linktree');

const meta = {
  title: 'Marketing/MarketingJsonLd',
  component: MarketingJsonLd,
  parameters: {
    layout: 'padded',
  },
  render: args => (
    <>
      <MarketingJsonLd {...args} />
      <pre className='whitespace-pre-wrap text-xs text-secondary-token'>
        {args.schemas.join('\n\n')}
      </pre>
    </>
  ),
} satisfies Meta<typeof MarketingJsonLd>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ComparisonRoute: Story = {
  args: {
    schemas: [
      buildFaqSchema(comparison?.faq ?? []),
      buildBreadcrumbSchema([
        { name: 'Jovie', url: 'https://jov.ie' },
        { name: 'Blog', url: 'https://jov.ie/blog' },
        {
          name: comparison?.title ?? '',
          url: 'https://jov.ie/compare/linktree',
        },
      ]),
    ],
  },
};
