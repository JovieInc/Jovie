import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { WelcomePageView } from './ChatWelcomePage';

const NOW = new Date('2026-12-26T12:00:00Z');
const AVATAR = '/images/avatars/default-user.png';

const release = (
  id: string,
  title: string,
  releaseType: string,
  releaseDate = '2025-03-01T00:00:00.000Z'
) => ({ id, title, releaseType, releaseDate, artworkUrl: null });

const meta = {
  title: 'Jovie/ChatWelcomePage',
  component: WelcomePageView,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-[min(45rem,calc(100vw-2rem))] bg-base p-6'>
        <Story />
      </div>
    ),
  ],
  args: {
    name: 'Ivo Lindqvist',
    username: 'ivo',
    avatarUrl: AVATAR,
    isPublic: false,
    stage: 'proof_needed',
    platforms: ['spotify', 'apple_music', 'instagram'],
    now: NOW,
    releases: [
      release('r1', 'North Window', 'single', '2027-01-15T00:00:00.000Z'),
      release('r2', 'Night Ferry', 'album'),
      release('r3', 'Low Tide', 'single'),
      release('r4', 'Half Light', 'ep'),
    ],
  },
} satisfies Meta<typeof WelcomePageView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Right after setup: the finished page, private until we confirm them. */
export const Default: Story = {};

/** Live: one button opens it, and a computer shows a code to scan. */
export const Live: Story = {
  args: { isPublic: true, stage: 'approved' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'See Your Page' })
    ).toBeVisible();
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
      release(
        'r1',
        'Music for an Empty Railway Station (Anniversary Edition)',
        'album'
      ),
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
