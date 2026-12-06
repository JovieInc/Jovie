'use client';

import { Button } from '@jovie/ui';
import { useEffect, useRef, useState } from 'react';
import { RichTextEditor } from '@/components/organisms/RichTextEditor';
import type {
  CreatorDocumentListItem,
  CreatorDocumentPage,
} from '@/lib/creator-documents/types';
import { cn } from '@/lib/utils';
import { CHAT_COMPOSER_THREAD_SCROLL_PADDING_CLASSNAME } from '../chat-layout';
import styles from './ChatDocumentFocus.module.css';

const DOCUMENTS_URL = '/api/library/documents';

export function quoteDocumentSelection(
  title: string,
  text: string,
  draft: string
) {
  const quote = text
    .split(/\r?\n/)
    .map(line => `> ${line}`)
    .join('\n');
  return `From “${title}”:\n${quote}\n\n${draft}`;
}

export function ChatDocumentFocus({
  open,
  onExit,
  onAsk,
}: Readonly<{
  open: boolean;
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
      {open ? <DocumentStage onExit={onExit} onAsk={onAsk} /> : null}
    </section>
  );
}

function DocumentStage({
  onExit,
  onAsk,
}: Readonly<{
  onExit: () => void;
  onAsk: (title: string, selectedText: string) => void;
}>) {
  const [documents, setDocuments] = useState<
    readonly CreatorDocumentListItem[]
  >([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [active, setActive] = useState<CreatorDocumentListItem | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selection, setSelection] = useState('');
  const editorRegion = useRef<HTMLDivElement>(null);
  const exitRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    exitRef.current?.focus();
  }, [active?.id]);

  useEffect(() => {
    if (loadError) return;
    const controller = new AbortController();
    setBusy(true);
    fetch(DOCUMENTS_URL, { signal: controller.signal })
      .then(async response => {
        if (response.status === 401 || response.status === 403) {
          setLoadError('Your session cannot access documents.');
          setBusy(false);
          return;
        }
        if (!response.ok) throw new Error('Load failed');
        const page: CreatorDocumentPage = await response.json();
        if (controller.signal.aborted) return;
        setDocuments(page.documents);
        setNextCursor(page.nextCursor);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadError(
            navigator.onLine
              ? 'Unable to load documents.'
              : 'You are offline. Reconnect to load documents.'
          );
          setBusy(false);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [loadError]);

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

  async function loadMore(cursor: string) {
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch(
        `${DOCUMENTS_URL}?cursor=${encodeURIComponent(cursor)}`
      );
      if (!response.ok) throw new Error('Load failed');
      const page: CreatorDocumentPage = await response.json();
      setDocuments(previous => [...previous, ...page.documents]);
      setNextCursor(page.nextCursor);
    } catch {
      setStatus('Unable to load more documents. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function save(exitAfterSave: boolean) {
    if (!active || busy) return;
    setBusy(true);
    setStatus('Saving…');
    try {
      const response = await fetch(`${DOCUMENTS_URL}/${active.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedRevision: active.currentRevision,
          title: active.title,
          kind: active.kind,
          content: active.content,
        }),
      });
      if (response.status === 409) {
        setStatus(
          'This document changed elsewhere. Copy your edits before reopening it.'
        );
        return;
      }
      if (!response.ok) throw new Error('Save failed');
      const { revision }: { revision: number } = await response.json();
      setActive({ ...active, currentRevision: revision });
      setDirty(false);
      setStatus('Saved');
      if (exitAfterSave) onExit();
    } catch {
      setStatus('Document could not be saved. Try again.');
    } finally {
      setBusy(false);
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
        {status || loadError || (busy && !active ? 'Loading documents…' : '')}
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
      ) : loadError ? (
        <Button
          type='button'
          variant='secondary'
          size='sm'
          onClick={() => setLoadError('')}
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
          {nextCursor ? (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              disabled={busy}
              onClick={() => void loadMore(nextCursor)}
            >
              Load More
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
