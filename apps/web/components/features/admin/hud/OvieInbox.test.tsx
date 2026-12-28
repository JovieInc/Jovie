// @coverage-via apps/web/components/features/admin/hud/OvieInbox.markdown.test.tsx

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureInventory } from '@/lib/ovie/certifications/fixtures';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { projectOvieInbox } from '@/lib/ovie/inbox';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OvieInbox } from './OvieInbox';

vi.mock('next/dynamic', async () => {
  const { OvieInboxBody } =
    await vi.importActual<typeof import('./OvieInboxBody')>('./OvieInboxBody');
  // Production lazy-loads the body chunk; tests resolve it synchronously (JOV-16947).
  return { default: () => OvieInboxBody };
});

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
  return mountRequested(undefined, ...responses);
}
function mountRequested(caseId: string | undefined, ...responses: Response[]) {
  const fetcher = vi.fn();
  for (const response of responses) fetcher.mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetcher);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { container } = render(
    <QueryClientProvider client={client}>
      <OvieInbox caseId={caseId} />
    </QueryClientProvider>
  );
  return Object.assign(fetcher, { container });
}
const response = (cases: readonly OvieInboxCase[]) =>
  new Response(JSON.stringify({ cases, issues: [] }), { status: 200 });
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Ovie Inbox', () => {
  it('clears cached approvals and count when refresh loses operator access', async () => {
    let operatorAllowed = true;
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/api/ovie/inbox') {
        return operatorAllowed
          ? response([
              item,
              { ...item, id: 'summer:two', title: 'Second decision' },
            ])
          : new Response(null, { status: 403 });
      }
      return new Response(null, { status: 403 });
    });
    vi.stubGlobal('fetch', fetcher);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <OvieInbox caseId={item.id} showQueue />
      </QueryClientProvider>
    );

    await screen.findByRole('button', { name: 'Approve' });
    expect(screen.getByRole('list', { name: 'Open Cases' })).toBeVisible();
    operatorAllowed = false;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('list', { name: 'Open Cases' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Approve' })
      ).not.toBeInTheDocument();
    });
  });

  it('keeps the optional buyer note off ordinary Summer cards', async () => {
    mount(response([item]));
    await screen.findByRole('button', { name: 'Approve' });
    expect(screen.queryByLabelText('Note (optional)')).not.toBeInTheDocument();
  });

  it.each([undefined, 'p1'])('asks for more proof on claim %s', async id => {
    mount(response([{ ...item, moreProofProfileId: id }]));
    await screen.findByRole('button', { name: 'Approve' });
    const asks = screen.queryAllByRole('button', { name: /more proof/i });
    expect(asks).toHaveLength(id ? 1 : 0);
  });

  it('preserves Refresh when the page supplies the Inbox heading', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response([])));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <OvieInbox showHeading={false} />
      </QueryClientProvider>
    );

    expect(screen.queryByRole('heading', { name: 'Inbox' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
    expect(
      await screen.findByText('Summer has nothing for you right now.')
    ).toBeVisible();
  });

  it('reserves decision content while loading without moving Refresh', async () => {
    let resolveRead!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>(resolve => {
            resolveRead = resolve;
          })
      )
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <QueryClientProvider client={client}>
        <OvieInbox />
      </QueryClientProvider>
    );
    expect(
      screen.getByRole('status', { name: 'Loading Decisions…' })
    ).toBeInTheDocument();
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(
      4
    );
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    resolveRead(Response.json({ cases: [], issues: [] }));
    expect(
      await screen.findByText('Summer has nothing for you right now.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBe(refresh);
    expect(container.querySelector('[data-empty-state-card]')).toBeNull();
  });

  it('keeps typed decision notes and focus across a refetch and Escape', async () => {
    const user = userEvent.setup();
    const notesCase: OvieInboxCase = {
      ...item,
      id: 'cert:notes',
      kind: 'certification',
      decisionTarget: {
        kind: 'certification',
        id: 'notes',
        evidenceDigest: 'e1',
      },
    };
    const { container } = mount(response([notesCase]), response([notesCase]));
    const notes = await screen.findByRole('textbox', {
      name: /Decision notes/,
    });
    await user.type(notes, 'Looks right');
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
    );
    await user.click(notes);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('textbox', { name: /Decision notes/ })).toBe(notes);
    expect(notes).toHaveValue('Looks right');
    expect(notes).toHaveFocus();
    // The canonical Textarea atom owns the surface, not caller classes.
    expect(notes.className).toContain('border-subtle');
    expect(notes.className).toContain('min-h-15');
    await expectNoA11yViolations(container);
  });

  it('shows one canonical certification card and submits its exact evidence digest', async () => {
    const cases = projectOvieInbox([], [], fixtureInventory()).cases;
    const fetcher = mount(response(cases), new Response('{}'), response([]));
    await screen.findByTestId('certification-review-card');
    expect(
      screen.getByTestId('certification-evidence-strip')
    ).toBeInTheDocument();
    expect(screen.getByText('Revision')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Review certification evidence' })
    ).toHaveAttribute(
      'href',
      '/app/ov/certifications?row=flows%3Asignup-golden-path'
    );
    expect(screen.getAllByTestId('ovie-inbox-decision')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Certify' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toMatchObject({
      rowId: cases[0]!.decisionTarget!.id,
      evidenceDigest: cases[0]!.source.revision,
      decision: 'approved',
    });
  });

  it('opens the requested current case beyond 50 others without deciding any case', async () => {
    const earlier = Array.from({ length: 76 }, (_, index) => ({
      ...item,
      id: `summer:earlier-${index}`,
      title: `Earlier decision ${index}`,
    }));
    const fetcher = mountRequested(item.id, response([...earlier, item]));
    await screen.findByText('First decision');
    expect(screen.queryByText('Earlier decision 0')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('ovie-inbox-decision')).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1]).not.toHaveProperty('method', 'POST');
  });
  it.each(['summer:missing', ''])(
    'does not substitute another case for a missing requested case %j',
    async caseId => {
      const fetcher = mountRequested(caseId, response([item]));
      await screen.findByText(
        'This decision is not in the current inbox. Refresh to check its status.'
      );
      expect(
        screen.queryByTestId('ovie-inbox-decision')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Approve' })
      ).not.toBeInTheDocument();
      expect(fetcher).toHaveBeenCalledOnce();
    }
  );
  it('keeps a missing requested case non-actionable when a source is unavailable', async () => {
    mountRequested(
      item.id,
      new Response(
        JSON.stringify({ cases: [], issues: ['Summer is unavailable.'] }),
        { status: 200 }
      )
    );
    await screen.findByText(
      'This decision is not in the current inbox. Refresh to check its status.'
    );
    expect(screen.getByText(/Source needs attention/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Approve' })
    ).not.toBeInTheDocument();
  });
  it('collapses many source issues to a count with the full list behind a disclosure', async () => {
    const issues = Array.from(
      { length: 27 },
      (_, index) =>
        `Marketing component ${index}: additional evidence is required.`
    );
    mount(new Response(JSON.stringify({ cases: [], issues }), { status: 200 }));
    const disclosure = await screen.findByTestId('ovie-inbox-source-issues');
    const summary = disclosure.querySelector('summary');
    expect(summary).toHaveTextContent('27 source issues need attention.');
    expect(summary).not.toHaveTextContent('Marketing component');
    expect(disclosure.querySelectorAll('li')).toHaveLength(27);
  });
  it('keeps Refresh and decisions enabled during a background refetch', async () => {
    let resolvePoll!: (response: Response) => void;
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response([item]))
      .mockImplementationOnce(
        () => new Promise<Response>(resolve => (resolvePoll = resolve))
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
    await screen.findByText('First decision');
    // A focus refetch, not a click: the query refetches with nobody asking.
    void client.refetchQueries();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    resolvePoll(response([item]));
  });
  it('keeps the requested case across a reordered refresh', async () => {
    const other = { ...item, id: 'summer:other', title: 'Other decision' };
    mountRequested(item.id, response([item, other]), response([other, item]));
    await screen.findByText('First decision');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled()
    );
    expect(screen.getByText('First decision')).toBeInTheDocument();
    expect(screen.queryByText('Other decision')).not.toBeInTheDocument();
  });
  it.each([200, 409])(
    'never advances a requested case to another actionable card after response %s',
    async status => {
      const other = { ...item, id: 'summer:other', title: 'Other decision' };
      const fetcher = mountRequested(
        item.id,
        response([other, item]),
        Response.json({ error: 'already_decided' }, { status }),
        response([other])
      );
      await screen.findByText('First decision');
      fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
      await screen.findByText(
        'This decision is not in the current inbox. Refresh to check its status.'
      );
      expect(fetcher.mock.calls[1]?.[0]).toBe(
        '/api/ovie/summer-cards/one/decision'
      );
      expect(screen.queryByText('Other decision')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Approve' })
      ).not.toBeInTheDocument();
    }
  );
  it('retains requested-case selection after a failed read and retry', async () => {
    mountRequested(
      item.id,
      new Response('{}', { status: 503 }),
      response([{ ...item, id: 'summer:other', title: 'Other decision' }, item])
    );
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('First decision');
    expect(screen.queryByText('Other decision')).not.toBeInTheDocument();
  });
  it('advances optimistically to the next decision and leaves a receipt', async () => {
    const second = {
      ...item,
      id: 'summer:two',
      title: 'Second decision',
      decisionTarget: { kind: 'summer' as const, id: 'two' },
    };
    const fetcher = mount(
      response([item, second]),
      new Response('{}'),
      response([second])
    );
    await screen.findByText('First decision');
    expect(screen.queryByText('Second decision')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('ovie-inbox-decision')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Second decision')).toBeInTheDocument();
    expect(screen.getByTestId('ovie-inbox-receipt')).toHaveTextContent(
      'Approved First decision'
    );
    expect(fetcher.mock.calls[1]?.[0]).toBe(
      '/api/ovie/summer-cards/one/decision'
    );
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({
      decision: 'approve',
    });
  });
  it('decides with arrow keys on the decision buttons and links Discuss to Summer', async () => {
    const fetcher = mount(response([item]), new Response('{}'), response([]));
    const approve = await screen.findByRole('button', { name: 'Approve' });
    expect(screen.getByTestId('decision-card-discuss')).toHaveAttribute(
      'href',
      '/app/ov/chat?discuss=summer%3Aone'
    );
    fireEvent.keyDown(approve, { key: 'ArrowLeft' });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({
      decision: 'reject',
    });
  });
  it('restores the decision with Retry when the write fails', async () => {
    const fetcher = mount(
      response([item]),
      new Response('{}', { status: 503 }),
      response([item]),
      new Response('{}'),
      response([])
    );
    await screen.findByText('First decision');
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByTestId('decision-card-error')).toHaveTextContent(
      'Not saved. Retry.'
    );
    expect(screen.getByText('First decision')).toBeInTheDocument();
    expect(screen.queryByTestId('ovie-inbox-receipt')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(5));
    expect(JSON.parse(fetcher.mock.calls[3]![1].body)).toEqual({
      decision: 'reject',
    });
    expect(
      screen.queryByTestId('operator-note-capture')
    ).not.toBeInTheDocument();
    const disclosure = screen.getByText('Capture A Note').closest('details')!;
    disclosure.open = true;
    fireEvent(disclosure, new Event('toggle'));
    expect(screen.getByTestId('operator-note-capture')).toHaveTextContent(
      'founder.brain_dump'
    );
  });
  it('says why when this browser cannot show the passkey a decision needs', async () => {
    const fetcher = mount(
      response([item]),
      Response.json({ code: 'PASSKEY_STEP_UP_REQUIRED' }, { status: 403 }),
      response([item])
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByTestId('decision-card-error')).toHaveTextContent(
      'Not saved. This browser cannot show the passkey prompt.'
    );
    expect(screen.queryByTestId('ovie-inbox-receipt')).not.toBeInTheDocument();
    expect(
      fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')
    ).toHaveLength(1);
  });
  it('shows the current inbox after a conflict instead of a false receipt', async () => {
    mount(
      response([item]),
      Response.json({ error: 'already_decided' }, { status: 409 }),
      response([{ ...item, id: 'new', title: 'New decision' }])
    );
    await screen.findByText('First decision');
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await screen.findByText('New decision');
    expect(screen.getByRole('alert')).toHaveTextContent('already recorded');
    expect(screen.queryByTestId('ovie-inbox-receipt')).not.toBeInTheDocument();
  });
  it('never calls a refused answer recorded, and says why (JOV-18373)', async () => {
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
  it('offers an answer again when a refresh beat the save (JOV-18373)', async () => {
    let settle: (value: Response) => void = () => {};
    const pending = new Promise<Response>(resolve => {
      settle = resolve;
    });
    mount(response([item]), pending as unknown as Response, response([item]));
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
  it('distinguishes a failed read from an empty inbox and supports retry', async () => {
    mount(new Response('{}', { status: 503 }), response([]));
    await screen.findByRole('alert');
    expect(
      screen.queryByText('Summer has nothing for you right now.')
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(
        screen.getByText('Summer has nothing for you right now.')
      ).toBeInTheDocument()
    );
  });

  it('keeps a loaded decision inside a fixed scrollport', async () => {
    mount(
      response([
        {
          ...item,
          body: `${'A long founder decision. '.repeat(40)}\n`,
        },
      ])
    );

    const scrollport = screen.getByTestId('ovie-inbox-scrollport');
    expect(scrollport.className).toContain('h-64');
    expect(scrollport.className).toContain('overflow-hidden');
    expect(scrollport.className).not.toContain('min-h-64');
    expect(scrollport.querySelector('.overflow-y-auto')).not.toBeNull();

    await screen.findByTestId('ovie-inbox-decision');
    expect(scrollport).toContainElement(
      screen.getByTestId('ovie-inbox-decision')
    );
  });

  it('shows the swipe card Discuss link for the current decision', async () => {
    mount(response([item]));
    expect(await screen.findByTestId('decision-card-discuss')).toHaveAttribute(
      'href',
      expect.stringContaining('discuss=summer%3Aone')
    );
  });
});
