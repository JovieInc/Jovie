import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PAGE_SPEC_SEED_DEFAULTS } from '@/data/marketing/pageSpecSeeds';
import type { MarketingAssemblerPage } from './MarketingAssemblerPage';
import { PageSpecSections } from './page-spec/PageSpecSections';

const meta = {
  title: 'Marketing/MarketingAssemblerPage',
  parameters: {
    jovie: { uncoveredProps: ['recordKey'] },
    docs: {
      description: {
        component:
          'Server wrapper loads `page-spec/<recordKey>`. This story renders the compare seed body synchronously.',
      },
    },
  },
} satisfies Meta<typeof MarketingAssemblerPage>;

export default meta;

type Story = StoryObj<typeof MarketingAssemblerPage>;

export const CompareHub: Story = {
  args: { recordKey: 'compare' },
  render: () => (
    <PageSpecSections sections={PAGE_SPEC_SEED_DEFAULTS.compare.sections} />
  ),
};
