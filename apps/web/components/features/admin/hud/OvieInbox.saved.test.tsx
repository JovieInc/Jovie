import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { OvieInbox } from './OvieInbox';

vi.mock('next/dynamic', async () => {
  const { OvieInboxBody } =
    await vi.importActual<typeof import('./OvieInboxBody')>('./OvieInboxBody');
  // Production lazy-loads the body chunk; tests resolve it synchronously (JOV-16947).
  return { default: () => OvieInboxBody };
});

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
function mount(...responses: (Response | Promise<Response>)[]) {
  const fetcher = vi.fn();
  for (const response of responses) {
    fetcher.mockImplementationOnce(() => Promise.resolve(response));
  }
  vi.stubGlobal('fetch', fetcher);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <OvieInbox />
    </QueryClientProvider>
  );
  return fetcher;
}
const response = (cases: readonly OvieInboxCase[]) =>
  Response.json({ cases, issues: [] });

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('an answer in the Ovie Inbox that was not saved (JOV-18373)', () => {
  it('never calls a refused answer recorded, and says why', async () => {
    mount(
      response([item]),
      Response.json({ error: 'no_subscription' }, { status: 409 }),
      response([item])
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    expect(await screen.findByTestId('decision-card-error')).toHaveTextContent(
      'Not saved. The payment to refund could not be found'
    );
    expect(screen.queryByText(/already recorded/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('ovie-inbox-receipt')).not.toBeInTheDocument();
  });
  it('offers an answer again when a refresh beat the save', async () => {
    let settle: (value: Response) => void = () => {};
    const pending = new Promise<Response>(resolve => {
      settle = resolve;
    });
    mount(response([item]), pending, response([item]));
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    expect(await screen.findByTestId('ovie-inbox-receipt')).toHaveTextContent(
      'Saving your answer to First decision'
    );
    cleanup();
    const fetcher = mount(response([item]), new Response('{}'), response([]));
    expect(await screen.findByTestId('decision-card-error')).toHaveTextContent(
      'Your rejection was not saved. Retry.'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({
      decision: 'reject',
    });
    expect(localStorage.getItem('ovie:unsaved-decisions')).toBeNull();
    settle(new Response('{}'));
  });
});
