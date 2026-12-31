'use client';

import { Textarea } from '@jovie/ui';
import { useState } from 'react';
import { DrawerButton } from '@/components/molecules/drawer';
import { postCustomerVoiceReplyRevise } from '@/lib/ovie/post-summer-card-revise';

export function OvieCustomerVoiceReplyDraft({
  caseId,
  edit,
  busy,
  onSaved,
}: {
  readonly caseId: string;
  readonly edit: { readonly cardId: string; readonly draftBody: string };
  readonly busy: boolean;
  readonly onSaved: () => void;
}) {
  const { cardId, draftBody } = edit;
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = `ovie-customer-reply-${cardId}`;

  async function save() {
    setSaving(true);
    setError(null);
    const text = (draft ?? draftBody).trim();
    const response = await postCustomerVoiceReplyRevise(cardId, text);
    setSaving(false);
    if (!response.ok) {
      setError(
        'Could not save the draft. Retry after fixing copy or wait a moment.'
      );
      return;
    }
    setDraft(text);
    onSaved();
  }

  return (
    <label
      htmlFor={fieldId}
      className='flex flex-col gap-1 text-xs text-secondary-token'
    >
      Reply draft (edit before you approve)
      <Textarea
        id={fieldId}
        textareaSize='sm'
        rows={6}
        maxLength={4000}
        disabled={busy || saving}
        value={draft ?? draftBody}
        onChange={event => {
          setDraft(event.target.value);
          setError(null);
        }}
        key={`${caseId}:${draftBody}`}
      />
      {error ? (
        <span className='text-pretty text-xs text-error' role='alert'>
          {error}
        </span>
      ) : null}
      <DrawerButton
        type='button'
        tone='secondary'
        disabled={busy || saving}
        onClick={() => void save()}
      >
        {saving ? 'Saving…' : 'Save draft'}
      </DrawerButton>
    </label>
  );
}
