import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import AiPage from './page';

const meta = {
  title: 'Marketing/Product/AiPage',
  component: AiPage,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Full /ai page composition: profile personalization hero, the four feature cards, the launch capability list and the pricing footer CTA, with copy read from apps/web/data/marketing.',
      },
    },
  },
} satisfies Meta<typeof AiPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Page: Story = {};
