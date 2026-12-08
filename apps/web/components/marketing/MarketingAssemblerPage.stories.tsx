import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PAGE_SPEC_SEED_DEFAULTS } from '@/data/marketing/pageSpecSeeds';
import { PageSpecSections } from './page-spec/PageSpecSections';

const meta = {
  title: 'Marketing/MarketingAssemblerPage',
  component: PageSpecSections,
  parameters: {
    docs: {
      description: {
        component:
          'Server wrapper loads `page-spec/<key>`; stories render the compare seed body.',
      },
    },
  },
  args: {
    sections: PAGE_SPEC_SEED_DEFAULTS.compare.sections,
  },
} satisfies Meta<typeof PageSpecSections>;

export default meta;

type Story = StoryObj<typeof meta>;

export const CompareHub: Story = {};
