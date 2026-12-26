'use client';

import {
  Button,
  HostDrawnInput,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jovie/ui';
import type { QueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { type DragEvent, useId, useRef, useState } from 'react';
import { useAuthSafe } from '@/hooks/useJovieAuth';
import { AUDIO_FILE_ACCEPT } from '@/lib/audio/constants';
import type {
  WorkRef,
  WorkVersionStackView,
} from '@/lib/library/version-stacks';
import { workVersionsQueryKey } from '@/lib/queries/useWorkVersionsQuery';
import { cn } from '@/lib/utils';
import {
  ADD_VERSION_ROLE_OPTIONS,
  type AddVersionRole,
  addVersionResultMessage,
  defaultStemParentId,
  isAddVersionRole,
  STEM_LABEL_MAX_LENGTH,
  stemParentOptions,
  validateAddVersion,
} from './library-add-version';
import { uploadWorkVersion } from './library-add-version-upload';

export interface LibraryAddVersionProps {
  readonly workRef: WorkRef;
  readonly view: WorkVersionStackView | null | undefined;
  readonly queryClient: QueryClient;
  readonly disabled?: boolean;
  readonly tabIndex?: number;
}

type Notice = { readonly tone: 'quiet' | 'error'; readonly text: string };

const ROW_CLASS =
  'group flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs text-secondary-token transition-colors duration-subtle hover:bg-surface-1 hover:text-primary-token focus-visible:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/55 disabled:opacity-60';

function hasFiles(event: DragEvent<HTMLElement>): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/**
 * The Add Version row at the foot of Versions: pick or drop one audio file,
 * choose its role (a stem also takes a name and a parent), and save it as the
 * next version. Results show inline; nothing here throws.
 */
export function LibraryAddVersion({
  workRef,
  view,
  queryClient,
  disabled = false,
  tabIndex,
}: LibraryAddVersionProps) {
  const { userId } = useAuthSafe();
  const formId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [role, setRole] = useState<AddVersionRole>('mix');
  const [stemLabel, setStemLabel] = useState('');
  const [parentId, setParentId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dragging, setDragging] = useState(false);

  const parents = stemParentOptions(view);
  const parentVersionId = parentId ?? defaultStemParentId(view);
  const roleOptions = ADD_VERSION_ROLE_OPTIONS.map(option => ({
    ...option,
    disabled: option.value === 'stem' && parents.length === 0,
  }));

  const pickFile = (next: File | undefined) => {
    if (!next || disabled) return;
    setFile(next);
    setNotice(null);
  };

  const reset = () => {
    setFile(null);
    setRole('mix');
    setStemLabel('');
    setParentId(null);
  };

  const save = async () => {
    if (!file || saving) return;
    const fields = { role, stemLabel, parentVersionId };
    const check = validateAddVersion(fields);
    if (!check.ok) {
      setNotice({ tone: 'error', text: check.message });
      return;
    }
    setSaving(true);
    setNotice(null);
    const result = await uploadWorkVersion({
      ...fields,
      file,
      workRef,
      userId,
    });
    setSaving(false);
    setNotice({
      tone: result.kind === 'error' ? 'error' : 'quiet',
      text: addVersionResultMessage(result),
    });
    if (result.kind === 'error') return;
    reset();
    void queryClient.invalidateQueries({
      queryKey: workVersionsQueryKey(workRef),
    });
  };

  const noticeLine = notice ? (
    <p
      role='status'
      className={cn(
        'px-2 text-2xs leading-4',
        notice.tone === 'error' ? 'text-secondary-token' : 'text-tertiary-token'
      )}
      data-testid='library-add-version-notice'
      data-tone={notice.tone}
    >
      {notice.text}
    </p>
  ) : null;

  const fileInput = (
    <HostDrawnInput
      ref={inputRef}
      type='file'
      accept={AUDIO_FILE_ACCEPT}
      disabled={disabled}
      visuallyHidden
      tabIndex={-1}
      aria-label='Choose Audio File'
      data-testid='library-add-version-input'
      onChange={event => {
        pickFile(event.target.files?.[0]);
        event.target.value = '';
      }}
    />
  );

  if (!file) {
    return (
      <div className='mt-1 space-y-1' data-testid='library-add-version'>
        {fileInput}
        <button
          type='button'
          disabled={disabled}
          tabIndex={tabIndex}
          onClick={() => inputRef.current?.click()}
          onDragOver={event => {
            if (disabled || !hasFiles(event)) return;
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            if (disabled || !hasFiles(event)) return;
            event.preventDefault();
            setDragging(false);
            pickFile(event.dataTransfer.files?.[0]);
          }}
          className={cn(
            'press',
            ROW_CLASS,
            dragging && 'bg-surface-1 text-primary-token'
          )}
          data-testid='library-add-version-row'
          data-active={dragging ? 'true' : 'false'}
        >
          <Plus
            className='h-3.5 w-3.5 shrink-0 text-tertiary-token'
            aria-hidden='true'
          />
          <span className='min-w-0 flex-1 truncate text-left'>Add Version</span>
          <span className='shrink-0 text-2xs text-tertiary-token'>
            Drop Audio
          </span>
        </button>
        {noticeLine}
      </div>
    );
  }

  return (
    <form
      className='mt-1 space-y-2 rounded-md border border-subtle bg-surface-0 p-2'
      data-testid='library-add-version-form'
      aria-label='Add Version'
      onSubmit={event => {
        event.preventDefault();
        void save();
      }}
    >
      {fileInput}
      <p
        className='truncate px-0.5 text-xs font-medium text-primary-token'
        data-testid='library-add-version-file'
      >
        {file.name}
      </p>
      <div className='space-y-1 text-2xs text-tertiary-token'>
        <label htmlFor={`${formId}-role`}>Role</label>
        <Select
          disabled={saving}
          value={role}
          onValueChange={value => {
            if (isAddVersionRole(value)) {
              setRole(value);
              setNotice(null);
            }
          }}
        >
          <SelectTrigger
            id={`${formId}-role`}
            tabIndex={tabIndex}
            data-testid='library-add-version-role'
          >
            <SelectValue placeholder='Choose a role' />
          </SelectTrigger>
          <SelectContent>
            {roleOptions.map(option => (
              <SelectItem
                key={option.value}
                value={option.value}
                disabled={option.disabled}
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {role === 'stem' ? (
        <div className='grid grid-cols-2 gap-2 text-2xs text-tertiary-token'>
          <div className='space-y-1'>
            <label htmlFor={`${formId}-stem`}>Stem Name</label>
            <Input
              id={`${formId}-stem`}
              value={stemLabel}
              maxLength={STEM_LABEL_MAX_LENGTH}
              placeholder='Drums'
              disabled={saving}
              tabIndex={tabIndex}
              onChange={event => setStemLabel(event.target.value)}
              data-testid='library-add-version-stem-label'
            />
          </div>
          <div className='space-y-1'>
            <label htmlFor={`${formId}-parent`}>Stem Of</label>
            <Select
              disabled={saving}
              value={parentVersionId ?? ''}
              onValueChange={value => setParentId(value || null)}
            >
              <SelectTrigger
                id={`${formId}-parent`}
                tabIndex={tabIndex}
                data-testid='library-add-version-parent'
              >
                <SelectValue placeholder='Choose a version' />
              </SelectTrigger>
              <SelectContent>
                {parents.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      ) : null}
      {noticeLine}
      <div className='flex items-center justify-end gap-1.5'>
        <Button
          type='button'
          size='sm'
          variant='ghost'
          disabled={saving}
          tabIndex={tabIndex}
          onClick={() => {
            reset();
            setNotice(null);
          }}
          data-testid='library-add-version-cancel'
        >
          Cancel
        </Button>
        <Button
          type='submit'
          size='sm'
          disabled={saving || disabled}
          tabIndex={tabIndex}
          data-testid='library-add-version-save'
        >
          {saving ? (
            <Loader2 className='h-3.5 w-3.5 animate-spin' aria-hidden='true' />
          ) : null}
          {saving ? 'Saving' : 'Save Version'}
        </Button>
      </div>
    </form>
  );
}
