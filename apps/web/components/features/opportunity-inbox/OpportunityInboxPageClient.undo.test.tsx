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

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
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
const tourRecovery = vi.hoisted(() => ({
  undo: undefined as undefined | ((id: string, keyboard: boolean) => void),
}));

vi.mock('@/lib/queries/useTourDateReviewMutations', () => ({
  useTourDateReviewMutations: (options?: {
    onUndoReject?: (id: string, keyboard: boolean) => void;
  }) => {
    tourRecovery.undo = options?.onUndoReject;
    return {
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
    };
  },
}));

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

afterEach(() => {
  tourDateMutateMock.mockReset();
});

it('restores toast and row undo through one local update with keyboard focus', async () => {
  const item = { ...pendingTourDate, status: 'rejected' as const };
  render(
    <OpportunityInboxPageClient
      inbox={{
        cards: [],
        emptyActionCards: [],
        availability: { suggestedActions: 'available', tourDates: 'available' },
        tourDates: {
          pending: [],
          confirmed: [],
          rejected: [item],
          availability: 'available',
        },
      }}
    />
  );
  await userEvent.click(screen.getByText('Rejected Tour Dates (1)'));
  screen.getByRole('button', { name: 'Undo' }).focus();
  let complete!: () => void;
  tourDateMutateMock.mockImplementation((_id, callbacks) => {
    complete = () => {
      callbacks.onSuccess();
      callbacks.onSettled();
    };
  });
  act(() => {
    tourRecovery.undo?.(item.id, true);
    tourRecovery.undo?.(item.id, true);
  });
  expect(tourDateMutateMock).toHaveBeenCalledTimes(1);
  act(() => complete());
  expect(
    screen.getByRole('button', { name: 'Confirm Tour Date' })
  ).toHaveFocus();
  expect(screen.queryByText('Rejected Tour Dates (1)')).not.toBeInTheDocument();
  expect(screen.getAllByTestId(`tour-date-row-${item.id}`)).toHaveLength(1);
});

it('does not steal focus when restoration finishes after the user moved on', async () => {
  const item = { ...pendingTourDate, status: 'rejected' as const };
  render(
    <>
      <button type='button'>Elsewhere</button>
      <OpportunityInboxPageClient
        inbox={{
          cards: [],
          emptyActionCards: [],
          availability: {
            suggestedActions: 'available',
            tourDates: 'available',
          },
          tourDates: {
            pending: [],
            confirmed: [],
            rejected: [item],
            availability: 'available',
          },
        }}
      />
    </>
  );
  await userEvent.click(screen.getByText('Rejected Tour Dates (1)'));
  screen.getByRole('button', { name: 'Undo' }).focus();
  let complete!: () => void;
  tourDateMutateMock.mockImplementation((_id, callbacks) => {
    complete = () => {
      callbacks.onSuccess();
      callbacks.onSettled();
    };
  });
  act(() => tourRecovery.undo?.(item.id, true));
  const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
  elsewhere.focus();
  act(() => complete());
  expect(elsewhere).toHaveFocus();
  expect(
    screen.getByRole('button', { name: 'Confirm Tour Date' })
  ).toBeInTheDocument();
});

it('keeps a failed undo in the rejected list and permits a later retry', async () => {
  const item = { ...pendingTourDate, status: 'rejected' as const };
  render(
    <OpportunityInboxPageClient
      inbox={{
        cards: [],
        emptyActionCards: [],
        availability: { suggestedActions: 'available', tourDates: 'available' },
        tourDates: {
          pending: [],
          confirmed: [],
          rejected: [item],
          availability: 'available',
        },
      }}
    />
  );
  await userEvent.click(screen.getByText('Rejected Tour Dates (1)'));
  tourDateMutateMock.mockImplementationOnce((_id, callbacks) => {
    callbacks.onError();
    callbacks.onSettled();
  });
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByText('Rejected Tour Dates (1)')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Confirm Tour Date' })
  ).not.toBeInTheDocument();
  tourDateMutateMock.mockImplementationOnce((_id, callbacks) => {
    callbacks.onSuccess();
    callbacks.onSettled();
  });
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(
    screen.getByRole('button', { name: 'Confirm Tour Date' })
  ).toBeInTheDocument();
});

it('finishes toast focus restoration before focusing the restored row', () => {
  const item = { ...pendingTourDate, status: 'rejected' as const };
  const inbox: OpportunityInboxData = {
    cards: [],
    emptyActionCards: [],
    availability: { suggestedActions: 'available', tourDates: 'available' },
    tourDates: {
      pending: [],
      confirmed: [],
      rejected: [item],
      availability: 'available',
    },
  };
  const { rerender } = render(<OpportunityInboxPageClient inbox={inbox} />);
  const prior = document.createElement('button');
  const viewport = document.createElement('div');
  viewport.dataset.sonnerToaster = 'true';
  const action = document.createElement('button');
  viewport.append(action);
  document.body.append(prior, viewport);
  // Sonner synchronously returns focus to the control preceding its viewport.
  action.addEventListener('blur', () => prior.focus());
  try {
    action.focus();
    tourDateMutateMock.mockImplementation((_id, callbacks) => {
      callbacks.onSuccess();
      callbacks.onSettled();
    });
    act(() => tourRecovery.undo?.(item.id, true));
    expect(
      screen.getByRole('button', { name: 'Confirm Tour Date' })
    ).toHaveFocus();
    rerender(
      <OpportunityInboxPageClient
        inbox={{
          ...inbox,
          tourDates: {
            pending: [{ ...item, status: 'pending' }],
            confirmed: [],
            rejected: [],
            availability: 'available',
          },
        }}
      />
    );
    expect(screen.getAllByTestId(`tour-date-row-${item.id}`)).toHaveLength(1);
    act(() => tourRecovery.undo?.(item.id, true));
    expect(tourDateMutateMock).toHaveBeenCalledTimes(1);
  } finally {
    prior.remove();
    viewport.remove();
  }
});
