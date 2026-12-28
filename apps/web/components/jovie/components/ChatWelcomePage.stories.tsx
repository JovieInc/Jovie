import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { WelcomePageView } from './ChatWelcomePage';
// The app shell loads these styles; without them the story is not the page.
import '@/styles/system-b-app.css';

const release = (
  id: string,
  title: string,
  releaseType: string,
  cover: number,
  releaseDate = '2025-03-01T00:00:00.000Z'
) => ({
  id,
  title,
  releaseType,
  releaseDate,
  artworkUrl: `/images/demo/artwork-${cover}.png`,
});

const meta = {
  title: 'Jovie/ChatWelcomePage',
  component: WelcomePageView,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='mx-auto max-w-3xl bg-base p-6'>
        <Story />
      </div>
    ),
  ],
  args: {
    name: 'Ivo Lindqvist',
    username: 'ivo',
    avatarUrl: '/images/demo/artwork-5.png',
    isPublic: false,
    stage: 'proof_needed',
    platforms: ['spotify', 'apple_music', 'instagram'],
    now: new Date('2026-12-26T12:00:00Z'),
    releases: [
      release('r1', 'North Window', 'single', 1, '2027-01-15T00:00:00.000Z'),
      release('r2', 'Night Ferry', 'album', 2),
      release('r3', 'Low Tide', 'single', 3),
      release('r4', 'Half Light', 'ep', 4),
    ],
  },
} satisfies Meta<typeof WelcomePageView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Right after setup: the finished page, private until we confirm them. */
export const Default: Story = {};

/** Live: one button opens it, and a computer shows a code to scan. */
// Pull requests picture this story by its id: pr-visual-story-capture-chat.mjs.
export const Live: Story = {
  args: { isPublic: true, stage: 'approved' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'See Your Page' })
    ).toBeVisible();
    // Covers share the row: none reaches into the next one.
    for (const cover of within(canvasElement).getAllByRole('listitem')) {
      await expect(cover.scrollWidth).toBeLessThanOrEqual(cover.clientWidth);
    }
  },
};

/** The covers are still loading; their row keeps its place. */
export const LoadingReleases: Story = { args: { releases: null } };

/** Nothing out yet, no photo and no links: the page still stands. */
export const EmptyPage: Story = {
  args: { releases: [], avatarUrl: null, platforms: [] },
};

/** We could not confirm them; the button leads to what they can do. */
export const ErrorNotConfirmed: Story = { args: { stage: 'not_confirmed' } };

/** A long name and long titles stay on one line each. */
export const LongContent: Story = {
  args: {
    name: 'The International Philharmonic Orchestra of Lower Saxony',
    username: 'international-philharmonic-orchestra',
    releases: [
      release('r1', 'Music for an Empty Railway Station, Vol. 2', 'album', 2),
    ],
  },
};

/** Right-to-left names. */
export const Rtl: Story = {
  args: { name: 'فيروز' },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};

/** The profile stays visible when the catalog cannot be fetched. */
export const Offline: Story = {
  args: { releases: undefined, platforms: [] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Recent releases are unavailable right now.'
      )
    ).toBeVisible();
  },
};

/** An unsuccessful claim cannot grant access to the public page. */
export const PermissionDenied: Story = {
  args: { stage: 'not_confirmed', isPublic: false, releases: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole('link', { name: 'See Your Page' })
    ).toBeNull();
    await expect(
      canvas.getByRole('link', { name: 'See What You Can Do' })
    ).toBeVisible();
  },
};
