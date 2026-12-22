import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { OvieInbox } from './OvieInbox';

vi.mock(
  '@/components/features/opportunity-inbox/FounderReviewRecorder',
  () => ({
    FounderReviewRecorder: ({ target }: { target: { sourceKind: string } }) => (
      <div data-testid='operator-note-capture'>{target.sourceKind}</div>
    ),
  })
);

const item: OvieInboxCase = {
  contract: 'jovie.interaction-case/v1',
  id: 'summer:one',
  kind: 'spend',
  source: { system: 'summer', id: 'one', revision: null },
  title: 'First decision',
  body: 'Exact proposal',
  recommendation: 'Use owned capacity',
  owner: 'founder',
  state: 'needs_you',
  priority: 1,
  createdAt: '2026-10-02T00:00:00Z',
  nextAction: 'Review',
  waitingUntil: null,
  decisionDefault: null,
  confidence: null,
  evidence: [],
  decisionTarget: { kind: 'summer', id: 'one' },
};

const response = (cases: readonly OvieInboxCase[]) =>
  new Response(JSON.stringify({ cases, issues: [] }), { status: 200 });
afterEach(() => {
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
});

it('keeps source-backed cases current and lets the operator skip without a write', async () => {
  const user = userEvent.setup();
  const proposal = {
    id: 'design-review',
    dayBucket: '2026-10-02',
    surfaceName: 'Review the new design',
    proposalText: 'Use the new layout.',
    assetRefs: [],
    createdAt: item.createdAt,
    status: 'pending',
  };
  let proposals = [proposal];
  let designUnavailable = false;
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/ovie/inbox') return response([item]);
    if (url === '/api/admin/design-lab/proposals') {
      return designUnavailable
        ? new Response(null, { status: 503 })
        : Response.json({ proposals });
    }
    return Response.json({
      observation: 'ok',
      issues: [
        {
          id: 'ask',
          identifier: 'JOV-1',
          title: 'Waiting on you',
          description: 'Review the launch checklist.',
          priority: 0,
          createdAt: item.createdAt,
          url: 'https://example.com/ask',
          stateType: 'backlog',
        },
      ],
    });
  });
  vi.stubGlobal('fetch', fetcher);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  focusManager.setFocused(false);
  render(
    <QueryClientProvider client={client}>
      <OvieInbox showQueue />
    </QueryClientProvider>
  );

  expect(await screen.findByText('3 open cases')).toBeVisible();
  const queue = screen.getByRole('list', { name: 'Open Cases' });
  const rows = Array.from(queue.querySelectorAll('button'));
  expect(rows.map(row => row.getAttribute('aria-label'))).toEqual([
    'Waiting on you',
    'Review the new design',
    'First decision',
  ]);

  await user.click(screen.getByRole('button', { name: 'Waiting on you' }));
  expect(screen.getByRole('button', { name: 'Mark done' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByTestId('ovie-inbox-decision')).toHaveTextContent(
    'Review the new design'
  );
  const reviewNotes = screen.getByRole('textbox', {
    name: 'Review notes (required to reject)',
  });
  expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
  await user.type(reviewNotes, 'Keep the current layout.');
  expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
  expect(queue).toContainElement(
    screen.getByRole('button', { name: 'Waiting on you' })
  );
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    '/api/ovie/inbox',
    '/api/admin/hud/tim-actions',
    '/api/admin/design-lab/proposals',
  ]);

  // A decision made at the source disappears on focus, without an Inbox write.
  proposals = [{ ...proposal, status: 'approved' }];
  focusManager.setFocused(true);
  expect(await screen.findByText('2 open cases')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Review the new design' })
  ).not.toBeInTheDocument();

  focusManager.setFocused(false);
  designUnavailable = true;
  focusManager.setFocused(true);
  expect(
    await screen.findByText(/Design decisions could not be loaded/)
  ).toBeVisible();
  expect(screen.getByText('At least 2 open cases')).toBeVisible();
  expect(fetcher.mock.calls).toHaveLength(9);
});
