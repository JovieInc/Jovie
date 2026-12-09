import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Artist } from '@/types/db';
import { SettingsProfileSection } from './SettingsProfileSection';

const artist: Artist = {
  id: 'story-profile',
  owner_user_id: 'story-user',
  handle: 'sashawaves',
  spotify_id: 'spotify-artist-1',
  name: 'Sasha Waves',
  image_url: undefined,
  tagline: 'Independent artist making dream-pop.',
  theme: {},
  settings: {},
  location: 'Los Angeles, CA',
  hometown: 'Nashville, TN',
  career_highlights: '500K+ monthly listeners on Spotify.',
  target_playlists: null,
  published: true,
  is_verified: false,
  is_featured: false,
  marketing_opt_out: false,
  created_at: new Date('2026-01-01T00:00:00.000Z').toISOString(),
} as Artist;

function SettingsProfileQueryProvider({
  children,
}: {
  readonly children: React.ReactNode;
}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

const meta = {
  title: 'Dashboard/Organisms/SettingsProfileSection',
  component: SettingsProfileSection,
  parameters: {
    layout: 'padded',
  },
  decorators: [
    Story => (
      <SettingsProfileQueryProvider>
        <div className='w-2xl max-w-full'>
          <Story />
        </div>
      </SettingsProfileQueryProvider>
    ),
  ],
  args: {
    artist,
    onArtistUpdate: () => {},
    onRefresh: () => {},
  },
} satisfies Meta<typeof SettingsProfileSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const IdentityDrawer: Story = {
  args: { presentation: 'drawer' },
  decorators: [
    StoryComponent => (
      <div className='w-80 max-w-full'>
        <StoryComponent />
      </div>
    ),
  ],
};

export const IdentityDrawerLongBio: Story = {
  ...IdentityDrawer,
  args: {
    ...IdentityDrawer.args,
    artist: {
      ...artist,
      tagline:
        'Independent artist making dream-pop.\nBased in Los Angeles, with new music and tour dates on the way.',
    },
  },
};

export const IdentityDrawerEmptyDetails: Story = {
  ...IdentityDrawer,
  args: {
    ...IdentityDrawer.args,
    artist: { ...artist, tagline: undefined, location: null, hometown: null },
  },
};

export const LowQualityAvatar: Story = {
  args: {
    avatarQuality: { status: 'low', width: 96, height: 96 },
  },
};

export const NoBioDetails: Story = {
  args: {
    artist: {
      ...artist,
      location: null,
      hometown: null,
      career_highlights: null,
    },
  },
};

export const Loading: Story = {
  args: { artist: { ...artist, name: '', image_url: undefined } },
};

export const Empty: Story = {
  args: {
    artist: {
      ...artist,
      name: '',
      location: null,
      hometown: null,
      career_highlights: null,
    },
  },
};

/** Partial: identity fields filled in, career details still missing. */
export const PartialIdentityOnly: Story = {
  args: {
    artist: {
      ...artist,
      location: null,
      hometown: null,
      career_highlights: null,
      target_playlists: null,
    },
  },
};

export const Error: Story = {
  args: { avatarQuality: { status: 'low', width: 64, height: 64 } },
};

export const Offline: Story = {
  args: { onRefresh: () => Promise.reject(new TypeError('Offline')) },
};

export const LongContent: Story = {
  args: {
    artist: {
      ...artist,
      name: 'An Artist Name That Is Long Enough To Wrap Past The Field Width',
      career_highlights:
        'Streaming milestones, press coverage, radio play and playlist history that run on for several lines. '.repeat(
          12
        ),
    },
  },
};

function RtlFrame({ children }: { readonly children: React.ReactNode }) {
  return <div dir='rtl'>{children}</div>;
}

export const Rtl: Story = {
  decorators: [
    function WithRtl(StoryComponent) {
      return (
        <RtlFrame>
          <StoryComponent />
        </RtlFrame>
      );
    },
  ],
};
