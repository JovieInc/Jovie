import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InboxDecisionTarget, OvieInboxCase } from '@/lib/ovie/inbox';
import { useOvieInboxDecisions } from './useOvieInboxDecisions';

const TARGETS: readonly InboxDecisionTarget[] = [
  { kind: 'summer', id: 'one' },
  { kind: 'design', id: 'one', dayBucket: '2026-12-27' },
  { kind: 'visual', id: 'one', surfaceId: 'home' },
  { kind: 'linear', id: 'one' },
];

const REFUSALS: readonly (readonly [string, () => Response | Error])[] = [
  ['no reason given', () => new Response('{}', { status: 409 })],
  [
    'no payment to refund',
    () => Response.json({ error: 'no_subscription' }, { status: 409 }),
  ],
  [
    'artist held elsewhere',
    () => Response.json({ error: 'identity_conflict' }, { status: 409 }),
  ],
  [
    'another answer running',
    () => Response.json({ error: 'decision_in_progress' }, { status: 409 }),
  ],
  ['signed out', () => new Response('{}', { status: 401 })],
  ['not allowed', () => new Response('{}', { status: 403 })],
  ['gone', () => new Response('{}', { status: 404 })],
  ['server fault', () => new Response('<html>', { status: 500 })],
  ['offline', () => new TypeError('Failed to fetch')],
];

const caseFor = (decisionTarget: InboxDecisionTarget): OvieInboxCase => ({
  contract: 'jovie.interaction-case/v1',
  id: `${decisionTarget.kind}:one`,
  kind: 'autonomous_action',
  source: { system: decisionTarget.kind, id: 'one', revision: null },
  title: 'First decision',
  body: '',
  recommendation: '',
  owner: 'founder',
  state: 'needs_you',
  priority: 1,
  createdAt: '2026-10-02T00:00:00Z',
  nextAction: 'Review',
  waitingUntil: null,
  decisionDefault: null,
  confidence: null,
  evidence: [],
  decisionTarget,
});

function mount(item: OvieInboxCase, answer: () => Response | Error) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== 'POST')
        return Response.json({ cases: [item], issues: [] });
      const result = answer();
      if (result instanceof Error) throw result;
      return result;
    })
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderHook(() => useOvieInboxDecisions(), {
    wrapper: ({ children }: { readonly children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

/**
 * An answer that is not saved never looks saved (JOV-18373). Every kind of
 * ask, every way a save can fail: the ask stays, the answer is kept and
 * offered again, and nothing says it was recorded.
 */
describe.each(TARGETS)('an unsaved $kind answer', target => {
  it.each(REFUSALS)('stays open and says so: %s', async (_name, answer) => {
    const item = caseFor(target);
    const { result } = mount(item, answer);
    await waitFor(() => expect(result.current.query.data).toBeDefined());
    await act(() => result.current.decideNow(item, 'reject', 'why'));
    await waitFor(() => expect(result.current.submitting).toBe(false));
    expect(result.current.receipt).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.failure).toMatchObject({
      decision: 'reject',
      notes: 'why',
      message: expect.stringMatching(/^Not saved\./),
    });
    expect(result.current.query.data?.cases).toHaveLength(1);
    expect(localStorage.getItem('ovie:unsaved-decisions')).toContain('reject');
  });
});

it('says saved only once the server has the answer', async () => {
  const item = caseFor(TARGETS[0]!);
  let settle: (value: Response) => void = () => {};
  const { result } = mount(item, () => new Response('{}'));
  await waitFor(() => expect(result.current.query.data).toBeDefined());
  vi.mocked(fetch).mockImplementationOnce(
    () =>
      new Promise<Response>(resolve => {
        settle = resolve;
      })
  );
  act(() => void result.current.decideNow(item, 'reject'));
  expect(result.current.receipt).toMatchObject({ saved: false });
  await act(async () => settle(new Response('{}')));
  await waitFor(() =>
    expect(result.current.receipt).toMatchObject({ saved: true })
  );
  expect(localStorage.getItem('ovie:unsaved-decisions')).toBeNull();
});

/**
 * Design Review "could not load" because reading it asked for a fresh passkey.
 * Reads use `purpose: 'read'`; only writes ask for the passkey.
 */
it('never asks for a passkey just to read', () => {
  const api = join(process.cwd(), 'app/api');
  const offenders = readdirSync(api, { recursive: true, encoding: 'utf8' })
    .filter(file => file.endsWith('route.ts'))
    .filter(file =>
      /export const GET = defineRoute\(\s*\{[^}]*?session: 'fresh'/.test(
        readFileSync(join(api, file), 'utf8')
      )
    );
  expect(offenders).toEqual([]);
});
