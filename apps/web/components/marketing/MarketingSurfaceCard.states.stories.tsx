import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { getMarketingExportImage } from '@/lib/screenshots/registry';
import { MarketingSurfaceCard } from './MarketingSurfaceCard';

/**
 * Rendered states of the marketing surface card. The default stories live in
 * MarketingSurfaceCard.stories.tsx.
 */
const CanvasFrame: Decorator = function CanvasFrame(Story) {
  return (
    <div className='bg-page p-8'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='bg-page p-8'>
      <Story />
    </div>
  );
};

const HERO_PROFILE_IMAGE = getMarketingExportImage(
  'tim-white-profile-live-mobile'
);

const meta = {
  title: 'Marketing/MarketingSurfaceCard/States',
  component: MarketingSurfaceCard,
  parameters: { layout: 'centered' },
  args: { variant: 'phone-inset', className: 'w-64', aspectRatio: '9 / 16' },
  decorators: [CanvasFrame],
} satisfies Meta<typeof MarketingSurfaceCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No image and no children: the framed surface holds its declared aspect. */
export const EmptySurface: Story = {
  args: { chrome: 'framed', glowTone: 'violet' },
};

/** Only a label, with no state label, image or children. */
export const PartialChrome: Story = {
  args: { chrome: 'framed', label: 'Profile', glowTone: 'none' },
};

/** A long label and long child copy inside the same framed surface. */
export const LongContentLabel: Story = {
  args: {
    chrome: 'framed',
    label:
      'Release alerts, tour announcements, merch drops and every smart link in one profile',
    stateLabel: 'Release Alerts',
    glowTone: 'blue',
    children: (
      <p className='px-5 py-4 text-sm text-secondary-token'>
        Fans follow one link and choose what they hear about. Nothing is sent to
        a mailing list they did not ask for, and every message comes from the
        artist profile itself.
      </p>
    ),
  },
};

/** Right-to-left layout mirrors the label row inside the same frame. */
export const RtlOverflow: Story = {
  args: {
    src: HERO_PROFILE_IMAGE.publicUrl,
    alt: 'الملف الشخصي للفنان',
    chrome: 'framed',
    label: 'الملف الشخصي',
    stateLabel: 'جاهز',
  },
  decorators: [RtlFrame],
};
