import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PROFILE_STAGE } from '@/data/marketingShowcaseSpecCopy';
import { ArtistProfileProductStage } from './ArtistProfileProductStage';

const meta = {
  title: 'Marketing/Artist Profile/ArtistProfileProductStage',
  component: ArtistProfileProductStage,
  parameters: { layout: 'fullscreen' },
  args: { size: 'wide', ...PROFILE_STAGE },
} satisfies Meta<typeof ArtistProfileProductStage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WholeProfile: Story = {};

export const Sheet: Story = {
  args: {
    size: 'sheet',
    scenarioId: 'demo-artist-profile-signup-mobile',
    alt: 'The Get Updates sheet on a Jovie profile.',
    phone: undefined,
  },
};
