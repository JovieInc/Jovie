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

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { OpportunityInboxData } from '@/lib/connectors/opportunity-inbox-types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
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

const _pendingTourDate = {
  id: 'td-1',
  title: 'Saint Andrews Hall',
  startDate: '2026-08-14T00:00:00.000Z',
  startTime: '7:00 PM',
  venueName: 'Saint Andrews Hall',
  location: 'Detroit, MI',
  providerLabel: 'Bandsintown',
  status: 'pending' as const,
};

describe('OpportunityInboxPageClient certificate', () => {
  it('keeps a loaded inbox axe-clean', async () => {
    const { container } = render(
      <OpportunityInboxPageClient
        inbox={ONE_CARD_INBOX}
        profileId='creator-profile'
      />
    );
    expect(screen.getByTestId('opportunity-card-stack')).toBeVisible();
    expect(
      screen.getByText('Detroit listeners up 340% — book a show')
    ).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('keeps the unavailable read state axe-clean', async () => {
    const { container } = render(
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          availability: {
            suggestedActions: 'unavailable',
            tourDates: 'unavailable',
          },
          emptyActionCards: [],
        }}
      />
    );
    expect(
      screen.getByTestId('opportunity-inbox-availability')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
