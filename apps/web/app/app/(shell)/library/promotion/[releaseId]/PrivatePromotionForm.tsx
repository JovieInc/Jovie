'use client';

import { Button } from '@jovie/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import {
  composePromotion,
  type PromotionContext,
} from '@/lib/creator-documents/promotion-copy';

type PromotionProps = Readonly<{
  userId: string;
  profileId: string;
  releaseId: string;
  title: string;
  context: PromotionContext;
}>;

const DRAFT_KEY_PREFIX = 'jovie:promotion-draft:v1:';
// Bound recovery data before parsing; this is a browser-cache limit, not authority.
const MAX_DRAFT_LENGTH = 1_250_000;

type PromotionDraft = Readonly<{
  version: 1;
  scope: string;
  angle: string;
  copy: string | null;
  capture: Readonly<{ key: string; title: string }> | null;
}>;

function readDraft(key: string, scope: string): PromotionDraft | null {
  const raw = globalThis.sessionStorage.getItem(key);
  if (!raw || raw.length > MAX_DRAFT_LENGTH) return null;
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const draft = value as Record<string, unknown>;
  if (
    draft.version !== 1 ||
    draft.scope !== scope ||
    typeof draft.angle !== 'string' ||
    (draft.copy !== null && typeof draft.copy !== 'string')
  )
    return null;
  if (draft.capture !== null) {
    if (
      !draft.capture ||
      typeof draft.capture !== 'object' ||
      Array.isArray(draft.capture)
    )
      return null;
    const capture = draft.capture as Record<string, unknown>;
    if (
      typeof capture.key !== 'string' ||
      !/^[a-zA-Z0-9_-]{8,200}$/.test(capture.key) ||
      typeof capture.title !== 'string' ||
      !capture.title.trim() ||
      capture.title.length > 160 ||
      typeof draft.copy !== 'string' ||
      !draft.copy.trim()
    )
      return null;
    return {
      version: 1,
      scope,
      angle: draft.angle,
      copy: draft.copy,
      capture: { key: capture.key, title: capture.title },
    };
  }
  return {
    version: 1,
    scope,
    angle: draft.angle,
    copy: draft.copy,
    capture: null,
  };
}

export function PrivatePromotionForm(props: PromotionProps) {
  const scope = JSON.stringify([
    props.userId,
    props.profileId,
    props.releaseId,
  ]);
  // Remount synchronously on account/source changes; never flash the old draft.
  return <PromotionDraftForm key={scope} {...props} scope={scope} />;
}

function PromotionDraftForm({
  profileId,
  releaseId,
  title,
  context,
  scope,
}: PromotionProps & Readonly<{ scope: string }>) {
  const router = useRouter();
  const draftKey = `${DRAFT_KEY_PREFIX}${scope}`;
  const [draft, setDraft] = useState<PromotionDraft>({
    version: 1,
    scope,
    angle: '',
    copy: null,
    capture: null,
  });
  const [restored, setRestored] = useState(false);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [status, setStatus] = useState<
    'idle' | 'saving' | 'error' | 'invalid' | 'unavailable' | 'saved'
  >('idle');
  const saving = useRef(false);
  const mounted = useRef(false);
  const { angle, copy } = draft;

  useEffect(() => {
    mounted.current = true;
    try {
      const saved = readDraft(draftKey, scope);
      if (saved) {
        setDraft(saved);
        // A request may have committed before the tab navigated away.
        if (saved.capture) setStatus('error');
      }
    } catch {
      setStorageUnavailable(true);
    }
    setRestored(true);
    return () => {
      mounted.current = false;
    };
  }, [draftKey, scope]);

  const hasUnsavedWork = status !== 'saved' && Boolean(angle || copy);
  useEffect(() => {
    if (!hasUnsavedWork) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) =>
      event.preventDefault();
    globalThis.addEventListener('beforeunload', warnBeforeUnload);
    return () =>
      globalThis.removeEventListener('beforeunload', warnBeforeUnload);
  }, [hasUnsavedWork]);

  function persistDraft(next: PromotionDraft) {
    setDraft(next);
    try {
      const raw = JSON.stringify(next);
      if (raw.length > MAX_DRAFT_LENGTH) {
        setStorageUnavailable(true);
        return;
      }
      globalThis.sessionStorage.setItem(draftKey, raw);
      setStorageUnavailable(false);
    } catch {
      // Storage denial must not discard or block the current in-memory draft.
      setStorageUnavailable(true);
    }
  }

  async function save() {
    if (!restored || saving.current || status === 'saved' || !copy?.trim())
      return;
    saving.current = true;
    const capture = draft.capture ?? {
      key: globalThis.crypto.randomUUID(),
      title: `Promotion for ${title}`.slice(0, 160),
    };
    // Persist the request identity synchronously, before any network work.
    persistDraft({ ...draft, capture });
    setStatus('saving');
    try {
      const response = await fetch('/api/library/documents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: capture.title,
          body: copy,
          idempotencyKey: capture.key,
          catalogSelection: { profileId, releaseId },
        }),
      });
      // These route responses reject before capture. Keep the caption usable
      // instead of retrying a request the server has already refused.
      if (response.status === 400) {
        if (mounted.current) {
          persistDraft({ ...draft, capture: null });
          setStatus('invalid');
        }
        return;
      }
      if (response.status === 404) {
        if (mounted.current) setStatus('unavailable');
        return;
      }
      if (!response.ok) throw new Error('Private save failed');
      const saved: unknown = await response.json();
      if (
        !saved ||
        typeof saved !== 'object' ||
        !('documentId' in saved) ||
        typeof saved.documentId !== 'string' ||
        !saved.documentId.trim()
      )
        throw new Error('Private save could not be confirmed');
      try {
        // Do not remove a newer capture written by another mounted instance.
        if (readDraft(draftKey, scope)?.capture?.key === capture.key)
          globalThis.sessionStorage.removeItem(draftKey);
      } catch {
        // Retaining the same key is safe: a later retry reconciles this capture.
      }
      if (mounted.current) {
        setStatus('saved');
        router.push(
          `${APP_ROUTES.LIBRARY}?document=${encodeURIComponent(saved.documentId)}`
        );
      }
    } catch {
      if (mounted.current) setStatus('error');
    } finally {
      saving.current = false;
    }
  }

  return (
    <section
      aria-busy={!restored || status === 'saving'}
      className='mx-auto flex w-full max-w-2xl flex-col gap-4 p-4'
    >
      <h1 className='line-clamp-2 text-xl font-medium'>{title}</h1>
      {copy === null && (
        <>
          <label htmlFor='promotion-angle'>
            What inspired this work, or what detail should someone notice?
          </label>
          <textarea
            id='promotion-angle'
            value={angle}
            disabled={!restored}
            onChange={event =>
              persistDraft({ ...draft, angle: event.target.value })
            }
          />
          <Button
            disabled={!restored || !angle.trim()}
            onClick={() =>
              persistDraft({
                ...draft,
                copy: composePromotion(title, angle, context),
              })
            }
          >
            Preview
          </Button>
        </>
      )}
      {copy !== null && (
        <>
          <label htmlFor='promotion-copy'>Edit your caption</label>
          <textarea
            id='promotion-copy'
            className='min-h-40 rounded-md border border-subtle bg-surface-1 p-3'
            value={copy}
            disabled={
              !restored ||
              status === 'saving' ||
              status === 'error' ||
              status === 'saved'
            }
            readOnly={status === 'unavailable'}
            aria-describedby='promotion-save-status'
            onChange={event => {
              persistDraft({ ...draft, copy: event.target.value });
              if (status === 'invalid') setStatus('idle');
            }}
          />
          {status === 'unavailable' ? (
            <Button
              onClick={() =>
                router.push(`${APP_ROUTES.LIBRARY}?preset=releases`)
              }
            >
              Choose Another Release
            </Button>
          ) : (
            <Button
              onClick={() => void save()}
              disabled={
                !restored ||
                !copy?.trim() ||
                status === 'saving' ||
                status === 'saved'
              }
            >
              {status === 'saving' ? 'Saving…' : 'Save private draft'}
            </Button>
          )}
        </>
      )}
      <div className='min-h-12 text-sm text-secondary-token'>
        <p
          id='promotion-save-status'
          role={
            status === 'error' ||
            status === 'invalid' ||
            status === 'unavailable'
              ? 'alert'
              : 'status'
          }
        >
          {status === 'error'
            ? 'Save could not be confirmed. Retry this same caption to check the saved version.'
            : status === 'invalid'
              ? 'This caption could not be saved. Edit it and try again.'
              : status === 'unavailable'
                ? 'This release is no longer available. You can select and copy your caption, then choose another release.'
                : status === 'saving'
                  ? 'Saving your private draft…'
                  : ''}
        </p>
        {storageUnavailable ? (
          <p role='status'>
            Your browser could not keep a recovery copy. Keep this tab open
            until your draft is saved.
          </p>
        ) : null}
      </div>
    </section>
  );
}
