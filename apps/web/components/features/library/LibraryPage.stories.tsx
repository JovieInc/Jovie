import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import {
  createDashboardQueryClient,
  DASHBOARD_FIXTURE_PROFILE_ID,
  DashboardStoryProviders,
  withNuqsTestingAdapter,
} from '@/.storybook/dashboard-fixtures';
import { LibraryPageClient } from '@/app/app/(shell)/library/LibraryPageClient';
import { DEMO_RELEASE_VIEW_MODELS } from '@/components/features/demo/mock-release-data';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { queryKeys } from '@/lib/queries/keys';
import {
  type TeleprompterTakeSummary,
  teleprompterTakeMediaUrl,
} from '@/lib/teleprompter/takes/contract';

const RELEASES = DEMO_RELEASE_VIEW_MODELS.slice(0, 4).map(release => ({
  ...release,
  artworkUrl: undefined,
}));

const TAKES: readonly TeleprompterTakeSummary[] = [
  {
    takeId: 'take_story_2',
    takeNumber: 2,
    title: 'Release day promo',
    kind: 'promo',
    source: 'script',
    durationMs: 32_000,
    kept: true,
    createdAt: '2026-01-14T18:00:00.000Z',
    mediaUrl: teleprompterTakeMediaUrl('take_story_2'),
  },
  {
    takeId: 'take_story_1',
    takeNumber: 1,
    title: 'Release day promo',
    kind: 'promo',
    source: 'script',
    durationMs: 41_000,
    kept: false,
    createdAt: '2026-01-14T17:30:00.000Z',
    mediaUrl: teleprompterTakeMediaUrl('take_story_1'),
  },
];

/** Takes streams the page can hand over: still open, arrived, or empty. */
const STREAMS = {
  open: () => new Promise<readonly TeleprompterTakeSummary[]>(() => {}),
  arrived: () => Promise.resolve(TAKES),
  none: () => Promise.resolve<readonly TeleprompterTakeSummary[]>([]),
};

function LibraryPageProof({
  releases,
  takes,
}: {
  readonly releases: readonly ReleaseViewModel[];
  readonly takes: keyof typeof STREAMS;
}) {
  const [stream] = useState(STREAMS[takes]);
  const [queryClient] = useState(() => {
    const client = createDashboardQueryClient();
    client.setQueryData(
      queryKeys.releases.matrix(DASHBOARD_FIXTURE_PROFILE_ID),
      releases
    );
    return client;
  });
  return (
    <DashboardStoryProviders queryClient={queryClient}>
      <div className='flex h-screen bg-(--app-shell-content-surface)'>
        <LibraryPageClient
          creatorProfileId={DASHBOARD_FIXTURE_PROFILE_ID}
          merchCards={[]}
          teleprompterTakes={stream}
        />
      </div>
    </DashboardStoryProviders>
  );
}

const meta = {
  title: 'Features/Library/LibraryPage',
  component: LibraryPageProof,
  decorators: [withNuqsTestingAdapter],
  parameters: { layout: 'fullscreen' },
  args: { releases: RELEASES, takes: 'open' },
} satisfies Meta<typeof LibraryPageProof>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Work paints while the private takes listing is still open. */
export const PrivateTakesStreaming: Story = {};

/** The takes join the rows that were already on screen. */
export const PrivateTakesArrived: Story = { args: { takes: 'arrived' } };

/** Nothing else to list: the skeleton stays, so "empty" never flashes. */
export const OnlyTakesCouldArrive: Story = { args: { releases: [] } };

/** The takes listing finished with nothing, so the Library is truly empty. */
export const EmptyLibrary: Story = { args: { releases: [], takes: 'none' } };
