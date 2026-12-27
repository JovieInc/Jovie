import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OvieComposerDock } from './OvieComposerDock';
import { OvieInbox } from './OvieInbox';
import { OVIE_OPERATOR_INBOX_QUERY_KEY } from './useOvieInboxDecisions';

vi.mock(
  '@/components/features/opportunity-inbox/FounderReviewRecorder',
  () => ({ FounderReviewRecorder: () => null })
);

function makeCase(id: string, evidence: string[] = []): OvieInboxCase {
  return {
    contract: 'jovie.interaction-case/v1',
    id: `summer:${id}`,
    kind: 'spend',
    source: { system: 'summer', id, revision: null },
    title: `Decision ${id}`,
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
    evidence,
    decisionTarget: { kind: 'summer', id },
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function mount(cases: OvieInboxCase[], decision: () => Response) {
  let pending = [...cases];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/admin/hud/tim-actions')
      return json({ observation: 'empty' });
    if (url === '/api/admin/design-lab/proposals')
      return json({ proposals: [] });
    if (init?.method === 'POST') {
      const response = decision();
      if (response.ok) pending = pending.slice(1);
      return response;
    }
    return json({ cases: pending, issues: [] });
  });
  vi.stubGlobal('fetch', fetcher);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <OvieComposerDock />
    </QueryClientProvider>
  );
  return fetcher;
}

afterEach(() => vi.unstubAllGlobals());

describe('OvieComposerDock', () => {
  it('previews buyer checks but leaves their decision and note field in Inbox', async () => {
    const buyer = {
      ...makeCase('buyer'),
      buyerScreenshot: {
        href: '/api/admin/hud/visual-qa/run/home/after',
        label: 'Homepage',
      },
    };
    mount([buyer, makeCase('ordinary')], () => json({ ok: true }));
    expect(
      await screen.findByRole('link', { name: 'Review in Inbox' })
    ).toHaveAttribute('href', '/app/ov/inbox?case=summer%3Abuyer');
    expect(screen.queryByTestId('ovie-composer-dock-approve')).toBeNull();
    expect(screen.getByTestId('ovie-composer-dock-count')).toHaveTextContent(
      '1 of 2'
    );
  });

  it('shows the answers a Linear ask lists, and only the Inbox when it lists none', async () => {
    const ask = (id: string, answers?: string[]): OvieInboxCase => ({
      ...makeCase(id),
      source: { system: 'linear', id, revision: null },
      decisionTarget: { kind: 'linear', id },
      ...(answers ? { answers } : {}),
    });
    mount([ask('one', ['Blue cover', 'Red cover']), ask('two')], () =>
      json({ ok: true })
    );
    expect(
      (await screen.findAllByTestId('ovie-composer-dock-answer')).map(
        button => button.textContent
      )
    ).toEqual(['Blue cover', 'Red cover']);
    expect(
      screen.getByRole('link', { name: 'Review in Inbox' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(screen.getByTestId('ovie-composer-dock'));

    await userEvent.click(
      screen.getByRole('button', { name: 'Next Inbox Case' })
    );
    expect(screen.queryByTestId('ovie-composer-dock-answer')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Review in Inbox' })
    ).toBeInTheDocument();
  });

  it('shows the top ask with Approve and Reject and a count', async () => {
    mount([makeCase('one'), makeCase('two')], () => json({ ok: true }));
    expect(await screen.findByText('Decision one')).toBeInTheDocument();
    expect(screen.getByTestId('ovie-composer-dock-count')).toHaveTextContent(
      '1 of 2'
    );
    expect(screen.getByTestId('ovie-composer-dock-approve')).toBeEnabled();
    expect(screen.getByTestId('ovie-composer-dock-reject')).toBeEnabled();
  });

  it('links Discuss to the active Inbox case in Ovie chat', async () => {
    mount([makeCase('release:1')], () => json({ ok: true }));
    expect(
      await screen.findByRole('link', { name: 'Discuss' })
    ).toHaveAttribute('href', '/app/ov/chat?discuss=summer%3Arelease%3A1');
  });

  it('says plainly what Approve and Reject each do', async () => {
    mount([makeCase('one')], () => json({ ok: true }));
    expect(
      await screen.findByTestId('ovie-composer-dock-approve-does')
    ).toHaveTextContent('Approve: Use owned capacity');
    expect(
      screen.getByTestId('ovie-composer-dock-reject-does')
    ).toHaveTextContent('Reject: it does not go ahead.');
  });

  it('has no accessibility violations', async () => {
    mount([makeCase('one')], () => json({ ok: true }));
    await screen.findByText('Decision one');
    await expectNoA11yViolations(screen.getByTestId('ovie-composer-dock'));
  });

  it('collapses to one line and expands again', async () => {
    mount([makeCase('one')], () => json({ ok: true }));
    await userEvent.click(await screen.findByLabelText('Collapse Ask'));
    expect(screen.queryByTestId('ovie-composer-dock-approve')).toBeNull();
    expect(screen.getByText('Decision one')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Expand Ask'));
    expect(screen.getByTestId('ovie-composer-dock-approve')).toBeEnabled();
  });

  it('shows the screenshot thumbnail when the case has Visual QA evidence', async () => {
    mount(
      [makeCase('one', ['/api/admin/hud/visual-qa/run-1/home/after'])],
      () => json({ ok: true })
    );
    const img = await screen.findByTestId('ovie-composer-dock-thumbnail');
    expect(img.getAttribute('src')).toContain(
      '/api/admin/hud/visual-qa/run-1/home/after'
    );
  });

  it('renders nothing when no ask is pending', async () => {
    const fetcher = mount([], () => json({ ok: true }));
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByTestId('ovie-composer-dock')).toBeNull()
    );
  });

  it('advances to the next ask immediately after a decision', async () => {
    mount([makeCase('one'), makeCase('two')], () => json({ ok: true }));
    await userEvent.click(
      await screen.findByTestId('ovie-composer-dock-approve')
    );
    expect(await screen.findByText('Decision two')).toBeInTheDocument();
    expect(screen.queryByText('Decision one')).toBeNull();
    expect(screen.getByTestId('ovie-composer-dock-count')).toHaveTextContent(
      '1 of 1'
    );
  });

  it('shows the refilled queue the decision returns without reading again', async () => {
    const fetcher = mount([makeCase('one'), makeCase('two')], () =>
      json({ ok: true, inbox: { cases: [makeCase('three')], issues: [] } })
    );
    await userEvent.click(
      await screen.findByTestId('ovie-composer-dock-approve')
    );
    expect(await screen.findByText('Decision three')).toBeInTheDocument();
    const reads = fetcher.mock.calls.filter(
      ([url, init]) => url === '/api/ovie/inbox' && !init?.method
    );
    expect(reads).toHaveLength(1);
  });

  it('restores the ask with Retry when the decision fails', async () => {
    mount([makeCase('one'), makeCase('two')], () => json({}, 500));
    await userEvent.click(
      await screen.findByTestId('ovie-composer-dock-reject')
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not recorded. Retry.'
    );
    expect(screen.getByText('Decision one')).toBeInTheDocument();
    expect(screen.getByTestId('ovie-composer-dock-approve')).toHaveTextContent(
      'Retry'
    );
  });
});

it('uses the same Linear-only queue as Inbox and browses without remounting the composer', async () => {
  const user = userEvent.setup();
  const first = { id: 'one', title: 'Review the launch checklist' };
  const second = { id: 'two', title: 'Confirm the handoff' };
  let issues = [first, second];
  const fetcher = vi.fn(async (...[url]: [string, RequestInit?]) => {
    if (url === '/api/admin/hud/tim-actions') {
      return json({
        observation: 'ok',
        issues: issues.map(({ id, title }, index) => ({
          id,
          title,
          identifier: `JOV-${index + 1}`,
          description: 'Read only replay',
          priority: index + 1,
          createdAt: '2026-10-02T00:00:00Z',
          url: 'https://example.com/ask',
          stateType: 'backlog',
        })),
      });
    }
    if (url === '/api/admin/design-lab/proposals')
      return json({ proposals: [] });
    return json({ cases: [], issues: [] });
  });
  vi.stubGlobal('fetch', fetcher);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <OvieComposerDock />
      <input aria-label='Composer' />
      <OvieInbox showQueue />
    </QueryClientProvider>
  );

  expect(
    await screen.findByTestId('ovie-composer-dock-title')
  ).toHaveTextContent(first.title);
  const inbox = within(screen.getByTestId('ovie-inbox'));
  expect(await inbox.findByText('2 open cases')).toHaveRole('status');
  const next = screen.getByRole('button', { name: 'Next Inbox Case' });
  await user.click(next);
  expect(screen.getByTestId('ovie-composer-dock-title')).toHaveTextContent(
    second.title
  );
  await user.keyboard('{ArrowLeft}');
  expect(screen.getByTestId('ovie-composer-dock-title')).toHaveTextContent(
    first.title
  );
  await user.keyboard('{ArrowRight}');
  const composer = screen.getByRole('textbox', { name: 'Composer' });
  await user.type(composer, 'Keep this draft');
  issues = [{ id: 'inserted', title: 'New queue entry' }, first, second];
  await act(async () => {
    await client.refetchQueries({ queryKey: OVIE_OPERATOR_INBOX_QUERY_KEY });
  });
  expect(screen.getByTestId('ovie-composer-dock-title')).toHaveTextContent(
    second.title
  );
  expect(await inbox.findByText('3 open cases')).toHaveRole('status');
  expect(composer).toHaveValue('Keep this draft');
  expect(composer).toHaveFocus();
  expect(
    fetcher.mock.calls.filter(([url]) => url === '/api/ovie/inbox')
  ).toHaveLength(2);
  expect(
    fetcher.mock.calls.filter(([, init]) => init?.method === 'POST')
  ).toHaveLength(0);
});
