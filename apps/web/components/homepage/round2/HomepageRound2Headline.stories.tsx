import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2Headline } from './HomepageRound2Headline';

const meta = {
  title: 'Marketing/HomepageRound2/Headline',
  component: HomepageRound2Headline,
} satisfies Meta<typeof HomepageRound2Headline>;

export default meta;

type Story = StoryObj<typeof meta>;

export const EveryRelease: Story = {
  args: {
    id: 'every-release-heading',
    text: 'One link. Every service.',
  },
};
