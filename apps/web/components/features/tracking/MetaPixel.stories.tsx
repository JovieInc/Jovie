import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { resolveProfileMetaPixelIds } from '@/lib/profile-meta-pixel';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';
import { MetaPixel } from './MetaPixel';

const meta = {
  title: 'Tracking/MetaPixel',
  component: MetaPixel,
  parameters: {
    docs: {
      description: {
        component:
          'Consent-gated Meta (Facebook) browser pixel for public surfaces. The story certifies its mounted, idle state; init/PageView behavior is covered by component tests.',
      },
    },
  },
} satisfies Meta<typeof MetaPixel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Mounted: Story = {
  args: { pixelIds: ['0000000000000001'] },
};

const ARTIST_PIXEL_ID = '0000000000000001';
const JOVIE_PIXEL_ID = '0000000000000002';

/** An artist's public profile loads only the artist's own pixel (JOV-17324). */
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
