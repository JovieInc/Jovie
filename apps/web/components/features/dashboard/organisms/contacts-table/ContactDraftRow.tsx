'use client';

import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jovie/ui';
import {
  type KeyboardEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTableEditorBoundary } from '@/components/organisms/table/organisms/useTableEditorBoundary';
import { CONTACT_ROLE_OPTIONS } from '@/lib/contacts/constants';
import type { ContactRole } from '@/types/contacts';
import type { Draft, useContactDraft } from './useContactDraft';

type DraftActions = ReturnType<typeof useContactDraft>;

type DraftTextField = 'personName' | 'companyName' | 'email' | 'phone';

const fields: ReadonlyArray<{
  name: DraftTextField;
  label: string;
  inputMode?: 'email' | 'tel';
}> = [
  { name: 'personName', label: 'Name' },
  { name: 'companyName', label: 'Company' },
  { name: 'email', label: 'Email', inputMode: 'email' },
  { name: 'phone', label: 'Phone', inputMode: 'tel' },
];

export function ContactDraftRow({
  columnCount,
  draft,
  addButton,
  nameInput,
  focusName,
  onUpdate,
  onCancel,
  onCommit,
}: Readonly<{
  columnCount: number;
  draft: Draft;
  addButton: RefObject<HTMLButtonElement | null>;
  nameInput: RefObject<HTMLInputElement | null>;
  focusName: () => void;
  onUpdate: DraftActions['update'];
  onCancel: () => void;
  onCommit: DraftActions['commit'];
}>) {
  const row = useRef<HTMLTableRowElement>(null);
  const [roleOpen, setRoleOpen] = useState(false);
  const owner = draft.key;
  const statusId = `contact-draft-status-${owner}`;
  const handleBlur = useTableEditorBoundary(row, owner, addButton, () => {
    if (!roleOpen) void onCommit('exit');
  });

  useLayoutEffect(focusName, [focusName]);

  function handleKeyDown(event: KeyboardEvent<HTMLTableRowElement>) {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      roleOpen
    )
      return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      event.stopPropagation();
      void onCommit('submit');
    }
  }

  return (
    <tbody>
      <tr
        ref={row}
        data-contact-draft-row
        className='border-b border-subtle bg-surface-1'
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
      >
        <td colSpan={columnCount} className='px-3 py-2'>
          <div className='flex flex-wrap items-center gap-2'>
            {fields.map(({ name, label, inputMode }) => (
              <div key={name} className='min-w-24 flex-1 basis-28'>
                <Input
                  ref={name === 'personName' ? nameInput : undefined}
                  aria-label={label}
                  aria-describedby={statusId}
                  placeholder={label}
                  inputMode={inputMode}
                  inputSize='sm'
                  value={draft.input[name]}
                  onChange={event => onUpdate({ [name]: event.target.value })}
                />
              </div>
            ))}
            <div className='min-w-32 flex-1 basis-40'>
              <Select
                value={draft.input.role}
                open={roleOpen}
                onOpenChange={setRoleOpen}
                onValueChange={role =>
                  onUpdate({ role: role as ContactRole, customLabel: null })
                }
              >
                <SelectTrigger aria-label='Role'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent data-table-editor-owner={owner}>
                  {CONTACT_ROLE_OPTIONS.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {draft.input.role === 'other' && (
              <div className='min-w-24 flex-1 basis-28'>
                <Input
                  aria-label='Role Label'
                  placeholder='Role label'
                  inputSize='sm'
                  value={draft.input.customLabel ?? ''}
                  onChange={event =>
                    onUpdate({ customLabel: event.target.value })
                  }
                />
              </div>
            )}
            <Button
              type='button'
              size='sm'
              aria-disabled={draft.saving}
              onClick={() => void onCommit('submit')}
            >
              {draft.retry ? 'Retry' : 'Save'}
            </Button>
          </div>
          <div
            id={statusId}
            role='status'
            className={
              draft.saving || draft.error
                ? 'mt-1 text-app text-secondary-token'
                : 'sr-only'
            }
          >
            {draft.saving
              ? 'Saving contact…'
              : (draft.error ?? 'Editing a new contact')}
          </div>
        </td>
      </tr>
    </tbody>
  );
}
