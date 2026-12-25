import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { resolveProfileMetaPixelIds } from '@/lib/profile-meta-pixel';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import { MetaPixel } from './MetaPixel';

const ARTIST_PIXEL_ID = '0000000000000001';
const JOVIE_PIXEL_ID = '0000000000000002';

const meta = {
  title: 'Tracking/MetaPixel/Profile pixel selection',
  component: MetaPixel,
  parameters: {
    docs: {
      description: {
        component:
          'The pixel IDs a public profile passes to MetaPixel (JOV-17324). Artist pages load only the artist pixel; Jovie-owned handles also load Jovie’s pixel.',
      },
    },
  },
} satisfies Meta<typeof MetaPixel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An artist's public profile loads only the artist's own pixel. */
export const ArtistProfile: Story = {
  args: {
    pixelIds: resolveProfileMetaPixelIds({
      handle: 'some-artist',
      creatorMetaPixelId: ARTIST_PIXEL_ID,
      joviePixelId: JOVIE_PIXEL_ID,
    }),
  },
};

/** A Jovie-owned handle loads the artist pixel and Jovie's own pixel. */
export const JovieOwnedProfile: Story = {
  args: {
    pixelIds: resolveProfileMetaPixelIds({
      handle: TIM_WHITE_PROFILE.publicProfileHandle,
      creatorMetaPixelId: ARTIST_PIXEL_ID,
      joviePixelId: JOVIE_PIXEL_ID,
    }),
  },
};
