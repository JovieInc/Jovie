'use client';

import { CompositeField, HostDrawnTextarea, PlainButton } from '@jovie/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import './ProfileAboutTab.surface.css';

/** Inline-editable textarea for bio (click-to-edit pattern). */
export function EditableBio({
  value,
  suggestion = null,
  onChange,
}: {
  readonly value: string | null;
  /** Shown and used as the starting text while there is no saved bio. */
  readonly suggestion?: string | null;
  readonly onChange: (bio: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const shown = value?.trim() ? value : suggestion;
  const [draft, setDraft] = useState(shown ?? '');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing && textareaRef.current) {
      const len = textareaRef.current.value.length;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [editing]);

  const handleSave = useCallback(() => {
    setEditing(false);
    const trimmed = draft.trim();
    // Leaving our sentence as it is saves nothing, so it keeps up with new songs.
    if (trimmed !== (shown ?? '').trim()) {
      onChange(trimmed);
    }
  }, [draft, shown, onChange]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraft(shown ?? '');
        setEditing(false);
      }
    },
    [shown]
  );

  if (!editing) {
    return (
      <>
        <PlainButton
          type='button'
          aria-label={shown ? `Edit Bio: ${shown}` : 'Click to add a bio…'}
          onClick={() => {
            setDraft(shown ?? '');
            setEditing(true);
          }}
          className='block w-full cursor-text rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-surface-0'
        >
          {shown ? (
            <p className='text-app leading-relaxed text-pretty text-secondary-token whitespace-pre-wrap'>
              {shown}
            </p>
          ) : (
            <p className='text-app text-pretty text-tertiary-token'>
              Click to add a bio…
            </p>
          )}
        </PlainButton>
        {!value?.trim() && suggestion ? (
          <p className='px-1 text-2xs text-pretty text-tertiary-token'>
            Jovie wrote this from your songs. Tap it to edit.
          </p>
        ) : null}
      </>
    );
  }

  return (
    <div className='profile-about-bio-field'>
      {/* CompositeField draws the frame and its radius-following focus ring. */}
      <CompositeField shape='md' surface='shell'>
        <HostDrawnTextarea
          ref={textareaRef}
          aria-label='Bio'
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={handleSave}
          onKeyDown={handleKeyDown}
          maxLength={512}
          rows={4}
          className='w-full resize-none'
          placeholder='Write your bio…'
        />
      </CompositeField>
    </div>
  );
}
