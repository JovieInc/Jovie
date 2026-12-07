import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { PreviewPanelData } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { ProfileRailDetails } from './ProfileRailDetails';

const previewData: PreviewPanelData = {
  username: 'alex',
  displayName: 'Alex Rivera',
  avatarUrl: null,
  bio: null,
  genres: ['House', 'Techno'],
  location: 'Los Angeles, CA',
  hometown: 'New Brunswick, NJ',
  activeSinceYear: 2019,
  links: [
    {
      id: 'yt',
      title: 'YouTube',
      url: 'https://youtube.com/@alexrivera',
      platform: 'youtube',
      isVisible: true,
    },
    {
      id: 'sc',
      title: 'SoundCloud',
      url: 'https://soundcloud.com',
      platform: 'soundcloud',
      isVisible: true,
    },
    {
      id: 'venmo',
      title: 'Venmo',
      url: 'https://venmo.com',
      platform: 'venmo',
      isVisible: true,
    },
    {
      id: 'ig',
      title: 'Instagram',
      url: 'https://instagram.com/alexrivera',
      platform: 'instagram',
      isVisible: true,
    },
    {
      id: 'tt',
      title: 'TikTok',
      url: 'https://www.tiktok.com/@alexrivera',
      platform: 'tiktok',
      isVisible: true,
    },
    {
      id: 'site',
      title: 'Website',
      url: 'https://alexrivera.com',
      platform: 'website',
      isVisible: true,
    },
  ],
  profilePath: '/alex',
  dspConnections: {
    spotify: { connected: true, artistName: 'Alex Rivera' },
    appleMusic: { connected: false, artistName: null },
  },
};

const meta = {
  title: 'Features/Dashboard/ProfileContactSidebar/ProfileRailDetails',
  component: ProfileRailDetails,
  args: { previewData },
  decorators: [
    Story => (
      <div className='flex w-80 flex-col gap-5 bg-surface-1 p-4'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileRailDetails>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FullProfile: Story = {};

/** Only links: the Details section is left out instead of blank rows. */
export const LinksOnly: Story = {
  args: {
    previewData: {
      ...previewData,
      genres: null,
      location: null,
      hometown: null,
      activeSinceYear: null,
      dspConnections: {
        spotify: { connected: false, artistName: null },
        appleMusic: { connected: false, artistName: null },
      },
    },
  },
};

/** Long values truncate on the shared value column. */
export const LongValues: Story = {
  args: {
    previewData: {
      ...previewData,
      location: 'Llanfairpwllgwyngyll, Isle of Anglesey, Wales, United Kingdom',
      genres: ['Progressive House', 'Melodic Techno', 'Organic House', 'Afro'],
    },
  },
};

/** A brand-new profile has nothing to list, so the rail ends after its stats. */
export const EmptyNewProfile: Story = {
  args: {
    previewData: {
      ...previewData,
      genres: null,
      location: null,
      hometown: null,
      activeSinceYear: null,
      links: [],
      dspConnections: {
        spotify: { connected: false, artistName: null },
        appleMusic: { connected: false, artistName: null },
      },
    },
  },
};

/** A stored link that is not a valid URL falls back to its raw text. */
export const ErrorMalformedLink: Story = {
  args: {
    previewData: {
      ...previewData,
      links: [
        {
          id: 'broken',
          title: 'Website',
          url: 'not a url',
          platform: 'website',
          isVisible: true,
        },
      ],
    },
  },
};

export const RtlDetails: Story = {
  args: {
    previewData: {
      ...previewData,
      location: 'بيروت، لبنان',
      hometown: 'طرابلس، لبنان',
      genres: ['هاوس', 'تكنو'],
    },
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
