/**
 * Every kind of item the operator inbox can show, pressed Approve and Reject,
 * must reach its route and be recorded, also when the session has no live
 * passkey step-up. On 2026-12-26 Approve above the Ovie composer answered
 * "Not recorded" with no way to verify, for every item behind the passkey.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fixtureInventory,
  fixtureRow,
} from '@/lib/ovie/certifications/fixtures';
import type { InboxDecisionTarget, OvieInboxCase } from '@/lib/ovie/inbox';
import { OvieComposerDock } from './OvieComposerDock';
import { OvieInbox } from './OvieInbox';

const m = vi.hoisted(() => ({
  unlock: vi.fn(),
  desktop: vi.fn(() => false),
  openBrowser: vi.fn(async () => ({ ok: true })),
}));
vi.mock('@/lib/workspace-lock/unlock-with-passkey', () => ({
  unlockWithPasskey: m.unlock,
}));
vi.mock('@/lib/desktop/electron-bridge', () => ({
  isDesktopEnvironment: m.desktop,
  openCurrentOvieInBrowser: m.openBrowser,
}));
vi.mock(
  '@/components/features/opportunity-inbox/FounderReviewRecorder',
  () => ({ FounderReviewRecorder: () => null })
);

function made(
  target: InboxDecisionTarget,
  extra: Partial<OvieInboxCase> = {}
): OvieInboxCase {
  return {
    contract: 'jovie.interaction-case/v1',
    id: `made-up:${target.kind}`,
    kind: 'spend',
    source: { system: target.kind, id: 'made-up', revision: null },
    title: 'A made-up decision',
    body: 'Invented for this test.',
    recommendation: 'Do the made-up thing',
    owner: 'founder',
    state: 'needs_you',
    priority: 1,
    createdAt: '2026-10-02T00:00:00Z',
    nextAction: 'Review',
    waitingUntil: null,
    decisionDefault: null,
    confidence: null,
    evidence: [],
    decisionTarget: target,
    ...extra,
  };
}

interface Press {
  readonly name: string;
  readonly surface: 'dock' | 'inbox';
  readonly item: OvieInboxCase;
  readonly note?: { readonly label: string; readonly text: string };
  readonly press: string;
  readonly url: string;
  readonly body: Record<string, unknown>;
}

const summer = made({ kind: 'summer', id: 'made-up' });
const visual = made({ kind: 'visual', id: 'run', surfaceId: 'home' });
const linear = made(
  { kind: 'linear', id: 'made-up' },
  { answers: ['Ship it', 'Hold it'] }
);
const buyer = made(
  { kind: 'summer', id: 'made-up', buyerCheck: true },
  {
    buyerScreenshot: { href: '/api/admin/hud/visual-qa/r/h/after', label: 'H' },
  }
);
const design = made({ kind: 'design', id: 'made-up', dayBucket: '2026-10-02' });
const row = fixtureInventory([fixtureRow()]).rows[0]!;
const certification = made(
  { kind: 'certification', id: 'made-up', evidenceDigest: 'digest' },
  { certification: { row, card: null } }
);

const summerUrl = '/api/ovie/summer-cards/made-up/decision';
const visualUrl = '/api/admin/hud/visual-qa/run/review';
const linearUrl = '/api/admin/hud/tim-actions';
const designUrl = '/api/admin/design-lab/proposals/made-up/review';
const certUrl = '/api/ovie/certifications/decisions';
const designNote = {
  label: 'Review notes (required to reject)',
  text: 'Keep the old one.',
};
const certNote = { label: 'Decision notes', text: 'Missing proof.' };

const PRESSES: readonly Press[] = [
  ...(['dock', 'inbox'] as const).flatMap(surface => [
    {
      name: 'Summer card',
      surface,
      item: summer,
      press: 'Approve',
      url: summerUrl,
      body: { decision: 'approve' },
    },
    {
      name: 'Summer card',
      surface,
      item: summer,
      press: 'Reject',
      url: summerUrl,
      body: { decision: 'reject' },
    },
    {
      name: 'visual change',
      surface,
      item: visual,
      press: 'Approve',
      url: visualUrl,
      body: { surfaceId: 'home', decision: 'accepted' },
    },
    {
      name: 'visual change',
      surface,
      item: visual,
      press: 'Reject',
      url: visualUrl,
      body: { surfaceId: 'home', decision: 'rejected' },
    },
  ]),
  {
    name: 'Linear ask, first answer',
    surface: 'dock',
    item: linear,
    press: 'Ship it',
    url: linearUrl,
    body: { issueId: 'made-up', answer: 'Ship it' },
  },
  {
    name: 'Linear ask, second answer',
    surface: 'dock',
    item: linear,
    press: 'Hold it',
    url: linearUrl,
    body: { issueId: 'made-up', answer: 'Hold it' },
  },
  {
    name: 'Linear ask',
    surface: 'inbox',
    item: linear,
    press: 'Mark done',
    url: linearUrl,
    body: { issueId: 'made-up' },
  },
  {
    name: 'buyer check',
    surface: 'inbox',
    item: buyer,
    press: 'Yes',
    url: summerUrl,
    body: { decision: 'approve' },
  },
  {
    name: 'buyer check',
    surface: 'inbox',
    item: buyer,
    press: 'No',
    url: summerUrl,
    body: { decision: 'reject' },
  },
  {
    name: 'design proposal',
    surface: 'inbox',
    item: design,
    press: 'Approve',
    url: designUrl,
    body: { dayBucket: '2026-10-02', decision: 'yes', notes: null },
  },
  {
    name: 'design proposal',
    surface: 'inbox',
    item: design,
    note: designNote,
    press: 'Reject',
    url: designUrl,
    body: { dayBucket: '2026-10-02', decision: 'no', notes: designNote.text },
  },
  {
    name: 'certification',
    surface: 'inbox',
    item: certification,
    press: 'Certify',
    url: certUrl,
    body: { rowId: 'made-up', decision: 'approved' },
  },
  {
    name: 'certification',
    surface: 'inbox',
    item: certification,
    note: certNote,
    press: 'Reject',
    url: certUrl,
    body: { rowId: 'made-up', decision: 'rejected', notes: certNote.text },
  },
];

/** A server that records decisions, and refuses them without a passkey. */
function server(item: OvieInboxCase, session: { unlocked: boolean }) {
  const recorded: { url: string; body: unknown }[] = [];
  const refused: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        if (!session.unlocked) {
          refused.push(url);
          return Response.json(
            { error: 'Verify', code: 'PASSKEY_STEP_UP_REQUIRED' },
            { status: 403 }
          );
        }
        recorded.push({ url, body: JSON.parse(String(init.body)) });
        return Response.json({ ok: true });
      }
      if (url === linearUrl) return Response.json({ observation: 'empty' });
      if (url === '/api/admin/design-lab/proposals')
        return Response.json({ proposals: [] });
      return Response.json({
        cases: recorded.length ? [] : [item],
        issues: [],
      });
    })
  );
  return { recorded, refused };
}

function mount(surface: Press['surface']) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      {surface === 'dock' ? <OvieComposerDock /> : <OvieInbox showQueue />}
    </QueryClientProvider>
  );
}

function passkeyError(message: string) {
  return Object.assign(new Error(message), { name: 'PasskeyStepUpError' });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.desktop.mockReturnValue(false);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('a press on any Ovie inbox item is recorded', () => {
  it('covers every decision target kind', () => {
    const kinds: Record<InboxDecisionTarget['kind'], true> = {
      summer: true,
      visual: true,
      design: true,
      linear: true,
      certification: true,
    };
    expect(new Set(PRESSES.map(p => p.item.decisionTarget?.kind))).toEqual(
      new Set(Object.keys(kinds))
    );
  });

  describe.each([
    ['with a verified passkey', true],
    ['after asking for the passkey once', false],
  ])('%s', (_, unlocked) => {
    it.each(PRESSES)('$surface: $name, $press', async press => {
      const user = userEvent.setup();
      const session = { unlocked };
      m.unlock.mockImplementation(async () => {
        session.unlocked = true;
      });
      const { recorded, refused } = server(press.item, session);
      mount(press.surface);
      if (press.note) {
        await user.type(
          await screen.findByLabelText(press.note.label),
          press.note.text
        );
      }
      await user.click(
        await screen.findByRole('button', { name: press.press })
      );

      await waitFor(() => expect(recorded).toHaveLength(1));
      expect(recorded[0]).toEqual({
        url: press.url,
        body: expect.objectContaining(press.body),
      });
      expect(m.unlock).toHaveBeenCalledTimes(unlocked ? 0 : 1);
      expect(refused).toEqual(unlocked ? [] : [press.url]);
      await waitFor(() => {
        expect(screen.queryByTestId('ovie-composer-dock')).toBeNull();
        expect(screen.queryByTestId('ovie-inbox-decision')).toBeNull();
      });
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });
});

describe('a passkey that is not verified', () => {
  it('brings the card back with the reason and repeats the same answer', async () => {
    const user = userEvent.setup();
    const session = { unlocked: false };
    m.unlock.mockRejectedValueOnce(passkeyError('The prompt was canceled.'));
    const { recorded } = server(linear, session);
    mount('dock');
    await user.click(await screen.findByRole('button', { name: 'Hold it' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not recorded. The prompt was canceled.'
    );
    expect(
      screen.queryByRole('button', { name: 'Open In Browser' })
    ).toBeNull();
    expect(recorded).toHaveLength(0);

    m.unlock.mockImplementation(async () => {
      session.unlocked = true;
    });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(recorded).toHaveLength(1));
    expect(recorded[0]?.body).toEqual({
      issueId: 'made-up',
      answer: 'Hold it',
    });
  });

  it.each(['dock', 'inbox'] as const)(
    'offers the browser from the Mac app %s',
    async surface => {
      const user = userEvent.setup();
      m.desktop.mockReturnValue(true);
      m.unlock.mockRejectedValue(passkeyError('Use your browser.'));
      const { recorded } = server(summer, { unlocked: false });
      mount(surface);
      await user.click(await screen.findByRole('button', { name: 'Approve' }));
      await user.click(
        await screen.findByRole('button', { name: 'Open In Browser' })
      );
      expect(m.openBrowser).toHaveBeenCalledTimes(1);
      expect(recorded).toHaveLength(0);
    }
  );

  it('does not ask for a passkey when the server refuses for another reason', async () => {
    const user = userEvent.setup();
    server(summer, { unlocked: true });
    const reads = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) =>
        init?.method === 'POST'
          ? Promise.resolve(
              Response.json({ error: 'Forbidden' }, { status: 403 })
            )
          : reads(url, init)
      )
    );
    mount('dock');
    await user.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not recorded. Retry.'
    );
    expect(m.unlock).not.toHaveBeenCalled();
  });
});
