import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2AskJovieSection } from './HomepageRound2AskJovieSection';
import './homepage-round2.css';

const meta = {
  title: 'Marketing/HomepageRound2/AskJovieSection',
  component: HomepageRound2AskJovieSection,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HomepageRound2AskJovieSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
