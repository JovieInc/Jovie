import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { WEB196_RELEASE_ARGS } from '@/app/r/[slug]/ReleaseLandingPage.stories';
import { NOTIFICATION_CONTACTS_KEY } from '@/lib/notifications/alert-memory';
import type { Artist } from '@/types/db';
import { ReleaseAlerts } from './ReleaseAlerts';

export const RELEASE_ALERTS_ARTIST: Artist = {
  id: '3b0a5f7e-2c41-4a8e-9f0d-6a1c5e2b7d90',
  owner_user_id: '',
  handle: WEB196_RELEASE_ARGS.artist.handle,
  spotify_id: '',
  name: WEB196_RELEASE_ARGS.artist.name,
  published: true,
  is_verified: false,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-01-01T00:00:00.000Z',
};

const STATUS_CACHE_KEY = 'jovie:notification-status-cache';

function forgetFan() {
  localStorage.removeItem(NOTIFICATION_CONTACTS_KEY);
  localStorage.removeItem(STATUS_CACHE_KEY);
  sessionStorage.clear();
}

const meta = {
  title: 'Features/Release/ReleaseAlerts',
  component: ReleaseAlerts,
  excludeStories: ['RELEASE_ALERTS_ARTIST'],
  parameters: { layout: 'centered' },
  args: { artist: RELEASE_ALERTS_ARTIST, releaseId: 'demo-release' },
  beforeEach: () => {
    forgetFan();
    return forgetFan;
  },
} satisfies Meta<typeof ReleaseAlerts>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The fan has been out to a service and is back on the page. */
export const BackFromListening: Story = {
  beforeEach: () => {
    sessionStorage.setItem(
      `jovie:smartlink:listened:${globalThis.location.pathname}`,
      '1'
    );
  },
};

/** The fan already gets this artist's alerts. */
export const AlertsOn: Story = {
  beforeEach: () => {
    const details = { email: 'nora@example.com' };
    localStorage.setItem(NOTIFICATION_CONTACTS_KEY, JSON.stringify(details));
    localStorage.setItem(
      STATUS_CACHE_KEY,
      JSON.stringify({
        artistId: RELEASE_ALERTS_ARTIST.id,
        channels: { email: true },
        details,
        timestamp: Date.now(),
      })
    );
  },
};

/** The status lookup fails, so the fan is offered alerts instead of a gap. */
export const ErrorStatusLookup: Story = {
  beforeEach: () => {
    localStorage.setItem(
      NOTIFICATION_CONTACTS_KEY,
      JSON.stringify({ email: 'nora@example.com' })
    );
  },
};

/** A long stage name never reaches the pill; it wraps in the sheet's title. */
export const LongContent: Story = {
  args: {
    artist: {
      ...RELEASE_ALERTS_ARTIST,
      name: 'An Artist With An Unusually Long Stage Name That Wraps',
    },
  },
};

export const Rtl: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
