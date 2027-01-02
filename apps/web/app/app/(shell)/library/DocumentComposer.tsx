'use client';
import { Button } from '@jovie/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CreatorDocumentsWorkspaceProps } from './creator-documents-workspace-props';

const IDEA_DRAFT_KEY_PREFIX = 'jovie:creator-idea-draft:v1:';

export function DocumentTitle({
  label,
  value,
  onChange,
  onMount,
  onEnter,
}: Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  onMount: (node: HTMLTextAreaElement | null) => void;
  onEnter: () => void;
}>) {
  return (
    <textarea
      ref={onMount}
      aria-label={label}
      placeholder='Add a title'
      rows={1}
      maxLength={160}
      value={value}
      onChange={event => onChange(event.target.value.replace(/[\r\n]+/g, ' '))}
      onKeyDown={event => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        onEnter();
      }}
      className='w-full min-w-0 field-sizing-content resize-none rounded-md bg-transparent text-2xl leading-tight font-semibold tracking-tight wrap-anywhere text-primary-token @2xl:text-3xl'
    />
  );
}

export function useIdeaCapture(
  creatorProfileId: string,
  onCreated: CreatorDocumentsWorkspaceProps['onCreated'],
  setSelectedId: (id: string | null) => void
) {
  const [showCapture, setShowCapture] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [ideaStatus, setIdeaStatus] = useState<'idle' | 'saving' | 'error'>(
    'idle'
  );
  const ideaIdempotencyKey = useRef<string | null>(null);
  const ideaDraftKey = `${IDEA_DRAFT_KEY_PREFIX}${creatorProfileId}`;
  const ideaDraftRestoredRef = useRef(false);
  const hasIdeaDraft =
    ideaStatus === 'saving' ||
    title.trim().length > 0 ||
    body.trim().length > 0;
  const focusCapture = useRef(false);
  const ideaTitle = useRef<HTMLTextAreaElement>(null);
  const ideaBody = useRef<HTMLTextAreaElement>(null);
  const focusCaptureTitle = useCallback((node: HTMLTextAreaElement | null) => {
    ideaTitle.current = node;
    if (node && focusCapture.current) {
      focusCapture.current = false;
      node.focus();
    }
  }, []);

  useEffect(() => {
    try {
      const raw = globalThis.sessionStorage.getItem(ideaDraftKey);
      if (raw) {
        const draft = JSON.parse(raw) as Record<string, unknown>;
        if (typeof draft.title === 'string' && typeof draft.body === 'string') {
          setTitle(draft.title);
          setBody(draft.body);
          setShowCapture(true);
          setSelectedId(null);
          if (typeof draft.idempotencyKey === 'string') {
            ideaIdempotencyKey.current = draft.idempotencyKey;
          }
        }
      }
    } catch {
      // Ignore malformed or unavailable browser storage.
    } finally {
      ideaDraftRestoredRef.current = true;
    }
  }, [ideaDraftKey, setSelectedId]);

  useEffect(() => {
    if (!ideaDraftRestoredRef.current) return;
    try {
      if (!title.trim() && !body.trim()) {
        globalThis.sessionStorage.removeItem(ideaDraftKey);
      } else {
        globalThis.sessionStorage.setItem(
          ideaDraftKey,
          JSON.stringify({
            title,
            body,
            idempotencyKey: ideaIdempotencyKey.current,
          })
        );
      }
    } catch {
      // Keep the in-memory draft even when browser storage is unavailable.
    }
  }, [body, ideaDraftKey, title]);

  const discardIdea = useCallback(() => {
    try {
      globalThis.sessionStorage.removeItem(ideaDraftKey);
    } catch {
      // The durable server write succeeded even if browser cleanup is blocked.
    }

    setTitle('');
    setBody('');
    setShowCapture(false);
    setIdeaStatus('idle');
    ideaIdempotencyKey.current = null;
  }, [ideaDraftKey]);
  function startCapture() {
    focusCapture.current = true;
    setSelectedId(null);
    setShowCapture(true);
  }
  const saveIdea = useCallback(async () => {
    if (ideaStatus === 'saving') return;
    ideaIdempotencyKey.current ??= globalThis.crypto.randomUUID();
    try {
      globalThis.sessionStorage.setItem(
        ideaDraftKey,
        JSON.stringify({
          title,
          body,
          idempotencyKey: ideaIdempotencyKey.current,
        })
      );
    } catch {
      // The request remains idempotent for this mounted session.
    }
    setIdeaStatus('saving');
    try {
      const response = await fetch('/api/library/documents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title,
          body,
          idempotencyKey: ideaIdempotencyKey.current,
        }),
      });
      if (!response.ok) throw new Error('Capture failed');
      const { documentId } = await response.json();
      if (typeof documentId !== 'string' || !documentId) {
        throw new Error('Missing document ID');
      }
      discardIdea();
      if (onCreated) onCreated(documentId);
      else globalThis.location.reload();
    } catch {
      setIdeaStatus('error');
    }
  }, [discardIdea, body, ideaDraftKey, ideaStatus, onCreated, title]);

  const composer = showCapture ? (
    <form
      aria-label='New Idea'
      className='mx-auto flex w-full max-w-prose-canonical flex-col gap-4 px-5 py-8'
      onSubmit={event => {
        event.preventDefault();
        if (!title.trim()) ideaTitle.current?.focus();
        else if (!body.trim()) ideaBody.current?.focus();
        else void saveIdea();
      }}
    >
      <fieldset
        disabled={ideaStatus === 'saving'}
        className='flex min-w-0 flex-col gap-4'
      >
        <DocumentTitle
          onMount={focusCaptureTitle}
          label='Idea Title'
          value={title}
          onEnter={() => ideaBody.current?.focus()}
          onChange={nextTitle => {
            if (ideaStatus === 'error') {
              ideaIdempotencyKey.current = null;
              setIdeaStatus('idle');
            }
            setTitle(nextTitle);
          }}
        />
        <textarea
          ref={ideaBody}
          aria-label='Idea Details'
          maxLength={100000}
          value={body}
          onChange={event => {
            if (ideaStatus === 'error') {
              ideaIdempotencyKey.current = null;
              setIdeaStatus('idle');
            }
            setBody(event.target.value);
          }}
          placeholder='Write down the idea…'
          className='min-h-40 resize-y rounded-md bg-transparent text-base leading-relaxed text-primary-token'
        />
      </fieldset>
      <div className='flex items-center justify-between gap-3'>
        <span
          id='idea-save-status'
          aria-live='polite'
          className='text-app text-pretty text-secondary-token'
        >
          {ideaStatus === 'saving'
            ? 'Saving…'
            : ideaStatus === 'error'
              ? 'Couldn’t confirm the save. Your draft is still here.'
              : title.trim() && body.trim()
                ? 'Private draft'
                : 'Add a title and details to save.'}
        </span>
        <Button
          type='submit'
          size='sm'
          className='shrink-0'
          aria-describedby='idea-save-status'
          loading={ideaStatus === 'saving'}
        >
          {ideaStatus === 'error' ? 'Retry Private Save' : 'Save Privately'}
        </Button>
      </div>
    </form>
  ) : null;
  return {
    composer,
    showCapture,
    hasIdeaDraft,
    ideaStatus,
    discardIdea,
    startCapture,
  };
}
