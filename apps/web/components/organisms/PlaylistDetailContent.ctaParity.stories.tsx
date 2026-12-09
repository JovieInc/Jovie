import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  PlaylistDetailContent,
  type PlaylistDetailData,
} from './PlaylistDetailContent';
import {
  PLAYLIST_DETAIL_STORY_PLAYLIST,
  PLAYLIST_DETAIL_STORY_TRACKS,
} from './PlaylistDetailContent.stories';

/**
 * Synthetic identity for the CTA proof only: the canonical story fixture
 * deliberately omits a Spotify id, and a rendered parity proof needs the
 * provider action to exist. Nothing here is a claim about live playlist data.
 */
const PARITY_PLAYLIST: PlaylistDetailData = {
  ...PLAYLIST_DETAIL_STORY_PLAYLIST,
  spotifyPlaylistId: '37i9dQZF1DXcBWIGoYBM5M',
};

const meta: Meta<typeof PlaylistDetailContent> = {
  title: 'Organisms/PlaylistDetailContent CTA parity',
  component: PlaylistDetailContent,
  parameters: { layout: 'fullscreen' },
};

export default meta;
type Story = StoryObj<typeof PlaylistDetailContent>;

export const SpotifyOpenAction: Story = {
  args: {
    playlist: PARITY_PLAYLIST,
    tracks: PLAYLIST_DETAIL_STORY_TRACKS,
  },
};
