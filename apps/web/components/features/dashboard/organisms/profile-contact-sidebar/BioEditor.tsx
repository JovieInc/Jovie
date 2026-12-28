'use client';

import { CompositeField, HostDrawnTextarea } from '@jovie/ui';
import { useEffect, useRef, useState } from 'react';
import './ProfileAboutTab.surface.css';

/** The bio's text field. It opens focused, saves on blur, cancels on Escape. */
export function BioEditor({
  initial,
  onSave,
  onClose,
}: {
  readonly initial: string;
  /** Called with the trimmed text, only when it differs from `initial`. */
  readonly onSave: (bio: string) => void;
  readonly onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const field = textareaRef.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  return (
    <div className='profile-about-bio-field'>
      {/* CompositeField draws the frame and its radius-following focus ring. */}
      <CompositeField shape='md' surface='shell'>
        <HostDrawnTextarea
          ref={textareaRef}
          aria-label='Bio'
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onBlur={() => {
            const trimmed = draft.trim();
            if (trimmed !== initial.trim()) onSave(trimmed);
            onClose();
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') onClose();
          }}
          maxLength={512}
          rows={4}
          className='w-full resize-none'
          placeholder='Write your bio…'
        />
      </CompositeField>
    </div>
  );
}
