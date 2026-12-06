'use client';

import { Button } from '@jovie/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';

type ReleaseDocument = Pick<
  CreatorDocumentListItem,
  'id' | 'title' | 'kind' | 'stage'
>;

export function ReleaseDocumentsPanel({
  releaseId,
}: Readonly<{ releaseId: string }>) {
  const router = useRouter();
  const [documents, setDocuments] = useState<ReleaseDocument[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const retryKey = useRef<string | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const createButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (editing) titleInput.current?.focus();
  }, [editing]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          `/api/library/documents/releases?releaseId=${encodeURIComponent(releaseId)}`,
          { signal: controller.signal }
        );
        if (!response.ok) throw new Error('Release documents failed to load');
        const result: { documents: ReleaseDocument[] } = await response.json();
        if (!Array.isArray(result.documents))
          throw new Error('Invalid document list');
        if (!controller.signal.aborted) setDocuments(result.documents);
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [releaseId]);

  async function createDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    retryKey.current ??= crypto.randomUUID();
    setSaving(true);
    setSaveFailed(false);
    try {
      const response = await fetch('/api/library/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.get('title'),
          body: form.get('body'),
          releaseId,
          idempotencyKey: retryKey.current,
        }),
      });
      if (!response.ok) throw new Error('Document creation failed');
      const result: { documentId: string } = await response.json();
      if (!result.documentId) throw new Error('Missing document ID');
      router.push(
        `${APP_ROUTES.LIBRARY}?document=${encodeURIComponent(result.documentId)}`
      );
    } catch {
      setSaveFailed(true);
      setSaving(false);
    }
  }

  return (
    <div className='flex min-w-0 flex-col items-start gap-2 text-sm'>
      {loadFailed ? (
        <p role='alert'>Could not load documents.</p>
      ) : documents === null ? (
        <p role='status' className='text-secondary-token'>
          Loading documents…
        </p>
      ) : documents.length ? (
        <ul className='w-full space-y-2'>
          {documents.map(document => (
            <li key={document.id} className='min-w-0'>
              <Link
                className='block break-words font-medium hover:underline'
                href={`${APP_ROUTES.LIBRARY}?document=${encodeURIComponent(document.id)}`}
              >
                {document.title}
              </Link>
              <p className='text-xs capitalize text-secondary-token'>
                {document.kind} · {document.stage.replaceAll('_', ' ')}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className='text-secondary-token'>No documents yet.</p>
      )}
      {editing ? (
        <form
          onSubmit={createDocument}
          className='flex w-full min-w-0 flex-col gap-2'
        >
          <label className='flex flex-col gap-1'>
            Title
            <input
              ref={titleInput}
              name='title'
              required
              maxLength={160}
              disabled={saving}
              className='rounded border border-subtle bg-surface-1 px-2 py-1'
            />
          </label>
          <label className='flex flex-col gap-1'>
            Idea
            <textarea
              name='body'
              required
              maxLength={100_000}
              disabled={saving}
              className='rounded border border-subtle bg-surface-1 px-2 py-1'
            />
          </label>
          {saveFailed ? (
            <p role='alert'>Could not create the document. Try again.</p>
          ) : null}
          <div className='flex flex-wrap gap-2'>
            <Button size='sm' type='submit' disabled={saving}>
              {saving ? 'Creating…' : 'Create Document'}
            </Button>
            <Button
              size='sm'
              variant='ghost'
              type='button'
              disabled={saving}
              onClick={() => {
                setEditing(false);
                requestAnimationFrame(() => createButton.current?.focus());
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <Button
          ref={createButton}
          size='sm'
          variant='secondary'
          onClick={() => setEditing(true)}
        >
          New Document
        </Button>
      )}
    </div>
  );
}
