'use client';

import { Badge } from '@jovie/ui';
import { Mail, Phone } from 'lucide-react';
import {
  TableActionMenu,
  type TableActionMenuItem,
} from '@/components/atoms/table-action-menu';
import { toast } from '@/components/feedback';
import { convertContextMenuItems } from '@/components/organisms/table';
import { PersonCell } from '@/components/organisms/table/atoms/PersonCell';
import type { EditableContact } from '@/features/dashboard/hooks/useContactsManager';
import {
  getContactRoleLabel,
  summarizeTerritories,
} from '@/lib/contacts/constants';
import type { ColumnDef } from '@/lib/tanstack-table';
import { createColumnHelper } from '@/lib/tanstack-table';
import { buildContactActions } from './contact-actions';

const contactColumnHelper = createColumnHelper<EditableContact>();

function ContactIdentityCell({
  contact,
  phone,
}: Readonly<{ contact: EditableContact; phone?: boolean }>) {
  const name = contact.personName?.trim() || contact.companyName?.trim();
  if (!name) return <span className='text-tertiary-token'>—</span>;
  if (phone)
    return (
      <div className='min-w-0'>
        <PersonCell name={name} />
        <div className='truncate pl-7 text-app leading-4 text-tertiary-token'>
          {getContactRoleLabel(contact.role, contact.customLabel)}
        </div>
      </div>
    );
  return <PersonCell name={name} />;
}

function copyToClipboard(text: string, label: string) {
  void navigator.clipboard.writeText(text);
  toast.success(`${label} copied`);
}

/**
 * Click handler for copy buttons using data attributes.
 * Avoids creating new function instances on every render.
 */
function handleCopyClick(e: React.MouseEvent<HTMLButtonElement>) {
  e.stopPropagation();
  const text = e.currentTarget.dataset.copyText;
  const label = e.currentTarget.dataset.copyLabel;
  if (text && label) {
    copyToClipboard(text, label);
  }
}

export interface ContactColumnCallbacks {
  readonly onEdit?: (contact: EditableContact) => void;
  readonly phone?: boolean;
  readonly onDelete: (contact: EditableContact) => void;
}

// biome-ignore lint/suspicious/noExplicitAny: TanStack Table column defs require any for mixed accessor types
type ContactColumnDef = ColumnDef<EditableContact, any>;

export function createContactColumns(
  callbacks: ContactColumnCallbacks
): ContactColumnDef[] {
  const columns: ContactColumnDef[] = [
    // Identity column: one clear name; company details stay in the rail.
    contactColumnHelper.display({
      id: 'nameCompany',
      header: 'Name',
      cell: ({ row }) => (
        <ContactIdentityCell contact={row.original} phone={callbacks.phone} />
      ),
      size: 240,
    }),

    // Role column
    contactColumnHelper.accessor('role', {
      id: 'role',
      header: 'Role',
      cell: ({ row }) => {
        const contact = row.original;
        const label = getContactRoleLabel(contact.role, contact.customLabel);
        return <span className='font-caption text-primary-token'>{label}</span>;
      },
      size: 180,
    }),

    // Territories column
    contactColumnHelper.accessor('territories', {
      id: 'territories',
      header: 'Territories',
      cell: ({ row }) => {
        const { summary } = summarizeTerritories(row.original.territories);
        return <Badge size='sm'>{summary}</Badge>;
      },
      size: 140,
    }),

    // Email column
    contactColumnHelper.accessor('email', {
      id: 'email',
      header: 'Email',
      cell: ({ row }) => {
        const email = row.original.email;
        if (!email) return <span className='text-tertiary-token'>—</span>;
        return (
          <button
            type='button'
            onClick={handleCopyClick}
            data-copy-text={email}
            data-copy-label='Email'
            className='group flex items-center gap-1.5 text-secondary-token hover:text-primary-token transition-colors'
          >
            <Mail className='h-3.5 w-3.5 text-tertiary-token group-hover:text-primary-token' />
            <span className='truncate max-w-40'>{email}</span>
          </button>
        );
      },
      size: 200,
    }),

    // Phone column
    contactColumnHelper.accessor('phone', {
      id: 'phone',
      header: 'Phone',
      cell: ({ row }) => {
        const phone = row.original.phone;
        if (!phone) return <span className='text-tertiary-token'>—</span>;
        return (
          <button
            type='button'
            onClick={handleCopyClick}
            data-copy-text={phone}
            data-copy-label='Phone'
            className='group flex items-center gap-1.5 text-secondary-token hover:text-primary-token transition-colors'
          >
            <Phone className='h-3.5 w-3.5 text-tertiary-token group-hover:text-primary-token' />
            <span className='truncate max-w-30'>{phone}</span>
          </button>
        );
      },
      size: 160,
    }),

    // Actions column with dropdown menu
    contactColumnHelper.display({
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const contact = row.original;
        const items: TableActionMenuItem[] = convertContextMenuItems(
          buildContactActions(contact, {
            onEdit: callbacks.onEdit,
            onDelete: callbacks.onDelete,
          })
        );

        return (
          <div className='flex items-center justify-end'>
            <TableActionMenu items={items} align='end' />
          </div>
        );
      },
      size: 48,
      meta: {
        headerVisibility: 'sr-only',
        actionVisibility: 'contextual',
      },
    }),
  ];
  return callbacks.phone
    ? columns.filter(
        column => column.id === 'nameCompany' || column.id === 'actions'
      )
    : columns;
}
