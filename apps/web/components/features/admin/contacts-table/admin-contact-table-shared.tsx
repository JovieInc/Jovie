// @coverage-via apps/web/components/features/admin/contacts-table/AdminContactsTable.test.tsx
'use client';

import { Badge } from '@jovie/ui';
import { PersonCell } from '@/components/organisms/table/atoms/PersonCell';
import {
  type ContactLifecycleStage,
  getContactLifecycleStageLabel,
} from '@/lib/contacts/lifecycle';
import { personDisplayName } from '@/lib/contacts/person-display-name';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import type { AdminContactRow } from './AdminContactsTable';

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

export function formatAdminContactDate(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
}

const STAGE_BADGE_VARIANT: Record<
  ContactLifecycleStage,
  'secondary' | 'primary' | 'success' | 'warning' | 'error'
> = {
  suggested: 'secondary',
  approved: 'secondary',
  outreach: 'secondary',
  profile_created: 'secondary',
  certified: 'primary',
  signed_up: 'secondary',
  claimed: 'secondary',
  activated: 'success',
  paying: 'success',
  churned: 'warning',
};

export function AdminContactStageBadge({
  stage,
}: {
  readonly stage: ContactLifecycleStage;
}) {
  return (
    <Badge size='sm' variant={STAGE_BADGE_VARIANT[stage]}>
      {getContactLifecycleStageLabel(stage)}
    </Badge>
  );
}

const adminContactColumn = createColumnHelper<AdminContactRow>();

export const ADMIN_CONTACT_COLUMNS = [
  adminContactColumn.display({
    id: 'name',
    header: 'Name',
    cell: ({ row }) => (
      <PersonCell
        name={personDisplayName({
          displayName: row.original.displayName,
          email: row.original.email,
          handle: row.original.handle,
        })}
        avatarUrl={row.original.avatarUrl}
      />
    ),
    size: 260,
  }),
  adminContactColumn.accessor('email', {
    header: 'Email',
    cell: ({ getValue }) => getValue() ?? '—',
    size: 240,
  }),
  adminContactColumn.accessor('handle', {
    header: 'Handle',
    cell: ({ getValue }) => {
      const handle = getValue();
      return handle ? `@${handle}` : '—';
    },
    size: 140,
  }),
  adminContactColumn.accessor('stage', {
    header: 'Stage',
    cell: ({ getValue }) => <AdminContactStageBadge stage={getValue()} />,
    size: 120,
  }),
  adminContactColumn.accessor('sources', {
    header: 'Sources',
    cell: ({ getValue }) => getValue().join(', '),
    size: 160,
  }),
  adminContactColumn.accessor('activityAt', {
    header: 'Last Activity',
    cell: ({ getValue }) => formatAdminContactDate(getValue()),
    size: 120,
  }),
] as ColumnDef<AdminContactRow, unknown>[];
