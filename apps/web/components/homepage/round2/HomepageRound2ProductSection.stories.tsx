import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { HOMEPAGE_ROUND2_EVERY_ASSET } from '@/data/homepageRound2Media';
import { HomepageRound2CroppedShot } from './HomepageRound2CroppedShot';
import { HomepageRound2ProductSection } from './HomepageRound2ProductSection';
import './homepage-round2.css';

const media = HOMEPAGE_ROUND2_EVERY_ASSET;

const meta = {
  title: 'Marketing/HomepageRound2/ProductSection',
  component: HomepageRound2ProductSection,
  parameters: { layout: 'fullscreen' },
  args: {
    copy: HOMEPAGE_ROUND2_COPY.everyAsset,
    visualClassName: 'homepage-r2-asset-shot',
    visualTestId: 'homepage-round2-product-section-visual',
    children: (
      <HomepageRound2CroppedShot
        alt={media.alt}
        crop={media.crop}
        device='desktop'
        scenarioId={media.scenarioId}
        sizes='100vw'
      />
    ),
  },
} satisfies Meta<typeof HomepageRound2ProductSection>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Centered: Story = { args: { align: 'center' } };
