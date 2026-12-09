import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { OvieInbox } from './OvieInbox';

vi.mock(
  '@/components/features/opportunity-inbox/FounderReviewRecorder',
  () => ({ FounderReviewRecorder: () => null })
);

function makeCase(id: string, title: string): OvieInboxCase {
  return {
    contract: 'jovie.interaction-case/v1',
    id: `summer:${id}`,
    kind: 'spend',
    source: { system: 'summer', id, revision: null },
    title,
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
    decisionTarget: { kind: 'summer', id },
  };
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200 });

afterEach(() => vi.unstubAllGlobals());

describe('OvieInbox queue refill (JOV-16598)', () => {
  it('opens the first ask with its default and deadline and advances in the full inbox', async () => {
    const deadline = '2099-10-05T00:00:00Z';
    const first: OvieInboxCase = {
      ...makeCase('one', 'First decision'),
      decisionDefault: {
        contract: 'jovie.decision-default/v1',
        decision: 'reject',
        summary: 'No action is taken.',
        deadline,
        declared: true,
      },
    };
    const second = makeCase('two', 'Second decision');
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/api/ovie/inbox')
        return json({ cases: [first, second], issues: [] });
      if (url === '/api/ovie/summer-cards/one/decision') {
        return json({ inbox: { cases: [second], issues: [] } });
      }
      return new Response(null, { status: 403 });
    });
    vi.stubGlobal('fetch', fetcher);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <OvieInbox showQueue />
      </QueryClientProvider>
    );

    expect(
      await screen.findByRole('article', { name: first.title })
    ).toBeVisible();
    expect(screen.queryByRole('article', { name: second.title })).toBeNull();
    const fallback = screen.getByTestId('decision-card-default');
    expect(fallback).toHaveTextContent('No action is taken.');
    expect(fallback.querySelector('time')).toHaveAttribute(
      'datetime',
      deadline
    );
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByRole('article', { name: second.title })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByRole('article', { name: first.title })).toBeVisible();
    expect(fetcher.mock.calls.some(([url]) => url.endsWith('/decision'))).toBe(
      false
    );
    const card = screen.getByRole('article', { name: first.title });
    fireEvent.pointerDown(card, { clientX: 30, pointerId: 1, isPrimary: true });
    fireEvent.pointerUp(card, { clientX: 230, pointerId: 1 });
    expect(fetcher).toHaveBeenCalledWith(
      '/api/ovie/summer-cards/one/decision',
      expect.objectContaining({ method: 'POST' })
    );
    expect(
      await screen.findByRole('article', { name: second.title })
    ).toBeVisible();
    expect(screen.getAllByTestId('ovie-inbox-decision')).toHaveLength(1);
  });

  it('shows the private buyer screenshot and retries a keyboard answer with its note', async () => {
    const screenshot = '/api/admin/hud/visual-qa/run/homepage/after';
    const buyer: OvieInboxCase = {
      ...makeCase('one', 'Would you buy this?'),
      buyerScreenshot: { href: screenshot, label: 'Homepage' },
      decisionTarget: { kind: 'summer', id: 'one', buyerCheck: true },
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(json({ cases: [buyer], issues: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(json({ cases: [buyer], issues: [] }))
      .mockResolvedValueOnce(json({ inbox: { cases: [], issues: [] } }));
    vi.stubGlobal('fetch', fetcher);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <OvieInbox />
      </QueryClientProvider>
    );
    const yes = await screen.findByRole('button', { name: 'Yes' });
    expect(screen.getByRole('link', { name: 'Homepage' })).toHaveAttribute(
      'href',
      screenshot
    );
    const note = '  Show the price.  ';
    fireEvent.change(screen.getByRole('textbox', { name: 'Note (optional)' }), {
      target: { value: note },
    });
    fireEvent.keyDown(yes, { key: 'ArrowLeft' });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    fireEvent.click(retry);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4));
    for (const attempt of [1, 3]) {
      expect(JSON.parse(fetcher.mock.calls[attempt]?.[1]?.body)).toEqual({
        decision: 'reject',
        comment: note,
      });
    }
  });

  it('takes the refilled queue from the decision response without reading again', async () => {
    const first = makeCase('one', 'First decision');
    const second = makeCase('two', 'Second decision');
    const fetcher = vi.fn();
    fetcher.mockResolvedValueOnce(json({ cases: [first, second], issues: [] }));
    fetcher.mockResolvedValueOnce(
      json({ ok: true, inbox: { cases: [second], issues: [] } })
    );
    vi.stubGlobal('fetch', fetcher);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <OvieInbox />
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Second decision')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled()
    );
    // One read and one decision: the response carried the queue.
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
