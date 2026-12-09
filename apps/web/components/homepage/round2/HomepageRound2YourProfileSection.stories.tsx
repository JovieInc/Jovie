import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2YourProfileSection } from './HomepageRound2YourProfileSection';
import './homepage-round2.css';

const meta = {
  title: 'Marketing/HomepageRound2/YourProfileSection',
  component: HomepageRound2YourProfileSection,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HomepageRound2YourProfileSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
