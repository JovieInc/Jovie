'use client';

import type { CommonDropdownItem } from '@jovie/ui';
import { useDebouncer } from '@tanstack/react-pacer';
import { useEffect, useRef, useState } from 'react';
import {
  DrawerEntityAvatar,
  defineEntityRail,
  EntityRail,
  type EntityRailProperty,
} from '@/components/molecules/drawer';
import { convertToCommonDropdownItems } from '@/components/organisms/table';
import { COPY_FALLBACKS } from '@/data/copyFallbacks';
import {
  CONTACT_ROLE_OPTIONS,
  CONTACT_TERRITORY_PRESETS,
  getContactRoleLabel,
  summarizeTerritories,
} from '@/lib/contacts/constants';
import { PACER_TIMING } from '@/lib/pacer/hooks/timing';
import type {
  ContactChannel,
  ContactRole,
  EditableContact,
} from '@/types/contacts';
import { buildContactActions } from './contact-actions';

interface Props {
  readonly contact: EditableContact | null;
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onUpdate: (updates: Partial<EditableContact>) => void;
  readonly onSave: () => void | Promise<void>;
  readonly onDelete: () => void;
  readonly contextMenuItems?: CommonDropdownItem[];
}
type Input = {
  contact: EditableContact;
  actions: CommonDropdownItem[];
  save: (changes: Partial<EditableContact>) => Promise<void>;
};

export const contactRail = defineEntityRail<Input>()(
  ({ contact, actions, save }) => {
    const title =
      contact.personName?.trim() ||
      contact.companyName?.trim() ||
      COPY_FALLBACKS.contact;
    const role = getContactRoleLabel(contact.role, contact.customLabel);
    function text(
      label: string,
      key: 'personName' | 'companyName' | 'email' | 'phone'
    ): EntityRailProperty {
      const value = contact[key];
      return {
        label,
        value,
        copyValue:
          key === 'email' || key === 'phone' ? (value ?? undefined) : undefined,
        editor: { kind: 'text', save: next => save({ [key]: next }) },
      };
    }
    const items: EntityRailProperty[] = [
      text('Name', 'personName'),
      text('Company', 'companyName'),
      {
        label: 'Role',
        value: role,
        editor: {
          kind: 'choice',
          options: CONTACT_ROLE_OPTIONS,
          save: value => save({ role: value as ContactRole }),
        },
      },
      text('Email', 'email'),
      text('Phone', 'phone'),
    ];
    if (contact.email && contact.phone)
      items.push({
        label: 'Preferred',
        value:
          contact.preferredChannel === 'email'
            ? 'Email'
            : contact.preferredChannel === 'phone'
              ? 'Phone'
              : 'Choose',
        editor: {
          kind: 'choice',
          options: [
            { label: 'Email', value: 'email' },
            { label: 'Phone', value: 'phone' },
          ],
          save: value => save({ preferredChannel: value as ContactChannel }),
        },
      });
    items.push({
      label: 'Territories',
      value: contact.territories,
      editor: {
        kind: 'chips',
        options: [
          ...new Set([...CONTACT_TERRITORY_PRESETS, ...contact.territories]),
        ].map(value => ({ label: value, value })),
        save: values =>
          save({
            territories:
              values.includes('Worldwide') &&
              !contact.territories.includes('Worldwide')
                ? ['Worldwide']
                : values.filter(v => v !== 'Worldwide'),
          }),
      },
    });
    return {
      identity: {
        title,
        who: role,
        picture: <DrawerEntityAvatar name={title} />,
      },
      actions,
      keyValues: contact.territories.length
        ? [
            {
              label: 'Coverage',
              value: summarizeTerritories(contact.territories).summary,
            },
          ]
        : [],
      nextStep:
        contact.preferredChannel === 'phone' && contact.phone
          ? 'open-phone'
          : contact.email
            ? 'open-email'
            : contact.phone
              ? 'open-phone'
              : undefined,
      tabs: [
        {
          id: 'contact',
          label: 'Details',
          sections: [{ kind: 'properties', items }],
        },
      ],
    };
  }
);

type Completion = { resolve: () => void; reject: (error: unknown) => void };
export function ContactDetailSidebar({
  contact,
  isOpen,
  onClose,
  onUpdate,
  onSave,
  onDelete,
  contextMenuItems,
}: Props) {
  const persist = useRef(onSave);
  useEffect(() => {
    persist.current = onSave;
  }, [onSave]);
  const [queue] = useState(() => new Set<Completion>());
  const debouncer = useDebouncer(
    () => {
      const group = [...queue];
      queue.clear();
      Promise.resolve(persist.current()).then(
        () => {
          for (const item of group) item.resolve();
        },
        error => {
          for (const item of group) item.reject(error);
        }
      );
    },
    { wait: PACER_TIMING.SAVE_DEBOUNCE_MS, onUnmount: d => d.flush() }
  );
  const data = contact
    ? contactRail({
        contact,
        actions:
          contextMenuItems ??
          convertToCommonDropdownItems(
            buildContactActions(contact, { onDelete })
          ),
        save: changes => {
          onUpdate(changes);
          return new Promise<void>((resolve, reject) => {
            queue.add({ resolve, reject });
            debouncer.maybeExecute();
          });
        },
      })
    : null;
  return (
    <EntityRail
      entityType='contact'
      itemId={contact?.id}
      isOpen={isOpen}
      onClose={() => {
        debouncer.flush();
        onClose();
      }}
      data={data}
      data-testid='contact-detail-sidebar'
    />
  );
}
