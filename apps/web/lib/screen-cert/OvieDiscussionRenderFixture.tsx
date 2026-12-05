'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { OvieComposerDock } from '@/components/features/admin/hud/OvieComposerDock';
import { OvieInbox } from '@/components/features/admin/hud/OvieInbox';
import { OVIE_INBOX_QUERY_KEY } from '@/components/features/admin/hud/useOvieInboxDecisions';
import type { OvieInbox as Inbox } from '@/lib/ovie/inbox';

const fixtureInbox: Inbox = {
  cases: [
    {
      contract: 'jovie.interaction-case/v1',
      id: 'summer:capture-decision',
      kind: 'spend',
      source: { system: 'summer', id: 'capture-decision', revision: null },
      title: 'Review the release announcement',
      body: 'Check the draft copy before scheduling the announcement.',
      recommendation: 'Approve the announcement draft.',
      owner: 'founder',
      state: 'needs_you',
      priority: 1,
      createdAt: '2026-10-02T12:00:00Z',
      nextAction: 'Review',
      waitingUntil: null,
      decisionDefault: null,
      confidence: null,
      evidence: [],
      decisionTarget: { kind: 'summer', id: 'capture-decision' },
    },
  ],
  issues: [],
};

export function OvieDiscussionRenderFixture() {
  const [client] = useState(() => {
    const cache = new QueryClient();
    cache.setQueryDefaults(OVIE_INBOX_QUERY_KEY, { enabled: false });
    cache.setQueryData(OVIE_INBOX_QUERY_KEY, fixtureInbox);
    return cache;
  });

  return (
    <QueryClientProvider client={client}>
      <main
        className='mx-auto grid max-w-3xl min-w-0 gap-5 p-4 sm:p-6'
        data-testid='ovie-discussion-render-fixture'
      >
        <OvieComposerDock />
        <OvieInbox />
      </main>
    </QueryClientProvider>
  );
}
