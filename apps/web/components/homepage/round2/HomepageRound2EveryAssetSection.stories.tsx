import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2EveryAssetSection } from './HomepageRound2EveryAssetSection';
import './homepage-round2.css';

const meta = {
  title: 'Marketing/HomepageRound2/EveryAssetSection',
  component: HomepageRound2EveryAssetSection,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HomepageRound2EveryAssetSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
