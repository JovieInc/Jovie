import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PROFILE_STAGE } from '@/data/marketingShowcaseSpecCopy';
import { ArtistProfileProductStage } from './ArtistProfileProductStage';
import { LoadPicturesWhenIdle } from './LoadPicturesWhenIdle';

const meta = {
  title: 'Marketing/Artist Profile/LoadPicturesWhenIdle',
  component: LoadPicturesWhenIdle,
  parameters: { layout: 'fullscreen' },
  render: () => (
    <>
      <main>
        <ArtistProfileProductStage size='wide' {...PROFILE_STAGE} />
      </main>
      <LoadPicturesWhenIdle />
    </>
  ),
} satisfies Meta<typeof LoadPicturesWhenIdle>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LoadsPagePictures: Story = {};
