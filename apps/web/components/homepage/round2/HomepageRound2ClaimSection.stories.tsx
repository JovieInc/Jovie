import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2ClaimSection } from './HomepageRound2ClaimSection';
import './homepage-round2.css';

const meta = {
  title: 'Marketing/HomepageRound2/ClaimSection',
  component: HomepageRound2ClaimSection,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HomepageRound2ClaimSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
