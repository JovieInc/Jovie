import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileMediaCard } from './ProfileMediaCard';

/**
 * Rendered states of the profile media card. The default stories live in
 * ProfileMediaCard.stories.tsx. Art is never cropped or overlaid beyond the
 * approved scrim in any state (`DESIGN.md`).
 */
const PanelFrame: Decorator = function PanelFrame(Story) {
  return (
    <div className='bg-page p-6'>
      <div className='w-80'>
        <Story />
      </div>
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='bg-page p-6'>
      <div className='w-80'>
        <Story />
      </div>
    </div>
  );
};

const meta = {
  title: 'Profile/ProfileMediaCard/States',
  component: ProfileMediaCard,
  parameters: { layout: 'centered', backgrounds: { default: 'dark' } },
  args: {
    eyebrow: 'New release',
    title: 'The Deep End',
    imageUrl: '/images/avatars/tim-white.jpg',
    imageAlt: 'The Deep End artwork',
    ratio: 'portrait',
    dataTestId: 'profile-media-card-state',
  },
  decorators: [PanelFrame],
} satisfies Meta<typeof ProfileMediaCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No artwork and no image alt content: the fallback plate holds the square. */
export const EmptyArtwork: Story = {
  args: {
    title: 'Next release',
    subtitle: null,
    imageUrl: null,
    fallbackVariant: 'release',
  },
};

/** Only the required copy is present; every optional slot is empty. */
export const PartialCard: Story = {
  args: {
    subtitle: null,
    locationLabel: 'Brooklyn Steel',
    countdown: null,
    datePill: null,
    status: null,
    action: {
      label: 'Get tickets',
      href: '/timwhite/tour',
      icon: 'Ticket',
      external: false,
    },
  },
};

/** A long title, subtitle and location wrap inside the bounded card. */
export const LongContentCopy: Story = {
  args: {
    eyebrow: 'Tour announcement',
    title: 'The After-Hours Romance World Tour, Presented By Nobody',
    subtitle:
      'Brooklyn Steel, Warsaw, Berlin, London, Los Angeles, Tokyo and Melbourne with a full live band and a six-piece string section.',
    locationLabel: 'Brooklyn Steel, 319 Frost Street, Brooklyn, New York',
    status: { label: 'Almost gone', tone: 'orange' },
    action: {
      label: 'Get tickets',
      href: '/timwhite/tour',
      icon: 'Ticket',
      external: false,
    },
  },
};

/** Right-to-left layout mirrors the copy and pills inside the same crop. */
export const RtlOverflow: Story = {
  args: {
    title: 'The Deep End',
    subtitle: 'الإصدار الجديد جاهز',
    datePill: { month: 'SEP', day: '04', meta: 'Single' },
    action: {
      label: 'استمع الآن',
      href: '/timwhite/the-deep-end',
      icon: 'Play',
      external: false,
    },
  },
  decorators: [RtlFrame],
};
