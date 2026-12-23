import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DashboardDataContext,
  type DashboardDataContextValue,
} from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { APP_ROUTES } from '@/constants/routes';
import type { OpportunityInboxData } from '@/lib/connectors/opportunity-inbox-types';
import { NO_RELEASE_LEAD, UPCOMING_RELEASE_LEAD } from './home-brief.fixtures';
import { OpportunityInboxPageClient } from './OpportunityInboxPageClient';

const pushMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => '/app',
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    prefetch: vi.fn(),
    refresh: vi.fn(),
  }),
}));
vi.mock('@/features/dashboard/organisms/PreviewDataHydrator', () => ({
  PreviewDataHydrator: () => null,
}));
vi.mock('@/lib/queries/useOpportunityInboxMutations', async () =>
  (await import('./opportunity-inbox-page-client-mocks')).inboxMutationsMock(
    () => ({ mutate: vi.fn(), mutateAsync: vi.fn() })
  )
);
vi.mock('@/lib/queries/useTourDateReviewMutations', () => ({
  useTourDateReviewMutations: () => ({
    confirmMutation: { isPending: false, mutate: vi.fn() },
    rejectMutation: { isPending: false, mutate: vi.fn() },
    undoRejectMutation: { isPending: false, mutate: vi.fn() },
  }),
}));
vi.mock('@/lib/queries/useJovieWorkFeedQuery', () => ({
  useJovieWorkFeedQuery: () => ({ data: [] }),
}));
vi.mock('@/lib/queries/useDashboardAnalyticsQuery', () => ({
  useDashboardAnalyticsQuery: () => ({ data: undefined }),
}));
vi.mock('@/components/shell/ThreadComposer', () => ({
  ThreadComposer: ({
    placeholder,
    onSubmit,
  }: {
    placeholder: string;
    onSubmit: (text: string) => void;
  }) => (
    <button type='button' onClick={() => onSubmit('Plan my rollout')}>
      {placeholder}
    </button>
  ),
}));

const EMPTY_INBOX: OpportunityInboxData = {
  cards: [],
  availability: { suggestedActions: 'available', tourDates: 'not_requested' },
  emptyActionCards: [],
};

describe('OpportunityInboxPageClient Home brief', () => {
  afterEach(() => pushMock.mockReset());

  it('replaces the clear-inbox dead end with the release lead and one composer', async () => {
    render(
      <OpportunityInboxPageClient
        inbox={EMPTY_INBOX}
        profileId='creator-profile'
        releaseLead={UPCOMING_RELEASE_LEAD}
      />
    );

    expect(screen.getByTestId('home-brief-release')).toBeInTheDocument();
    expect(screen.queryByText('Your Inbox Is Clear')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('home-composer')).toHaveLength(1);

    await userEvent.click(
      screen.getByRole('button', { name: 'Ask Jovie anything' })
    );
    expect(pushMock).toHaveBeenCalledWith('/app/chat?q=Plan%20my%20rollout');
  });

  it('shows one line and one action to an artist with no releases', () => {
    render(
      <OpportunityInboxPageClient
        inbox={EMPTY_INBOX}
        profileId='creator-profile'
        releaseLead={NO_RELEASE_LEAD}
      />
    );

    expect(
      screen.getByRole('link', { name: 'Add Your First Release' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Your Inbox Is Clear')).not.toBeInTheDocument();
  });

  it('lets the release lead replace finished setup but keeps unfinished setup first', () => {
    const finished = {
      selectedProfile: { id: 'creator-profile' },
      profileCompletion: { percentage: 100, steps: [] },
      hasMusicLinks: true,
      hasSocialLinks: true,
    } as unknown as DashboardDataContextValue;
    const { unmount } = render(
      <DashboardDataContext.Provider value={finished}>
        <OpportunityInboxPageClient
          inbox={EMPTY_INBOX}
          profileId='creator-profile'
          releaseLead={UPCOMING_RELEASE_LEAD}
        />
      </DashboardDataContext.Provider>
    );
    expect(screen.getByTestId('home-brief-release')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Plan Your Next Release' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done For You' })).toBeVisible();
    unmount();

    const unfinished = {
      ...finished,
      profileCompletion: {
        percentage: 50,
        steps: [
          {
            id: 'avatar',
            label: 'Add A Profile Photo',
            description: 'Help fans recognize you.',
            href: APP_ROUTES.SETTINGS_PROFILE,
          },
        ],
      },
    } as unknown as DashboardDataContextValue;
    render(
      <DashboardDataContext.Provider value={unfinished}>
        <OpportunityInboxPageClient
          inbox={EMPTY_INBOX}
          profileId='creator-profile'
          releaseLead={UPCOMING_RELEASE_LEAD}
        />
      </DashboardDataContext.Provider>
    );
    expect(screen.queryByTestId('home-brief')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Make Jovie Yours' })
    ).toBeInTheDocument();
  });

  it('keeps the queue-only Home when no release read was supplied', () => {
    render(
      <OpportunityInboxPageClient
        inbox={EMPTY_INBOX}
        profileId='creator-profile'
      />
    );

    expect(screen.queryByTestId('home-brief')).not.toBeInTheDocument();
    expect(screen.queryByTestId('home-composer')).not.toBeInTheDocument();
  });
});
