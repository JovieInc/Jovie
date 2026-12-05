import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
function mount(...responses: Response[]) {
  const fetcher = vi.fn();
  for (const r of responses) fetcher.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', fetcher);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <OvieInbox />
    </QueryClientProvider>
  );
}
const response = (cases: readonly OvieInboxCase[]) =>
  new Response(JSON.stringify({ cases, issues: [] }), { status: 200 });
afterEach(() => vi.unstubAllGlobals());

describe('Ovie Inbox keyboard', () => {
  it('moves through the inbox with Up and Down on the decision card', async () => {
    const second: OvieInboxCase = {
      ...item,
      id: 'summer:two',
      title: 'Second decision',
      source: { system: 'summer', id: 'two', revision: null },
      decisionTarget: { kind: 'summer', id: 'two' },
    };
    mount(response([item, second]));
    const first = await screen.findByTestId('decision-card-discuss');
    expect(first).toHaveAttribute(
      'href',
      expect.stringContaining('discuss=summer%3Aone')
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'Approve' }), {
      key: 'ArrowDown',
    });
    await waitFor(() =>
      expect(screen.getByTestId('decision-card-discuss')).toHaveAttribute(
        'href',
        expect.stringContaining('discuss=summer%3Atwo')
      )
    );
  });
});
