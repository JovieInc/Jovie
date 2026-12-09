import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import './homepage-round2.css';

const meta = {
  title: 'Marketing/HomepageRound2/CroppedShot',
  component: HomepageRound2CroppedShot,
} satisfies Meta<typeof HomepageRound2CroppedShot>;

export default meta;

type Story = StoryObj<typeof meta>;

export const ReleasePhone: Story = {
  args: {
    scenarioId: 'release-presave-mobile',
    alt: 'Release presave preview',
    device: 'phone',
    sizes: '390px',
    fadeBottom: true,
  },
};
