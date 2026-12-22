import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2EveryReleaseSection } from './HomepageRound2EveryReleaseSection';
import './homepage-round2.css';

const meta = {
  title: 'Marketing/HomepageRound2/EveryReleaseSection',
  component: HomepageRound2EveryReleaseSection,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HomepageRound2EveryReleaseSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
