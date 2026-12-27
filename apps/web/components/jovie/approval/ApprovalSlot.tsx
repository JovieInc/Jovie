'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useOptionalDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { queryKeys } from '@/lib/queries/keys';
import type { ApprovalBar } from './ApprovalBar';
import { ApprovalMotion } from './ApprovalMotion';
import { type Approval, keyOf } from './approval';

export function ApprovalSlot({
  children,
  disabled,
  busy,
}: {
  readonly children: ReactNode;
  readonly disabled?: boolean;
  readonly busy?: boolean;
}) {
  const profileId = useOptionalDashboardData()?.selectedProfile?.id;
  return profileId && !disabled ? (
    <ConnectedSlot key={profileId} profileId={profileId} busy={busy}>
      {children}
    </ConnectedSlot>
  ) : (
    children
  );
}

type Bar = typeof ApprovalBar;

/**
 * The bar loads once an approval waits, so opening the app never pays for it.
 * It takes over the box between messages, never under someone who is typing.
 */
function useApprovalBar(wanted: boolean) {
  const [loaded, setLoaded] = useState<{ Bar: Bar } | null>(null);
  // The bar's first frame shows the ask box, so the approval animates in.
  const [ready, setReady] = useState(false);
  const wantedNow = useRef(wanted);
  useEffect(() => {
    wantedNow.current = wanted;
    if (!wanted || loaded) return;
    void import('./ApprovalBar').then(({ ApprovalBar: Bar }) => {
      if (wantedNow.current) setLoaded({ Bar });
    });
    return () => {
      wantedNow.current = false;
    };
  }, [wanted, loaded]);
  useEffect(() => {
    if (loaded) setReady(true);
  }, [loaded]);
  return { Bar: loaded?.Bar, ready };
}

function ConnectedSlot({
  children,
  profileId,
  busy,
}: {
  readonly children: ReactNode;
  readonly profileId: string;
  readonly busy?: boolean;
}) {
  const client = useQueryClient();
  const inboxKey = ['composer-approvals', profileId] as const;
  const linksKey = ['composer-links', profileId] as const;
  const inbox = useQuery({
    queryKey: inboxKey,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const { readApprovals } = await import('./read-approvals');
      signal.throwIfAborted();
      const items = await readApprovals(profileId);
      signal.throwIfAborted();
      return items;
    },
  });
  const links = useQuery({
    queryKey: linksKey,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const { suggestedLinks } = await import('./decisions');
      return suggestedLinks(profileId, signal);
    },
  });
  const items = [...(inbox.data ?? []), ...(links.data ?? [])];
  const waiting = items.some(item => item.actionable !== false);
  const { Bar, ready } = useApprovalBar(waiting && !busy);
  if (!Bar) return <ApprovalMotion active={false} composer={children} />;
  return (
    <Bar
      busy={busy}
      items={ready ? items : []}
      onDecision={async (item, choice, reason) => {
        const { decide } = await import('./decisions');
        await decide(item, choice, reason);
        const queryKey = 'profileId' in item ? linksKey : inboxKey;
        await client.cancelQueries({ queryKey });
        client.setQueryData<Approval[]>(queryKey, old =>
          old?.filter(row => keyOf(row) !== keyOf(item))
        );
        if (item.kind === 'task')
          void client.invalidateQueries({ queryKey: queryKeys.tasks.all });
        void client.invalidateQueries({ queryKey });
      }}
    >
      {children}
    </Bar>
  );
}
