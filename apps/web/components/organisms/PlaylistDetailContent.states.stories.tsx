import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import {
  PlaylistDetailContent,
  type PlaylistDetailData,
  type PlaylistDetailTrack,
} from './PlaylistDetailContent';
import {
  PLAYLIST_DETAIL_STORY_PLAYLIST,
  PLAYLIST_DETAIL_STORY_TRACKS,
} from './PlaylistDetailContent.stories';

const longPlaylist: PlaylistDetailData = {
  ...PLAYLIST_DETAIL_STORY_PLAYLIST,
  title:
    'Late Night Warehouse Sessions: The Complete Anniversary Collection Remastered',
  description:
    'A wide survey of the records that carried the night, from the first ambient pass to the last peak-time edit, sequenced for a long drive home.',
};

const longTracks: readonly PlaylistDetailTrack[] = [
  ...PLAYLIST_DETAIL_STORY_TRACKS,
  {
    id: 'long-track',
    position: 4,
    trackName:
      'An Extremely Long Track Title That Should Truncate Rather Than Wrap',
    artistName:
      'The Extremely Long Touring Collective of North Hollywood and Guests',
    spotifyTrackId: null,
    username: null,
  },
];

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the published playlist body: no tracks, long titles,
 * and the body in a right-to-left document.
 */
const meta = {
  title: 'Marketing/Routes/PlaylistDetail/States',
  component: PlaylistDetailContent,
  parameters: { layout: 'fullscreen' },
  args: {
    playlist: PLAYLIST_DETAIL_STORY_PLAYLIST,
    tracks: PLAYLIST_DETAIL_STORY_TRACKS,
  },
} satisfies Meta<typeof PlaylistDetailContent>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a published playlist with no tracks and no artwork yet. */
export const EmptyNoTracks: Story = {
  args: {
    playlist: {
      ...PLAYLIST_DETAIL_STORY_PLAYLIST,
      coverImageUrl: null,
      description: null,
    },
    tracks: [],
  },
};

/** Long content: long playlist, artist and track names. */
export const LongContentTitles: Story = {
  args: { playlist: longPlaylist, tracks: longTracks },
};

/** Right to left: the playlist body in an Arabic locale. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
