'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode } from 'react';
import { useOptionalDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { queryKeys } from '@/lib/queries/keys';
import { ApprovalBar } from './ApprovalBar';
import { type Approval, keyOf } from './approval';
import { decide, suggestedLinks } from './decisions';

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
    queryFn: ({ signal }) => suggestedLinks(profileId, signal),
  });
  return (
    <ApprovalBar
      busy={busy}
      items={[...(inbox.data ?? []), ...(links.data ?? [])]}
      onDecision={async (item, choice, reason) => {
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
    </ApprovalBar>
  );
}
