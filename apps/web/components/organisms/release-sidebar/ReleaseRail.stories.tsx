import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ReleaseRail } from './ReleaseRail';

const meta = {
  title: 'Organisms/ReleaseRail',
  component: ReleaseRail,
  args: {
    release: {
      id: 'ferry',
      title: 'Night Ferry',
      smartLinkPath: '/ivo/night-ferry',
      releaseType: 'single',
      releaseDate: '2026-01-08',
      status: 'released',
      providers: [
        { key: 'tidal', label: 'Tidal', url: 'https://example.com/music' },
      ],
    },
    artist: 'Ivo Lindqvist',
    tracks: 1,
    isOpen: true,
    onClose: fn(),
    actions: [],
    blocker: null,
    showCredits: false,
    analyticsOverride: {
      totalClicks: 0,
      last7DaysClicks: 0,
      lastClickAt: null,
      providerClicks: [],
    },
  },
} satisfies Meta<typeof ReleaseRail>;
export default meta;
export const Public: StoryObj<typeof meta> = {};
export const Scheduled: StoryObj<typeof meta> = {
  args: { blocker: 'Opens 2027-01-08' },
};
