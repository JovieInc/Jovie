'use client';

import { AdminContactStageMark } from '@/components/features/admin/contacts/AdminContactStageMark';
import { PersonCell } from '@/components/organisms/table/atoms/PersonCell';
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

export { AdminContactStageMark as AdminContactStageBadge } from '@/components/features/admin/contacts/AdminContactStageMark';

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
    cell: ({ getValue }) => <AdminContactStageMark stage={getValue()} />,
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
