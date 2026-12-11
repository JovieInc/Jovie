import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2Sections } from './HomepageRound2Sections';

const meta = {
  title: 'Marketing/HomepageRound2Sections',
  component: HomepageRound2Sections,
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta<typeof HomepageRound2Sections>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Phone390: Story = {
  parameters: {
    viewport: { defaultViewport: 'iphone12' },
  },
};

export const Desktop1440: Story = {
  parameters: {
    viewport: { defaultViewport: 'desktop1440' },
  },
};
