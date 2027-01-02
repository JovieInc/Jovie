// @coverage-via apps/web/components/features/admin/hud/OvieCustomerVoiceReplyDraft.test.tsx

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { OvieInbox } from './OvieInbox';

vi.mock('next/dynamic', async () => {
  const { OvieInboxBody } =
    await vi.importActual<typeof import('./OvieInboxBody')>('./OvieInboxBody');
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Ovie Inbox customer voice reply drafts', () => {
  it('shows the draft editor on pending outbound replies', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            cases: [
              {
                ...item,
                customerVoiceReplyEdit: {
                  cardId: 'sc_reply',
                  draftBody: 'Hi Sam, thanks for writing in.',
                },
              },
            ],
            issues: [],
          }),
          { status: 200 }
        )
      )
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <OvieInbox />
      </QueryClientProvider>
    );
    await screen.findByLabelText('Reply draft (edit before you approve)');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeVisible();
  });

  it('disables Approve while the reply textarea is unsaved', async () => {
    const { default: userEvent } = await import('@testing-library/user-event');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            cases: [
              {
                ...item,
                customerVoiceReplyEdit: {
                  cardId: 'sc_reply',
                  draftBody: 'Hi Sam, thanks for writing in.',
                },
              },
            ],
            issues: [],
          }),
          { status: 200 }
        )
      )
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <OvieInbox />
      </QueryClientProvider>
    );
    const draft = await screen.findByLabelText(
      'Reply draft (edit before you approve)'
    );
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    await userEvent.setup().type(draft, ' extra');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });
});
