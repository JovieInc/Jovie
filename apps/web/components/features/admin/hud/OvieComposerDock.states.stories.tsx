import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { expect, screen, userEvent } from 'storybook/test';
import type { OvieInbox as Inbox, OvieInboxCase } from '@/lib/ovie/inbox';
import { OvieComposerDock } from './OvieComposerDock';
import { OVIE_OPERATOR_INBOX_QUERY_KEY } from './useOvieInboxDecisions';

/**
 * State coverage for the operator inbox dock; the default look lives in
 * OvieComposerDock.stories.tsx.
 */
function summerCase(id: string, title: string): OvieInboxCase {
  return {
    contract: 'jovie.interaction-case/v1',
    id: `summer:${id}`,
    kind: 'spend',
    source: { system: 'summer', id, revision: null },
    title,
    body: 'Exact proposal',
    recommendation: 'Approve the current draft.',
    owner: 'founder',
    state: 'needs_you',
    priority: 1,
    createdAt: '2026-10-02T12:00:00Z',
    nextAction: 'Review',
    waitingUntil: null,
    decisionDefault: null,
    confidence: null,
    evidence: [],
    decisionTarget: { kind: 'summer', id },
  } satisfies OvieInboxCase;
}

const ONE_CASE: Inbox = {
  cases: [summerCase('one', 'Ship the release announcement to 214 followers')],
  issues: [],
};

interface ApiMockWindow extends Window {
  __jovieApiMock?: (request: {
    url: URL;
    init?: RequestInit;
  }) => Response | undefined;
}

function Fixture({
  children,
  inbox,
  inboxStatus = 200,
  decisionStatus = 503,
}: {
  children: ReactNode;
  inbox?: Inbox;
  inboxStatus?: number;
  decisionStatus?: number;
}) {
  const [client] = useState(() => {
    const result = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    if (inbox) result.setQueryData(OVIE_OPERATOR_INBOX_QUERY_KEY, inbox);
    return result;
  });
  useEffect(() => {
    const apiWindow = window as ApiMockWindow;
    const previous = apiWindow.__jovieApiMock;
    apiWindow.__jovieApiMock = ({ url, init }) => {
      if (url.pathname === '/api/ovie/inbox' && init?.method === 'POST')
        return new Response('{}', { status: decisionStatus });
      if (url.pathname === '/api/ovie/inbox')
        return inbox
          ? Response.json(inbox)
          : new Response(JSON.stringify({ message: 'Forbidden' }), {
              status: inboxStatus,
            });
      if (url.pathname === '/api/admin/hud/tim-actions')
        return Response.json({ observation: 'empty' });
      if (url.pathname === '/api/admin/design-lab/proposals')
        return Response.json({ proposals: [] });
      return previous?.({ url, init });
    };
    return () => {
      apiWindow.__jovieApiMock = previous;
    };
  }, [inbox, inboxStatus, decisionStatus]);
  return (
    <QueryClientProvider client={client}>
      <div className='max-w-2xl p-4'>{children}</div>
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Features/Admin/Hud/OvieComposerDock States',
  component: OvieComposerDock,
  parameters: { layout: 'fullscreen', backgrounds: { default: 'dark' } },
} satisfies Meta<typeof OvieComposerDock>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Error: a decision that is not recorded restores the card and offers Retry. */
export const ErrorDecisionNotRecorded: Story = {
  decorators: [
    Story => (
      <Fixture inbox={ONE_CASE}>
        <Story />
      </Fixture>
    ),
  ],
  play: async () => {
    await userEvent.click(screen.getByTestId('ovie-composer-dock-approve'));
    await expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not recorded. Retry.'
    );
  },
};

/** Permission denied: a non-operator read returns nothing instead of leaking. */
export const PermissionDeniedNoOperatorAccount: Story = {
  decorators: [
    Story => (
      <Fixture inboxStatus={403}>
        <Story />
      </Fixture>
    ),
  ],
  play: async () => {
    await expect(screen.queryByTestId('ovie-composer-dock')).toBeNull();
  },
};

/** RTL overflow: Arabic case copy keeps the decision buttons at the end edge. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Fixture
          inbox={{
            cases: [
              summerCase(
                'rtl',
                'أرسل إعلان الإصدار إلى مئتين وأربعة عشر متابعًا مع رابط الحجز المسبق'
              ),
            ],
            issues: [],
          }}
        >
          <Story />
        </Fixture>
      </div>
    ),
  ],
  play: async () => {
    await expect(screen.getByText(/أرسل إعلان الإصدار/)).toBeVisible();
  },
};
