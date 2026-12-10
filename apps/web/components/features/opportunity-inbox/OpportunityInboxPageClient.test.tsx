vi.mock(
  '@/components/features/dashboard/organisms/jovie-work-feed/JovieWorkFeed',
  () => ({
    JovieWorkFeed: ({
      profileId,
      completedOnly,
    }: {
      profileId: string;
      completedOnly: boolean;
    }) => (
      <div
        data-testid='completed-work'
        data-profile={profileId}
        data-completed-only={String(completedOnly)}
      >
        Verified work
      </div>
    ),
  })
);

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RuntimeUpdateProvider } from '@/components/shell/RuntimeUpdateProvider';
import type { OpportunityInboxData } from '@/lib/connectors/opportunity-inbox-types';
import { OpportunityInboxPageClient } from './OpportunityInboxPageClient';

const runtimeState = vi.hoisted(() => ({ mismatch: false }));
vi.mock('@/lib/desktop/electron-bridge', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/desktop/electron-bridge')>()),
  useIsElectronRuntime: () => false,
  useDesktopUpdate: () => ({
    available: false,
    downloaded: false,
    install: vi.fn(async () => true),
  }),
}));
vi.mock('@/lib/hooks/useVersionMonitor', () => ({
  useVersionMonitor: () => ({
    hasMismatch: runtimeState.mismatch,
    mismatchInfo: { newVersion: '26.9.1' },
  }),
}));
const mutateMock = vi.fn();
const refreshMock = vi.fn();
const mutateAsyncMock = vi.fn().mockResolvedValue({ ok: true });

vi.mock('next/navigation', () => ({
  usePathname: () => '/app',
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    refresh: refreshMock,
  }),
}));

vi.mock('@/lib/founder-review/client', async () =>
  (
    await import('./opportunity-inbox-page-client-mocks')
  ).founderReviewClientMock()
);

vi.mock('@/lib/chat/transcriber', () => ({
  createWebSpeechTranscriber: () => ({
    isSupported: false,
    start: vi.fn(),
    stop: vi.fn(),
    dispose: vi.fn(),
  }),
}));

vi.mock('@/features/dashboard/organisms/PreviewDataHydrator', () => ({
  PreviewDataHydrator: ({
    initialLinks,
  }: {
    initialLinks: readonly unknown[];
  }) => (
    <div
      data-testid='preview-data-hydrator'
      data-initial-link-count={initialLinks.length}
    />
  ),
}));

vi.mock('@/lib/queries/useOpportunityInboxMutations', async () =>
  (await import('./opportunity-inbox-page-client-mocks')).inboxMutationsMock(
    () => ({ mutate: mutateMock, mutateAsync: mutateAsyncMock })
  )
);

const tourDateMutateMock = vi.fn();

vi.mock('@/lib/queries/useTourDateReviewMutations', () => ({
  useTourDateReviewMutations: () => ({
    confirmMutation: {
      isPending: false,
      variables: undefined,
      mutate: tourDateMutateMock,
    },
    rejectMutation: {
      isPending: false,
      variables: undefined,
      mutate: tourDateMutateMock,
    },
    undoRejectMutation: {
      isPending: false,
      variables: undefined,
      mutate: tourDateMutateMock,
    },
  }),
}));

const HEALTHY_AVAILABILITY = {
  suggestedActions: 'available',
  tourDates: 'not_requested',
} as const;

const ONE_CARD_INBOX: OpportunityInboxData = {
  cards: [
    {
      id: 'card-notes',
      sourceKind: 'test.suggestion',
      signalType: 'other',
      typeLabel: 'Suggestion',
      createdAt: '2026-06-28T10:00:00.000Z',
      title: 'Detroit listeners up 340% — book a show',
      why: 'Promoter email matched your Detroit growth spike.',
      primaryActionLabel: 'Review pitch',
      status: 'pending',
      category: 'suggestion',
    },
  ],
  availability: HEALTHY_AVAILABILITY,
  emptyActionCards: [],
};

const pendingTourDate = {
  id: 'td-1',
  title: 'Saint Andrews Hall',
  startDate: '2026-08-14T00:00:00.000Z',
  startTime: '7:00 PM',
  venueName: 'Saint Andrews Hall',
  location: 'Detroit, MI',
  providerLabel: 'Bandsintown',
  status: 'pending' as const,
};

describe('OpportunityInboxPageClient', () => {
  afterEach(() => {
    runtimeState.mismatch = false;

    mutateMock.mockReset();
    mutateAsyncMock.mockReset();
    mutateAsyncMock.mockResolvedValue({ ok: true });
    tourDateMutateMock.mockReset();
    refreshMock.mockReset();
  });

  it('keeps route notices inside the same scroll pane as the Home content', () => {
    render(
      <OpportunityInboxPageClient
        inbox={{ ...ONE_CARD_INBOX, cards: [] }}
        notices={<p>Admin notice</p>}
        survey={<button type='button'>Send answer</button>}
      />
    );
    const scroll = screen.getByTestId('opportunity-inbox-scroll');
    const content = screen.getByTestId('opportunity-inbox-content');
    const chat = screen.getByRole('link', { name: 'Start Chat' });
    const survey = screen.getByRole('button', { name: 'Send answer' });
    expect(scroll).toContainElement(content);
    expect(scroll).toContainElement(screen.getByText('Admin notice'));
    expect(scroll).toContainElement(survey);
    expect(chat.compareDocumentPosition(survey)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it('renders the flag status register above the inbox when the route supplies one', () => {
    render(
      <OpportunityInboxPageClient
        inbox={ONE_CARD_INBOX}
        statusRegister={<div data-testid='flag-status-register-stub' />}
      />
    );
    const content = screen.getByTestId('opportunity-inbox-content');
    const register = screen.getByTestId('flag-status-register-stub');
    expect(content).toContainElement(register);
    expect(
      register.compareDocumentPosition(
        screen.getByRole('toolbar', {
          name: 'Home View',
        })
      )
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('renders no flag status register when the route supplies none', () => {
    render(<OpportunityInboxPageClient inbox={ONE_CARD_INBOX} />);
    expect(
      screen.queryByTestId('flag-status-register-stub')
    ).not.toBeInTheDocument();
  });

  it('switches to read-only completed work and preserves Needs you context', async () => {
    const user = userEvent.setup();
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
        profileId='creator-profile'
      />
    );
    expect(screen.getByRole('button', { name: 'Needs You' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await user.click(screen.getByRole('button', { name: 'Done For You' }));
    expect(screen.getByTestId('completed-work')).toHaveAttribute(
      'data-profile',
      'creator-profile'
    );
    expect(screen.getByTestId('completed-work')).toHaveAttribute(
      'data-completed-only',
      'true'
    );
    expect(
      screen.queryByRole('link', { name: 'Start Chat' })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Needs You' }));
    expect(screen.getByRole('link', { name: 'Start Chat' })).toBeVisible();
  });

  it('restores the route-selected view when navigating back or opening a deep link', () => {
    const inbox = {
      cards: [],
      availability: HEALTHY_AVAILABILITY,
      emptyActionCards: [],
    };
    const { rerender } = render(
      <OpportunityInboxPageClient
        inbox={inbox}
        profileId='creator-profile'
        initialView='done'
      />
    );
    expect(screen.getByTestId('completed-work')).toBeVisible();
    rerender(
      <OpportunityInboxPageClient
        inbox={inbox}
        profileId='creator-profile'
        initialView='needs'
      />
    );
    expect(screen.queryByTestId('completed-work')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Needs You' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('does not claim a clear inbox when availability metadata is missing', () => {
    render(
      <OpportunityInboxPageClient inbox={{ cards: [], emptyActionCards: [] }} />
    );
    expect(screen.queryByText('Your Inbox Is Clear')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeVisible();
  });

  it('preserves known dates while suggestions are unavailable and retries the existing route', async () => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          emptyActionCards: [],
          availability: { suggestedActions: 'unknown', tourDates: 'available' },
          tourDates: {
            pending: [pendingTourDate],
            confirmed: [],
            rejected: [],
            availability: 'available',
          },
        }}
      />
    );
    expect(screen.getByText('Saint Andrews Hall')).toBeVisible();
    expect(screen.queryByText('Your Inbox Is Clear')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Saint Andrews Hall')).toBeVisible();
  });

  it('retains loaded cards and filter context when a tour-date retry recovers new data', async () => {
    const partialInbox: OpportunityInboxData = {
      cards: [
        {
          id: 'release-1',
          signalType: 'new_song',
          typeLabel: 'New Song',
          createdAt: '2026-10-02T12:00:00Z',
          title: 'Review Your Release',
          why: 'A new song is ready to review.',
          primaryActionLabel: 'Review',
          status: 'pending',
          category: 'suggestion',
        },
      ],
      emptyActionCards: [],
      availability: { suggestedActions: 'available', tourDates: 'unknown' },
      tourDates: {
        pending: [],
        confirmed: [],
        rejected: [],
        availability: 'unknown',
      },
    };
    const { rerender } = render(
      <OpportunityInboxPageClient inbox={partialInbox} />
    );
    const songFilter = screen.getByTestId('opportunity-inbox-filter-new_song');
    await userEvent.click(songFilter);
    expect(screen.getByText('Review Your Release')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
    rerender(
      <OpportunityInboxPageClient
        inbox={{
          ...partialInbox,
          cards: [
            ...partialInbox.cards,
            {
              ...partialInbox.cards[0]!,
              id: 'release-2',
              title: 'New Opportunity',
            },
          ],
          availability: {
            suggestedActions: 'available',
            tourDates: 'available',
          },
          tourDates: {
            pending: [pendingTourDate],
            confirmed: [],
            rejected: [],
            availability: 'available',
          },
        }}
      />
    );
    await waitFor(() =>
      expect(screen.getByText('New Opportunity')).toBeVisible()
    );
    expect(screen.getByText('Review Your Release')).toBeVisible();
    expect(screen.getByText('Saint Andrews Hall')).toBeVisible();
    expect(
      screen.queryByTestId('opportunity-inbox-availability')
    ).not.toBeInTheDocument();
    expect(songFilter).toHaveAttribute('aria-pressed', 'true');
    expect(songFilter).toHaveFocus();
  });

  it('keeps unavailable creator inboxes distinct from a healthy empty state', () => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          emptyActionCards: [],
          availability: {
            suggestedActions: 'unknown',
            tourDates: 'not_requested',
          },
        }}
      />
    );
    expect(screen.queryByText('Inbox Clear')).not.toBeInTheDocument();
    expect(screen.queryByText('Start A Brain Dump')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeVisible();
  });

  it('keeps app update status out of the main content and still shows the empty state', () => {
    runtimeState.mismatch = true;
    render(
      <RuntimeUpdateProvider>
        <OpportunityInboxPageClient
          inbox={{
            cards: [],
            availability: HEALTHY_AVAILABILITY,
            emptyActionCards: [],
          }}
        />
      </RuntimeUpdateProvider>
    );
    const content = screen.getByTestId('opportunity-inbox-content');
    const pill = screen.getByTestId('runtime-update-pill');
    expect(content).not.toContainElement(pill);
    expect(content).not.toHaveTextContent(/Jovie to update|Updating Jovie/);
    expect(
      screen.queryByTestId('inbox-runtime-notification')
    ).not.toBeInTheDocument();
    // A pending update no longer blanks Needs You.
    expect(screen.getByTestId('opportunity-inbox-empty-state')).toBeVisible();
    expect(screen.getByText('Your Inbox Is Clear')).toBeVisible();
  });

  it('shows a short empty state, and no Add Notes line, once an empty inbox loads', () => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );
    expect(screen.getByRole('toolbar', { name: 'Home View' })).toBeVisible();
    expect(screen.getByText('Your Inbox Is Clear')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Start Chat' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Add Notes' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('opportunity-inbox-notes')
    ).not.toBeInTheDocument();
  });

  it('offers Add Notes, centered under the tabs, once there is a real item', () => {
    render(<OpportunityInboxPageClient inbox={ONE_CARD_INBOX} />);
    expect(screen.queryByRole('textbox', { name: 'Notes' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add Notes' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    // Aligned with the centered tab toolbar, not floating left.
    expect(
      screen.getByRole('button', { name: 'Add Notes' }).parentElement
    ).toHaveClass('justify-center');
  });

  it('hydrates the artist-profile rail with the inbox profile data', async () => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
        initialLinks={[
          {
            id: 'spotify-link',
            platform: 'spotify',
            platformType: 'dsp',
            url: 'https://open.spotify.com/artist/example',
            sortOrder: 0,
            isActive: true,
            displayText: 'Spotify',
            state: 'active',
            confidence: null,
            sourcePlatform: null,
            sourceType: null,
            evidence: null,
            verificationStatus: null,
            verificationToken: null,
            verifiedAt: null,
            version: 1,
          },
        ]}
      />
    );
    expect(await screen.findByTestId('preview-data-hydrator')).toHaveAttribute(
      'data-initial-link-count',
      '1'
    );
    expect(screen.getByTestId('opportunity-inbox-page').tagName).toBe(
      'SECTION'
    );
    expect(screen.getByTestId('opportunity-inbox-content')).toHaveClass(
      'system-b-opportunity-inbox-page'
    );
    expect(screen.getByRole('toolbar', { name: 'Home View' })).toHaveClass(
      'justify-center'
    );
  });

  it('discloses empty notes by keyboard and restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<OpportunityInboxPageClient inbox={ONE_CARD_INBOX} />);
    const addNotes = screen.getByRole('button', { name: 'Add Notes' });
    addNotes.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Hide Notes' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    const field = screen.getByRole('textbox', { name: 'Notes' });
    expect(field).toBeVisible();
    await user.click(field);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Notes' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add Notes' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Add Notes' }));
    await user.click(screen.getByRole('button', { name: 'Hide Notes' }));
    expect(screen.queryByRole('textbox', { name: 'Notes' })).toBeNull();
  });

  it('keeps entered notes visible through view switches and allows hiding after clearing', async () => {
    const user = userEvent.setup();
    render(<OpportunityInboxPageClient inbox={ONE_CARD_INBOX} />);
    await user.click(screen.getByRole('button', { name: 'Add Notes' }));
    const field = screen.getByRole('textbox', { name: 'Notes' });
    await user.type(field, 'Review this tomorrow');
    expect(screen.queryByRole('button', { name: 'Hide Notes' })).toBeNull();
    await user.keyboard('{Escape}');
    expect(field).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Done For You' }));
    expect(field).toHaveValue('Review this tomorrow');
    expect(field).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Needs You' }));
    expect(field).toHaveValue('Review this tomorrow');
    await user.clear(field);
    await user.click(screen.getByRole('button', { name: 'Hide Notes' }));
    expect(screen.queryByRole('textbox', { name: 'Notes' })).toBeNull();
  });

  it('renders the inbox feed when cards are present (JOV-8873)', () => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'card-1',
              sourceKind: 'test.suggestion',
              signalType: 'other' as const,
              typeLabel: 'Suggestion',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'Detroit listeners up 340% — book a show',
              why: 'Promoter email matched your Detroit growth spike.',
              primaryActionLabel: 'Review pitch',
              status: 'pending',
              category: 'suggestion',
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    expect(screen.getByTestId('opportunity-card-stack')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Inbox' })).toBeNull();
    expect(
      screen.queryByText('Pending opportunities, ready to accept or dismiss.')
    ).toBeNull();
  });

  it('renders and filters a verified brand-deal decision', () => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'brand-deal-1',
              sourceKind: 'test.suggestion',
              signalType: 'brand_deal',
              typeLabel: 'Brand Deal',
              createdAt: '2026-07-29T10:00:00.000Z',
              title: 'Example Brand creator-performance pilot',
              why: '$7.5k-$12.5k · Backstage · verified · score 82.4',
              primaryActionLabel: 'Approve buyer',
              status: 'pending',
              category: 'brand_deal',
            },
            {
              id: 'song-1',
              sourceKind: 'test.suggestion',
              signalType: 'new_song',
              typeLabel: 'New Song',
              createdAt: '2026-07-29T09:00:00.000Z',
              title: 'New single detected',
              why: 'Native Spotify signal.',
              primaryActionLabel: 'Set up release',
              status: 'pending',
              category: 'suggestion',
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    expect(
      screen.getByText('Example Brand creator-performance pilot')
    ).toBeVisible();
    expect(
      screen.getByText('$7.5k-$12.5k · Backstage · verified · score 82.4')
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approve buyer' })).toBeVisible();

    fireEvent.click(screen.getByTestId('opportunity-inbox-filter-brand_deal'));
    expect(
      screen.getByText('Example Brand creator-performance pilot')
    ).toBeVisible();
    expect(screen.queryByText('New single detected')).not.toBeInTheDocument();
  });

  it('preserves the cleared-queue state when setup context is absent', () => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [
            {
              id: 'connect-spotify',
              title: 'Connect Spotify',
              body: 'Link your catalog so Jovie can spot releases.',
              actionLabel: 'Connect Spotify',
              href: '/app/library?view=releases&connect=spotify',
            },
          ],
        }}
      />
    );

    expect(
      screen.getByTestId('opportunity-inbox-empty-state')
    ).toBeInTheDocument();
    expect(screen.getByText('Your Inbox Is Clear')).toBeInTheDocument();
    // JOV-8967: setup steps belong on Home only; the Inbox empty state never
    // renders an action card or its CTA, even when the mapper supplies one.
    expect(
      screen.queryByRole('link', { name: 'Connect Spotify' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Connect Spotify')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start Chat' })).toHaveAttribute(
      'href',
      '/app/chat'
    );
  });

  it('filters cards by signal type and restores them on All', () => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'song-1',
              sourceKind: 'test.suggestion',
              signalType: 'new_song' as const,
              typeLabel: 'New Song',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'New single detected on Spotify',
              why: 'Fresh release found on your catalog.',
              primaryActionLabel: 'Set up release',
              status: 'pending' as const,
              category: 'suggestion' as const,
            },
            {
              id: 'event-1',
              sourceKind: 'test.suggestion',
              signalType: 'new_event' as const,
              typeLabel: 'New Event',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'Detroit listeners up 340% — book a show',
              why: 'Promoter email matched your Detroit growth spike.',
              primaryActionLabel: 'Add to calendar',
              status: 'pending' as const,
              category: 'suggestion' as const,
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    expect(
      screen.getByTestId('opportunity-inbox-signal-filters')
    ).toBeInTheDocument();
    expect(screen.getByText('New single detected on Spotify')).toBeVisible();

    fireEvent.click(screen.getByTestId('opportunity-inbox-filter-new_event'));
    expect(
      screen.queryByText('New single detected on Spotify')
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Detroit listeners up 340% — book a show')
    ).toBeVisible();

    fireEvent.click(
      screen.getByTestId('opportunity-inbox-filter-new_profile_match')
    );
    expect(
      screen.getByTestId('opportunity-inbox-filter-empty')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('opportunity-inbox-filter-all'));
    expect(screen.getByText('New single detected on Spotify')).toBeVisible();
  });

  it('keeps filter selection stable while conventional toolbar keys move focus', async () => {
    const user = userEvent.setup();

    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'song-1',
              sourceKind: 'test.suggestion',
              signalType: 'new_song' as const,
              typeLabel: 'New Song',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'New single detected on Spotify',
              why: 'Fresh release found on your catalog.',
              primaryActionLabel: 'Set up release',
              status: 'pending' as const,
              category: 'suggestion' as const,
            },
            {
              id: 'event-1',
              sourceKind: 'test.suggestion',
              signalType: 'new_event' as const,
              typeLabel: 'New Event',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'Detroit listeners up 340% — book a show',
              why: 'Promoter email matched your Detroit growth spike.',
              primaryActionLabel: 'Add to calendar',
              status: 'pending' as const,
              category: 'suggestion' as const,
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    const all = screen.getByRole('button', { name: 'All' });
    const newSong = screen.getByRole('button', { name: 'Songs' });
    const brandDeals = screen.getByRole('button', { name: 'Brand Deals' });
    const fanReplies = screen.getByRole('button', { name: 'Fan Replies' });

    all.focus();
    await user.keyboard('{ArrowRight}');

    expect(newSong).toHaveFocus();
    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(newSong).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('New single detected on Spotify')).toBeVisible();

    await user.keyboard(' ');
    expect(newSong).toHaveAttribute('aria-pressed', 'true');
    expect(all).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.queryByText('Detroit listeners up 340% — book a show')
    ).not.toBeInTheDocument();

    await user.keyboard('{End}');
    expect(fanReplies).toHaveFocus();
    expect(newSong).toHaveAttribute('aria-pressed', 'true');

    await user.keyboard('{Home}');
    expect(all).toHaveFocus();
    expect(newSong).toHaveAttribute('aria-pressed', 'true');

    await user.click(brandDeals);
    expect(brandDeals).toHaveAttribute('aria-pressed', 'true');
    expect(brandDeals).toHaveAttribute('tabindex', '0');
    expect(all).toHaveAttribute('tabindex', '-1');
  });

  it.each([
    ['Meta', { metaKey: true }],
    ['Control', { ctrlKey: true }],
    ['Alt', { altKey: true }],
    ['Shift', { shiftKey: true }],
  ])('does not claim %s+ArrowRight from the filter toolbar', (_name, keys) => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'card-1',
              sourceKind: 'test.suggestion',
              signalType: 'other' as const,
              typeLabel: 'Suggestion',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'Detroit listeners up 340% — book a show',
              why: 'Promoter email matched your Detroit growth spike.',
              primaryActionLabel: 'Review pitch',
              status: 'pending' as const,
              category: 'suggestion' as const,
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    const all = screen.getByRole('button', { name: 'All' });
    const newSong = screen.getByRole('button', { name: 'Songs' });
    all.focus();

    expect(fireEvent.keyDown(all, { key: 'ArrowRight', ...keys })).toBe(true);
    expect(all).toHaveFocus();
    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(newSong).toHaveAttribute('aria-pressed', 'false');
  });

  it('respects a filter key event already handled by an ancestor', () => {
    render(
      <div onKeyDownCapture={event => event.preventDefault()}>
        <OpportunityInboxPageClient
          inbox={{
            cards: [
              {
                id: 'card-1',
                sourceKind: 'test.suggestion',
                signalType: 'other' as const,
                typeLabel: 'Suggestion',
                createdAt: '2026-06-28T10:00:00.000Z',
                title: 'Detroit listeners up 340% — book a show',
                why: 'Promoter email matched your Detroit growth spike.',
                primaryActionLabel: 'Review pitch',
                status: 'pending' as const,
                category: 'suggestion' as const,
              },
            ],
            availability: {
              suggestedActions: 'available',
              tourDates: 'not_requested',
            },
            emptyActionCards: [],
          }}
        />
      </div>
    );

    const all = screen.getByRole('button', { name: 'All' });
    const newSong = screen.getByRole('button', { name: 'Songs' });
    all.focus();

    expect(fireEvent.keyDown(all, { key: 'ArrowRight' })).toBe(false);
    expect(all).toHaveFocus();
    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(newSong).toHaveAttribute('aria-pressed', 'false');
  });

  it('removes a card optimistically after approve', () => {
    mutateMock.mockImplementation((_id, options) => {
      options?.onSuccess?.();
    });

    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'card-1',
              sourceKind: 'test.suggestion',
              signalType: 'other' as const,
              typeLabel: 'Suggestion',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'Detroit listeners up 340% — book a show',
              why: 'Promoter email matched your Detroit growth spike.',
              primaryActionLabel: 'Review pitch',
              status: 'pending',
              category: 'suggestion',
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Review pitch' }));
    expect(
      screen.getByTestId('opportunity-inbox-empty-state')
    ).toBeInTheDocument();
  });

  it('returns focus to the active filter after clearing its stack', async () => {
    const user = userEvent.setup();

    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'song-1',
              sourceKind: 'test.suggestion',
              signalType: 'new_song' as const,
              typeLabel: 'New Song',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'New single detected',
              why: 'Fresh release found on your catalog.',
              primaryActionLabel: 'Set up release',
              status: 'pending' as const,
              category: 'suggestion' as const,
            },
            {
              id: 'event-1',
              sourceKind: 'test.suggestion',
              signalType: 'new_event' as const,
              typeLabel: 'New Event',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'Detroit listeners up 340%',
              why: 'Promoter email matched your Detroit growth spike.',
              primaryActionLabel: 'Add to calendar',
              status: 'pending' as const,
              category: 'suggestion' as const,
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    const songs = screen.getByRole('button', { name: 'Songs' });
    await user.click(songs);
    screen.getByRole('button', { name: 'Review Current Opportunity' }).focus();

    await user.keyboard('{ArrowRight}');

    expect(screen.getByTestId('opportunity-inbox-filter-empty')).toBeVisible();
    expect(songs).toHaveFocus();
  });

  it.each([false, true])(
    'returns focus to remaining Inbox work after clearing cards (update=%s)',
    async hasUpdate => {
      // A pending update lives in the shell corner pill, so it never takes
      // over the inbox's own focus recovery target.
      runtimeState.mismatch = hasUpdate;
      const user = userEvent.setup();

      render(
        <RuntimeUpdateProvider>
          <OpportunityInboxPageClient
            inbox={{
              cards: [
                {
                  id: 'card-1',
                  sourceKind: 'test.suggestion',
                  signalType: 'other' as const,
                  typeLabel: 'Suggestion',
                  createdAt: '2026-06-28T10:00:00.000Z',
                  title: 'Detroit listeners up 340%',
                  why: 'Promoter email matched your Detroit growth spike.',
                  primaryActionLabel: 'Review pitch',
                  status: 'pending' as const,
                  category: 'suggestion' as const,
                },
              ],
              availability: {
                suggestedActions: 'available',
                tourDates: 'not_requested',
              },
              emptyActionCards: [],
            }}
          />
        </RuntimeUpdateProvider>
      );

      screen
        .getByRole('button', { name: 'Review Current Opportunity' })
        .focus();
      await user.keyboard('{ArrowRight}');

      expect(screen.getByRole('link', { name: 'Start Chat' })).toHaveFocus();
      expect(screen.queryByTestId('runtime-update-pill') !== null).toBe(
        hasUpdate
      );
    }
  );

  it('returns focus to recovery after completing the last report next step', async () => {
    const user = userEvent.setup();

    mutateMock.mockImplementation((_id, options) => {
      options?.onSuccess?.();
    });

    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'report-1',
              sourceKind: 'test.suggestion',
              signalType: 'other' as const,
              typeLabel: 'Report',
              createdAt: '2026-07-04T10:00:00.000Z',
              title: 'Thumbnail experiment finished',
              why: 'Jovie measured the results of your experiment.',
              primaryActionLabel: 'Run on 3 more videos',
              status: 'pending' as const,
              category: 'report' as const,
              report: {
                metricLabel: 'views',
                deltaPercent: 5.4,
                deltaDisplay: '+5.4%',
                direction: 'up' as const,
                polarity: 'higher-is-better' as const,
                sentiment: 'positive' as const,
                series: [120, 132],
                items: [],
                experimentId: 'exp-42',
                nextStep: {
                  label: 'Run on 3 more videos',
                  kind: 'experiment.start',
                },
              },
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Run on 3 more videos' })
    );

    expect(
      screen.getByTestId('opportunity-inbox-empty-state')
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start Chat' })).toHaveFocus();
  });

  it('does not restore stack focus after a failed report next step', async () => {
    const user = userEvent.setup();

    mutateMock.mockImplementation((_id, options) => {
      options?.onError?.();
    });
    mutateAsyncMock.mockRejectedValueOnce(new Error('next step failed'));

    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'report-1',
              sourceKind: 'test.suggestion',
              signalType: 'other' as const,
              typeLabel: 'Report',
              createdAt: '2026-07-04T10:00:00.000Z',
              title: 'Thumbnail experiment finished',
              why: 'Jovie measured the results of your experiment.',
              primaryActionLabel: 'Run on 3 more videos',
              status: 'pending' as const,
              category: 'report' as const,
              report: {
                metricLabel: 'views',
                deltaPercent: 5.4,
                deltaDisplay: '+5.4%',
                direction: 'up' as const,
                polarity: 'higher-is-better' as const,
                sentiment: 'positive' as const,
                series: [120, 132],
                items: [],
                experimentId: 'exp-42',
                nextStep: {
                  label: 'Run on 3 more videos',
                  kind: 'experiment.start',
                },
              },
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Run on 3 more videos' })
    );
    const songs = screen.getByRole('button', { name: 'Songs' });
    await user.click(songs);

    expect(songs).toHaveFocus();
    expect(screen.getByTestId('opportunity-inbox-filter-empty')).toBeVisible();
  });

  it.each(['{ArrowRight}', '{ArrowLeft}'])(
    'does not restore stack focus after a failed %s action',
    async key => {
      const user = userEvent.setup();

      mutateMock.mockImplementation((_id, options) => {
        options?.onError?.();
      });
      mutateAsyncMock.mockRejectedValueOnce(new Error('decision failed'));

      render(
        <OpportunityInboxPageClient
          inbox={{
            cards: [
              {
                id: 'card-1',
                sourceKind: 'test.suggestion',
                signalType: 'other' as const,
                typeLabel: 'Suggestion',
                createdAt: '2026-06-28T10:00:00.000Z',
                title: 'Detroit listeners up 340%',
                why: 'Promoter email matched your Detroit growth spike.',
                primaryActionLabel: 'Review pitch',
                status: 'pending' as const,
                category: 'suggestion' as const,
              },
            ],
            availability: {
              suggestedActions: 'available',
              tourDates: 'not_requested',
            },
            emptyActionCards: [],
          }}
        />
      );

      screen
        .getByRole('button', { name: 'Review Current Opportunity' })
        .focus();
      await user.keyboard(key);
      const songs = screen.getByRole('button', { name: 'Songs' });
      await user.click(songs);

      expect(songs).toHaveFocus();
      expect(
        screen.getByTestId('opportunity-inbox-filter-empty')
      ).toBeVisible();
    }
  );

  it('returns focus to a queue item restored after an asynchronous failure', async () => {
    const user = userEvent.setup();

    let rejectAction: (() => void) | undefined;
    mutateMock.mockImplementationOnce((_id, options) => {
      rejectAction = () => options?.onError?.(new Error('decision failed'));
    });

    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [
            {
              id: 'card-1',
              sourceKind: 'test.suggestion',
              signalType: 'other' as const,
              typeLabel: 'Suggestion',
              createdAt: '2026-06-28T10:00:00.000Z',
              title: 'Detroit listeners up 340%',
              why: 'Promoter email matched your Detroit growth spike.',
              primaryActionLabel: 'Review pitch',
              status: 'pending' as const,
              category: 'suggestion' as const,
            },
          ],
          availability: HEALTHY_AVAILABILITY,
          emptyActionCards: [],
        }}
      />
    );

    screen.getByRole('button', { name: 'Review Current Opportunity' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('link', { name: 'Start Chat' })).toHaveFocus();

    act(() => {
      rejectAction?.();
    });

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Review Current Opportunity' })
      ).toHaveFocus()
    );
  });

  it('renders pending tour-date cards and confirms optimistically', () => {
    tourDateMutateMock.mockImplementation((_id, options) => {
      options?.onSuccess?.();
    });

    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          availability: {
            suggestedActions: 'available',
            tourDates: 'available',
          },
          emptyActionCards: [],
          tourDates: {
            pending: [pendingTourDate],
            confirmed: [],
            rejected: [],
          },
        }}
      />
    );

    expect(
      screen.getByTestId('opportunity-inbox-tour-date-review')
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('opportunity-inbox-empty-state')
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Confirm Tour Date/ }));

    expect(
      screen.queryByTestId('opportunity-inbox-tour-date-review')
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId('opportunity-inbox-confirmed-tour-dates')
    ).toBeInTheDocument();
  });

  it('moves a rejected tour date into the hidden rejected section', () => {
    tourDateMutateMock.mockImplementation((_id, options) => {
      options?.onSuccess?.();
    });

    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          availability: {
            suggestedActions: 'available',
            tourDates: 'available',
          },
          emptyActionCards: [],
          tourDates: {
            pending: [pendingTourDate],
            confirmed: [],
            rejected: [],
          },
        }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reject Tour Date' }));

    const rejectedSection = screen.getByTestId(
      'opportunity-inbox-rejected-tour-dates'
    );
    expect(rejectedSection).toBeInTheDocument();
    // Hidden by default: the details disclosure starts collapsed.
    expect(rejectedSection).not.toHaveAttribute('open');
    expect(screen.getByText('Rejected Tour Dates (1)')).toBeInTheDocument();
  });

  it('restores a rejected tour date via undo', () => {
    tourDateMutateMock.mockImplementation((_id, options) => {
      options?.onSuccess?.();
    });

    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          availability: {
            suggestedActions: 'available',
            tourDates: 'available',
          },
          emptyActionCards: [],
          tourDates: {
            pending: [],
            confirmed: [],
            rejected: [{ ...pendingTourDate, status: 'rejected' as const }],
          },
        }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(
      screen.queryByTestId('opportunity-inbox-rejected-tour-dates')
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId('opportunity-inbox-tour-date-review')
    ).toBeInTheDocument();
    expect(
      screen.getAllByTestId(`tour-date-row-${pendingTourDate.id}`)
    ).toHaveLength(1);
  });
});

describe('creator-only empty home', () => {
  it('never offers founder capture in the supported creator inbox', () => {
    render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          emptyActionCards: [],
          availability: HEALTHY_AVAILABILITY,
        }}
      />
    );
    expect(screen.queryByText('Start A Brain Dump')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Start Chat' })).toBeVisible();
  });
});
