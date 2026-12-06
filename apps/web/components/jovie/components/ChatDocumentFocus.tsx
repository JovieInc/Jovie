'use client';

import { Button } from '@jovie/ui';
import {
  type InfiniteData,
  type QueryKey,
  useInfiniteQuery,
  useMutation,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { RichTextEditor } from '@/components/organisms/RichTextEditor';
import type {
  CreatorDocumentListItem,
  CreatorDocumentPage,
} from '@/lib/creator-documents/types';
import { FetchError, fetchWithTimeout } from '@/lib/queries/fetch';
import { cn } from '@/lib/utils';
import { CHAT_COMPOSER_THREAD_SCROLL_PADDING_CLASSNAME } from '../chat-layout';
import styles from './ChatDocumentFocus.module.css';

const DOCUMENTS_URL = '/api/library/documents';

export function ChatDocumentFocus({
  open,
  profileId,
  onExit,
  onAsk,
}: Readonly<{
  open: boolean;
  profileId?: string;
  onExit: () => void;
  onAsk: (title: string, selectedText: string) => void;
}>) {
  return (
    <section
      aria-label='Document Focus'
      data-chat-document-focus='true'
      data-open={open}
      inert={!open}
      className={cn(
        styles.focus,
        'absolute inset-0 z-6 overflow-y-auto px-4 pt-5 sm:px-5',
        CHAT_COMPOSER_THREAD_SCROLL_PADDING_CLASSNAME
      )}
    >
      {open ? (
        <DocumentStage profileId={profileId} onExit={onExit} onAsk={onAsk} />
      ) : null}
    </section>
  );
}

function DocumentStage({
  profileId,
  onExit,
  onAsk,
}: Readonly<{
  profileId?: string;
  onExit: () => void;
  onAsk: (title: string, selectedText: string) => void;
}>) {
  const [active, setActive] = useState<CreatorDocumentListItem | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');
  const [selection, setSelection] = useState('');
  const editorRegion = useRef<HTMLDivElement>(null);
  const exitRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    exitRef.current?.focus();
  }, [active?.id]);

  const list = useInfiniteQuery<
    CreatorDocumentPage,
    Error,
    InfiniteData<CreatorDocumentPage>,
    QueryKey,
    string | null
  >({
    queryKey: ['chat', 'document-focus', profileId],
    initialPageParam: null,
    getNextPageParam: page => page.nextCursor ?? undefined,
    queryFn: async ({ pageParam, signal }): Promise<CreatorDocumentPage> => {
      const url = pageParam
        ? `${DOCUMENTS_URL}?cursor=${encodeURIComponent(pageParam)}`
        : DOCUMENTS_URL;
      return fetchWithTimeout<CreatorDocumentPage>(url, { signal });
    },
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const documents = list.data?.pages.flatMap(page => page.documents) ?? [];
  const loadError = !list.isError
    ? ''
    : list.isFetchNextPageError
      ? 'Unable to load more documents. Try again.'
      : list.error instanceof FetchError &&
          (list.error.status === 401 || list.error.status === 403)
        ? 'Your session cannot access documents.'
        : navigator.onLine
          ? 'Unable to load documents.'
          : 'You are offline. Reconnect to load documents.';

  const revision = useMutation({
    mutationFn: async (
      document: CreatorDocumentListItem
    ): Promise<{ revision: number }> => {
      return fetchWithTimeout<{ revision: number }>(
        `${DOCUMENTS_URL}/${document.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expectedRevision: document.currentRevision,
            title: document.title,
            kind: document.kind,
            content: document.content,
          }),
        }
      );
    },
    networkMode: 'always',
  });
  const busy = revision.isPending || list.isFetching;

  useEffect(() => {
    if (!active?.id) return;
    function readSelection() {
      const current = document.getSelection();
      const editor = editorRegion.current;
      setSelection(
        current &&
          editor?.contains(current.anchorNode) &&
          editor.contains(current.focusNode)
          ? current.toString().trim()
          : ''
      );
    }
    document.addEventListener('selectionchange', readSelection);
    return () => document.removeEventListener('selectionchange', readSelection);
  }, [active?.id]);

  async function save(exitAfterSave: boolean) {
    if (!active || busy) return;
    setStatus('Saving…');
    try {
      const saved = await revision.mutateAsync(active);
      setActive({ ...active, currentRevision: saved.revision });
      setDirty(false);
      setStatus('Saved');
      if (exitAfterSave) onExit();
    } catch (error) {
      setStatus(
        error instanceof FetchError && error.status === 409
          ? 'This document changed elsewhere. Copy your edits before reopening it.'
          : 'Document could not be saved. Try again.'
      );
    }
  }

  function exit() {
    if (dirty) void save(true);
    else if (!active || !busy) onExit();
  }

  useEffect(() => {
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      exit();
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  });

  return (
    <div className={cn(styles.readingColumn, 'mx-auto w-full')}>
      <header className='mb-4 flex flex-wrap items-center gap-2'>
        <h2 className='min-w-0 flex-1 break-words text-balance text-lg font-semibold'>
          {active?.title ?? 'documents'}
        </h2>
        {dirty ? (
          <Button
            type='button'
            variant='secondary'
            size='sm'
            disabled={busy}
            onClick={() => void save(false)}
          >
            Save
          </Button>
        ) : null}
        <Button
          ref={exitRef}
          type='button'
          variant='ghost'
          size='sm'
          disabled={dirty && busy}
          onClick={exit}
        >
          Exit
        </Button>
      </header>
      <p role='status' className='min-h-5 text-sm text-secondary-token'>
        {status ||
          loadError ||
          (list.isFetching && !active ? 'Loading documents…' : '')}
      </p>
      {active ? (
        <>
          <div ref={editorRegion}>
            <RichTextEditor
              ariaLabel={`Edit ${active.title}`}
              content={active.content}
              readOnly={busy}
              onChange={({ content }) => {
                setActive({ ...active, content });
                setDirty(true);
                setStatus('');
              }}
            />
          </div>
          {selection ? (
            <Button
              type='button'
              size='sm'
              variant='ghost'
              onMouseDown={event => event.preventDefault()}
              onClick={() => onAsk(active.title, selection)}
            >
              Ask Jovie
            </Button>
          ) : null}
          {dirty && status && !busy ? (
            <Button type='button' size='sm' variant='ghost' onClick={onExit}>
              Discard Changes And Exit
            </Button>
          ) : null}
        </>
      ) : list.isLoadingError ? (
        <Button
          type='button'
          variant='secondary'
          size='sm'
          onClick={() => void list.refetch()}
        >
          Retry Loading Documents
        </Button>
      ) : (
        <>
          {documents.length === 0 && !busy ? <p>No documents yet.</p> : null}
          <ul className='space-y-2'>
            {documents.map(document => (
              <li key={document.id}>
                <Button
                  type='button'
                  variant='secondary'
                  className='w-full justify-start'
                  onClick={() => {
                    setStatus('');
                    setActive(document);
                  }}
                >
                  <span className='truncate'>{document.title}</span>
                </Button>
              </li>
            ))}
          </ul>
          {list.hasNextPage ? (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              disabled={busy}
              onClick={() => void list.fetchNextPage()}
            >
              Load More
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
