'use client';

import { Button, ConfirmDialog } from '@jovie/ui';
import { ChevronLeft, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FixedChoiceField } from '@/app/app/(shell)/FixedChoiceField';
import {
  RichTextEditor,
  type RichTextEditorChange,
  type RichTextEditorHandle,
} from '@/components/organisms/RichTextEditor';
import {
  type ClaimKind,
  type CreatorDocumentListItem,
  DOCUMENT_DRAFT_KEY_PREFIX,
  type EditorStatus,
  type EvidenceState,
  editorStatusLabel,
  readDocumentDraft,
} from '@/lib/creator-documents/types';
import { CreatorDocumentList } from './CreatorDocumentList';
import styles from './CreatorDocumentsWorkspace.module.css';
import type { CreatorDocumentsWorkspaceProps } from './creator-documents-workspace-props';
import { DocumentHeaderMetadata } from './DocumentHeaderMetadata';
import { DocumentListLoading } from './DocumentsLoading';
import { applyDocumentChange, useDocumentActions } from './document-actions';
import { defaultCopyText } from './library-browser-actions';

const IDEA_DRAFT_KEY_PREFIX = 'jovie:creator-idea-draft:v1:';

function DocumentTitle({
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
      className='w-full min-w-0 field-sizing-content resize-none bg-transparent text-2xl leading-tight font-semibold tracking-tight wrap-anywhere text-primary-token @2xl:text-3xl'
    />
  );
}

function DocumentEditor({
  document,
  onClose,
  onTitleMount,
  onSaved,
  onStageChanged,
  onReleaseChanged,
  onDraftStateChange,
}: Readonly<{
  document: CreatorDocumentListItem;
  onClose: () => void;
  onTitleMount: (node: HTMLTextAreaElement | null) => void;
  onSaved: (
    revision: number,
    title: string,
    kind: CreatorDocumentListItem['kind'],
    content: CreatorDocumentListItem['content'],
    plainText: string
  ) => void;
  onReleaseChanged: (releaseId: string | null) => void;
  onStageChanged: (stage: CreatorDocumentListItem['stage']) => void;
  onDraftStateChange: (hasDraft: boolean) => void;
}>) {
  const editorRef = useRef<RichTextEditorHandle>(null);
  const writingArea = useRef<HTMLElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const restoreSaveFocus = useRef(false);
  const [title, setTitle] = useState(document.title);
  const [editedKind, setKind] = useState<
    CreatorDocumentListItem['kind'] | null
  >(null);
  const kind = editedKind ?? document.kind;
  const [status, setStatus] = useState<EditorStatus>('idle');
  const [draftRevision, setDraftRevision] = useState<number | null>(null);
  const isDirty = draftRevision !== null;
  const baseRevision = draftRevision ?? document.currentRevision;
  const [editorContent, setEditorContent] = useState(document.content);
  const [editorPlainText, setEditorPlainText] = useState(document.plainText);
  const [claimText, setClaimText] = useState('');
  const [claimKind, setClaimKind] = useState<ClaimKind>('fact');
  const [evidenceState, setEvidenceState] =
    useState<EvidenceState>('supported');
  const [sourceRecordId, setSourceRecordId] = useState('');
  const editVersionRef = useRef(0);
  const claimVersionRef = useRef(0);
  const claimIdempotencyKeyRef = useRef<string | null>(null);
  const draftRestoredRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    const { edit, claim } = readDocumentDraft(document.id);
    if (edit) {
      setDraftRevision(edit.baseRevision);
      setTitle(edit.title);
      setKind(edit.kind);
      setEditorContent(edit.content);
      setEditorPlainText(edit.plainText);
      editVersionRef.current += 1;
    }
    if (claim.claimText !== undefined) setClaimText(claim.claimText);
    if (claim.claimKind) setClaimKind(claim.claimKind);
    if (claim.evidenceState) setEvidenceState(claim.evidenceState);
    if (claim.sourceRecordId !== undefined) {
      setSourceRecordId(claim.sourceRecordId);
    }
    if (claim.claimIdempotencyKey !== undefined) {
      claimIdempotencyKeyRef.current = claim.claimIdempotencyKey;
    }
    draftRestoredRef.current = true;
  }, [document.id]);
  const markEdited = () => {
    editVersionRef.current += 1;
    setDraftRevision(baseRevision);
    setStatus(current =>
      current === 'saving' || current === 'conflict' ? current : 'idle'
    );
  };
  const handleEditorChange = (change: RichTextEditorChange) => {
    markEdited();
    setEditorContent(change.content);
    setEditorPlainText(change.plainText);
  };

  const post = async (
    url: string,
    body: unknown,
    conflictStatus: Extract<
      EditorStatus,
      'conflict' | 'evidence-incomplete' | 'claim-ineligible'
    > = 'conflict'
  ) => {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.status === 409) {
        const payload = (await response.json().catch(() => null)) as {
          code?: unknown;
        } | null;
        setStatus(
          payload?.code === 'evidence_incomplete'
            ? 'evidence-incomplete'
            : conflictStatus
        );
        return null;
      }
      if (!response.ok) throw new Error('Request failed');
      return response;
    } catch {
      setStatus('error');
      return null;
    }
  };

  const canSave =
    isDirty &&
    title.trim().length > 0 &&
    status !== 'saving' &&
    status !== 'conflict';
  const save = async () => {
    if (!canSave) return;
    restoreSaveFocus.current = saveButton.current?.matches(':focus') ?? false;
    const editVersionAtSave = editVersionRef.current;
    const savedTitle = title;
    const savedKind = kind;
    const savedContent = editorContent;
    const savedPlainText = editorPlainText;
    setStatus('saving');
    try {
      const response = await fetch(`/api/library/documents/${document.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          expectedRevision: baseRevision,
          title: savedTitle,
          kind: savedKind,
          content: savedContent,
          plainText: savedPlainText,
        }),
      });
      if (response.status === 409) {
        setStatus('conflict');
        return;
      }
      if (!response.ok) throw new Error('Save failed');
      const payload = (await response.json()) as { revision: number };
      if (
        !Number.isSafeInteger(payload.revision) ||
        payload.revision !== baseRevision + 1
      ) {
        throw new Error('Missing saved revision');
      }
      onSaved(
        payload.revision,
        savedTitle,
        savedKind,
        savedContent,
        savedPlainText
      );
      if (editVersionRef.current === editVersionAtSave) {
        setDraftRevision(null);
        setKind(null);
        setStatus('saved');
      } else {
        setDraftRevision(payload.revision);
        setStatus('idle');
      }
    } catch {
      setStatus('save-error');
    }
  };

  useEffect(() => {
    if (status === 'saving' || !restoreSaveFocus.current) return;
    restoreSaveFocus.current = false;
    const button = saveButton.current;
    if (
      button &&
      button.ownerDocument.activeElement === button.ownerDocument.body
    ) {
      if (status === 'save-error') button.focus();
    }
  }, [status]);

  const addClaim = async () => {
    if (status === 'saving') return;
    const claimVersionAtSave = claimVersionRef.current;
    claimIdempotencyKeyRef.current ??= globalThis.crypto.randomUUID();
    setStatus('saving');
    const draftKey = `${DOCUMENT_DRAFT_KEY_PREFIX}${document.id}`;
    try {
      globalThis.sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          title,
          kind,
          baseRevision,
          content: editorContent,
          plainText: editorPlainText,
          claimText,
          claimKind,
          evidenceState,
          sourceRecordId,
          claimIdempotencyKey: claimIdempotencyKeyRef.current,
        })
      );
    } catch {
      // The request remains idempotent for this mounted session.
    }
    const response = await post(
      `/api/library/documents/${document.id}/claims`,
      {
        revision: document.currentRevision,
        idempotencyKey: claimIdempotencyKeyRef.current,
        claimText,
        kind: claimKind,
        evidenceState,
        sourceRecordId: sourceRecordId.trim() || null,
      },
      'claim-ineligible'
    );
    if (!response) return;
    if (claimVersionRef.current === claimVersionAtSave) {
      setClaimText('');
      setClaimKind('fact');
      setEvidenceState('supported');
      setSourceRecordId('');
      claimIdempotencyKeyRef.current = null;
      setStatus('claim-saved');
    } else {
      setStatus('idle');
    }
  };

  const completeEvidenceReview = async () => {
    if (status === 'saving') return;
    setStatus('saving');
    const response = await post(
      `/api/library/documents/${document.id}/review`,
      { revision: document.currentRevision }
    );
    if (!response) return;
    onStageChanged('evidence_review');
    setStatus('reviewed');
  };

  const approveForCapture = async () => {
    if (status === 'saving' || isDirty || document.stage !== 'evidence_review')
      return;
    setStatus('saving');
    const response = await post(
      `/api/library/documents/${document.id}/approve`,
      { revision: document.currentRevision }
    );
    if (response) {
      onStageChanged('capture_ready');
      setStatus('approved');
      router.refresh();
    }
  };

  const claimNeedsSource = evidenceState === 'supported';
  const hasClaimDraft =
    claimText.trim().length > 0 ||
    sourceRecordId.trim().length > 0 ||
    claimKind !== 'fact' ||
    evidenceState !== 'supported';
  const canAddClaim =
    document.stage === 'private_draft' &&
    !isDirty &&
    claimText.trim().length > 0 &&
    (!claimNeedsSource || sourceRecordId.trim().length > 0) &&
    status !== 'saving';

  useEffect(() => {
    if (!draftRestoredRef.current) return;
    const key = `${DOCUMENT_DRAFT_KEY_PREFIX}${document.id}`;
    try {
      if (!isDirty && !hasClaimDraft) {
        globalThis.sessionStorage.removeItem(key);
        return;
      }
      globalThis.sessionStorage.setItem(
        key,
        JSON.stringify({
          title,
          kind,
          baseRevision,
          content: editorContent,
          plainText: editorPlainText,
          claimText,
          claimKind,
          evidenceState,
          sourceRecordId,
          claimIdempotencyKey: claimIdempotencyKeyRef.current,
        })
      );
    } catch {
      // Keep the in-memory draft even when browser storage is unavailable.
    }
  }, [
    claimKind,
    claimText,
    document.id,
    baseRevision,
    editorContent,
    editorPlainText,
    evidenceState,
    hasClaimDraft,
    isDirty,
    kind,
    sourceRecordId,
    title,
  ]);

  useEffect(() => {
    onDraftStateChange(isDirty || hasClaimDraft || status === 'saving');
    return () => onDraftStateChange(false);
  }, [hasClaimDraft, isDirty, onDraftStateChange, status]);

  useEffect(() => {
    const area = writingArea.current;
    if (!area) return;
    const saveWithKeyboard = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !(event.metaKey || event.ctrlKey) ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== 's'
      )
        return;
      event.preventDefault();
      saveButton.current?.click();
    };
    area.addEventListener('keydown', saveWithKeyboard);
    return () => area.removeEventListener('keydown', saveWithKeyboard);
  }, []);

  return (
    <section
      aria-label='Private Creator Document'
      className='@container flex min-h-0 min-w-0 flex-1 flex-col'
    >
      <header className='flex min-h-12 shrink-0 items-center gap-2 px-3 py-1.5'>
        <Button
          type='button'
          variant='ghost'
          size='icon-xl'
          aria-label='Back To Documents'
          className='shrink-0 @3xl/documents:hidden'
          onClick={onClose}
        >
          <ChevronLeft aria-hidden='true' className='size-4' />
        </Button>
        <div className='flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1'>
          <span
            id={`document-status-${document.id}`}
            aria-live='polite'
            className='min-w-0 flex-1 text-right text-app text-pretty text-secondary-token'
          >
            {isDirty && !title.trim() && status === 'idle'
              ? 'Add a title to save.'
              : status === 'idle' && !isDirty
                ? null
                : editorStatusLabel(status, isDirty)}
          </span>
          {status === 'conflict' ? (
            <Button
              size='sm'
              variant='secondary'
              onClick={() =>
                defaultCopyText(`${title}\n\n${editorPlainText}`, 'draft text')
              }
            >
              Copy Draft
            </Button>
          ) : null}
          <Button
            ref={saveButton}
            size='sm'
            className='shrink-0'
            aria-label={
              status === 'save-error' ? 'Retry Save' : 'Save Revision'
            }
            aria-describedby={`document-status-${document.id}`}
            aria-keyshortcuts='Meta+S Control+S'
            onClick={save}
            disabled={!canSave}
          >
            {status === 'save-error' ? 'Retry Save' : 'Save'}
          </Button>
          {document.stage === 'evidence_review' ? (
            <Button
              size='sm'
              variant='secondary'
              aria-label='Approve For Capture'
              aria-describedby={`document-status-${document.id}`}
              onClick={approveForCapture}
              disabled={status === 'saving' || isDirty}
            >
              Approve
            </Button>
          ) : null}
        </div>
      </header>
      <div className='min-h-0 min-w-0 flex-1 overflow-y-auto @4xl:flex @4xl:overflow-hidden'>
        <section
          ref={writingArea}
          aria-label='Document Editor'
          className='min-w-0 px-3 pt-6 pb-12 @xl:px-8 @xl:pt-10 @4xl:flex-1 @4xl:overflow-y-auto'
        >
          <div className='mx-auto flex w-full max-w-prose-canonical flex-col gap-3'>
            <DocumentTitle
              onMount={onTitleMount}
              label='Document Title'
              value={title}
              onEnter={() => editorRef.current?.focus()}
              onChange={nextTitle => {
                markEdited();
                setTitle(nextTitle);
              }}
            />
            <DocumentHeaderMetadata
              document={document}
              kind={kind}
              onKindChange={value => {
                markEdited();
                setKind(value);
              }}
              onReleaseChanged={onReleaseChanged}
            />
            <RichTextEditor
              ref={editorRef}
              className={`${styles.body} mt-4`}
              content={editorContent}
              onChange={handleEditorChange}
              ariaLabel='Document Content'
              placeholder={
                kind === 'script'
                  ? 'Write the scene, beat, or line…'
                  : 'Start writing…'
              }
              surface='page'
              minHeight={kind === 'script' ? '12rem' : '22rem'}
            />
          </div>
        </section>
        {kind === 'script' || document.stage !== 'private_draft' ? (
          <section
            aria-label='Evidence And Capture'
            className='mx-auto w-full min-w-0 max-w-prose-canonical space-y-4 px-3 py-6 @4xl:w-64 @4xl:shrink-0 @4xl:overflow-y-auto @4xl:pt-10'
          >
            <dl className='grid grid-cols-2 gap-x-3 gap-y-2 text-app text-secondary-token'>
              <dt>Evidence</dt>
              <dd className='text-right'>
                {document.stage === 'private_draft'
                  ? 'Open for review'
                  : 'Ledger frozen'}
              </dd>
              <dt>Capture</dt>
              <dd className='text-right'>
                {document.stage === 'capture_ready'
                  ? `R${document.currentRevision} handed to capture`
                  : 'Not handed off'}
              </dd>
            </dl>
            {kind === 'script' && document.stage === 'private_draft' ? (
              <fieldset
                className='flex min-w-0 flex-col gap-3 pt-3'
                disabled={isDirty}
              >
                <legend className='text-sm font-medium text-primary-token'>
                  Evidence claim
                </legend>
                <textarea
                  aria-label='Claim Text'
                  value={claimText}
                  onChange={event => {
                    claimVersionRef.current += 1;
                    claimIdempotencyKeyRef.current = null;
                    setClaimText(event.target.value);
                  }}
                  placeholder='One factual statement from this exact script revision'
                  className='min-h-20 resize-y bg-transparent text-base sm:text-sm'
                />
                <div className='grid grid-cols-2 gap-2'>
                  <FixedChoiceField
                    label='Claim Type'
                    value={claimKind}
                    options={['fact', 'inference', 'opinion', 'anecdote']}
                    labels={{
                      fact: 'Fact',
                      inference: 'Inference',
                      opinion: 'Opinion',
                      anecdote: 'Anecdote',
                    }}
                    onValueChange={value => {
                      claimVersionRef.current += 1;
                      claimIdempotencyKeyRef.current = null;

                      setClaimKind(value);
                      if (value === 'fact') setEvidenceState('supported');
                    }}
                  />
                  <FixedChoiceField
                    label='Evidence State'
                    value={evidenceState}
                    options={
                      claimKind === 'fact'
                        ? ['supported']
                        : ['supported', 'contested', 'unresolved']
                    }
                    labels={{
                      supported: 'Supported',
                      contested: 'Contested',
                      unresolved: 'Unresolved',
                    }}
                    onValueChange={value => {
                      claimVersionRef.current += 1;
                      claimIdempotencyKeyRef.current = null;
                      setEvidenceState(value);
                    }}
                  />
                </div>
                <input
                  aria-label='Memory Source Record ID'
                  value={sourceRecordId}
                  onChange={event => {
                    claimVersionRef.current += 1;
                    claimIdempotencyKeyRef.current = null;
                    setSourceRecordId(event.target.value);
                  }}
                  placeholder='Private memory source record ID'
                  className='min-w-0 bg-transparent py-1 text-base sm:text-sm'
                />
                <div className='flex flex-wrap gap-2'>
                  <Button
                    size='sm'
                    variant='secondary'
                    onClick={addClaim}
                    disabled={!canAddClaim}
                  >
                    Add Claim
                  </Button>
                  <Button
                    size='sm'
                    variant='secondary'
                    onClick={completeEvidenceReview}
                    disabled={status === 'saving' || isDirty || hasClaimDraft}
                  >
                    Complete Evidence Review
                  </Button>
                </div>
                <p
                  aria-hidden={!isDirty}
                  className={`min-h-4 text-xs text-secondary-token ${isDirty ? '' : 'invisible'}`}
                >
                  Save this revision before reviewing its claims.
                </p>
              </fieldset>
            ) : null}
          </section>
        ) : null}
      </div>
    </section>
  );
}

export function CreatorDocumentsWorkspace({
  creatorProfileId,
  initialDocuments,
  initialDocumentId = null,
  initialNextCursor = null,
  initialLoadFailed = false,
  onCreated,
  onUnsavedDraftChange,
  onDiscardDraftsReady,
}: CreatorDocumentsWorkspaceProps) {
  const [documents, setDocuments] = useState([...initialDocuments]);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [listStatus, setListStatus] = useState<'idle' | 'loading' | 'error'>(
    initialLoadFailed ? 'error' : 'idle'
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    initialDocumentId
  );
  const [showCapture, setShowCapture] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [ideaStatus, setIdeaStatus] = useState<'idle' | 'saving' | 'error'>(
    'idle'
  );
  const ideaIdempotencyKey = useRef<string | null>(null);
  const ideaDraftKey = `${IDEA_DRAFT_KEY_PREFIX}${creatorProfileId}`;
  const ideaDraftRestoredRef = useRef(false);
  const [hasDocumentDraft, setHasDocumentDraft] = useState(false);
  const [pendingSelectId, setPendingSelectId] = useState<
    string | null | undefined
  >(undefined);
  const [pendingCapture, setPendingCapture] = useState<'open' | 'close' | null>(
    null
  );
  const hasIdeaDraft =
    ideaStatus === 'saving' ||
    title.trim().length > 0 ||
    body.trim().length > 0;
  const hasUnsavedDraft = hasDocumentDraft || hasIdeaDraft;
  const selected =
    documents.find(document => document.id === selectedId) ?? null;
  const empty = documents.length === 0;
  const focusCapture = useRef(false);
  const ideaBody = useRef<HTMLTextAreaElement>(null);
  const focusCaptureTitle = useCallback((node: HTMLTextAreaElement | null) => {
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
  }, [ideaDraftKey]);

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

  useEffect(() => {
    onUnsavedDraftChange?.(hasUnsavedDraft);
    return () => onUnsavedDraftChange?.(false);
  }, [hasUnsavedDraft, onUnsavedDraftChange]);

  useEffect(() => {
    if (!hasUnsavedDraft) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    globalThis.addEventListener('beforeunload', warnBeforeUnload);
    return () =>
      globalThis.removeEventListener('beforeunload', warnBeforeUnload);
  }, [hasUnsavedDraft]);

  const discardPersistedDrafts = useCallback(() => {
    try {
      globalThis.sessionStorage.removeItem(ideaDraftKey);
      if (selectedId) {
        globalThis.sessionStorage.removeItem(
          `${DOCUMENT_DRAFT_KEY_PREFIX}${selectedId}`
        );
      }
    } catch {
      // The in-memory draft is still discarded if storage is unavailable.
    }
    setTitle('');
    setBody('');
    setShowCapture(false);
    setIdeaStatus('idle');
    ideaIdempotencyKey.current = null;
    setHasDocumentDraft(false);
  }, [ideaDraftKey, selectedId]);

  useEffect(() => {
    onDiscardDraftsReady?.(discardPersistedDrafts);
    return () => onDiscardDraftsReady?.(null);
  }, [discardPersistedDrafts, onDiscardDraftsReady]);

  const workspaceRef = useRef<HTMLElement>(null);
  const focusSelectionRef = useRef<{
    targetId: string | null;
    returnId: string | null;
    origin: Element | null;
  } | null>(null);
  const focusTarget = useCallback(
    (targetId: string | null, node: HTMLElement | null) => {
      const pending = focusSelectionRef.current;
      if (!pending || pending.targetId !== targetId || !node) return;
      focusSelectionRef.current = null;
      const { activeElement, body } = node.ownerDocument;
      if (
        activeElement === pending.origin ||
        activeElement === body ||
        activeElement === null
      ) {
        node.focus({ preventScroll: true });
      }
    },
    []
  );
  const focusTitle = useCallback(
    (node: HTMLTextAreaElement | null) => focusTarget(selectedId, node),
    [focusTarget, selectedId]
  );
  useEffect(() => {
    const pending = focusSelectionRef.current;
    if (selectedId !== null || pending?.targetId !== null) return;
    const list = workspaceRef.current?.querySelector(
      '[aria-label="Documents List"]'
    );
    const rows = Array.from(
      list?.querySelectorAll<HTMLElement>('[data-document-id]') ?? []
    );
    focusTarget(
      null,
      rows.find(row => row.dataset.documentId === pending.returnId) ??
        rows[0] ??
        list?.querySelector<HTMLElement>('button') ??
        null
    );
  }, [focusTarget, selectedId, documents]);

  const commitSelection = useCallback(
    (documentId: string | null) => {
      focusSelectionRef.current = {
        targetId: documentId,
        returnId: selectedId,
        origin: workspaceRef.current?.ownerDocument.activeElement ?? null,
      };
      setSelectedId(documentId);
    },
    [selectedId]
  );
  const selectDocument = useCallback(
    (documentId: string | null) => {
      if (documentId === selectedId) return;
      if (!hasUnsavedDraft) {
        discardPersistedDrafts();
        commitSelection(documentId);
        return;
      }
      setPendingSelectId(documentId);
    },
    [commitSelection, discardPersistedDrafts, hasUnsavedDraft, selectedId]
  );

  const openCapture = () => {
    if (hasDocumentDraft) {
      setPendingCapture('open');
      return;
    }
    focusCapture.current = true;
    setSelectedId(null);
    setShowCapture(true);
  };

  const updateDocument = useCallback(
    (
      doc: CreatorDocumentListItem,
      changes: Partial<CreatorDocumentListItem> | null
    ) => {
      setDocuments(current => applyDocumentChange(current, doc.id, changes));
      if (!changes && doc.id === selectedId) {
        setHasDocumentDraft(false);
        commitSelection(null);
      }
    },
    [selectedId, commitSelection]
  );
  const { getItems, dialogs } = useDocumentActions(
    creatorProfileId,
    updateDocument
  );
  const updateSelected = useCallback(
    (changes: Partial<CreatorDocumentListItem>) => {
      if (selected) updateDocument(selected, changes);
    },
    [selected, updateDocument]
  );
  const panel = useMemo(
    () =>
      selected ? (
        <DocumentEditor
          key={selected.id}
          document={selected}
          onClose={() => selectDocument(null)}
          onTitleMount={focusTitle}
          onSaved={(revision, savedTitle, savedKind, content, plainText) =>
            updateSelected({
              title: savedTitle,
              kind: savedKind,
              content,
              plainText,
              currentRevision: revision,
              updatedAt: new Date().toISOString(),
              stage: 'private_draft',
            })
          }
          onStageChanged={stage => updateSelected({ stage })}
          onReleaseChanged={releaseId => updateSelected({ releaseId })}
          onDraftStateChange={setHasDocumentDraft}
        />
      ) : null,
    [focusTitle, selectDocument, selected, updateSelected]
  );

  const failedCursor = useRef<string | null>(null);
  const loadDocuments = useCallback(async (cursor: string | null) => {
    setListStatus('loading');
    try {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
      const response = await fetch(`/api/library/documents${query}`);
      if (!response.ok) throw new Error('Document load failed');
      const page = (await response.json()) as {
        documents: CreatorDocumentListItem[];
        nextCursor: string | null;
      };
      setDocuments(current =>
        cursor
          ? [
              ...current,
              ...page.documents.filter(
                incoming => !current.some(item => item.id === incoming.id)
              ),
            ]
          : page.documents
      );
      setNextCursor(page.nextCursor);
      setListStatus('idle');
    } catch {
      failedCursor.current = cursor;
      setListStatus('error');
    }
  }, []);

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
      if (onCreated) onCreated(documentId);
      else globalThis.location.reload();
    } catch {
      setIdeaStatus('error');
    }
  }, [body, ideaDraftKey, ideaStatus, onCreated, title]);

  return (
    <section
      ref={workspaceRef}
      aria-label='Private Creator Documents'
      className={`${styles.workspace} @container/documents flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden`}
      onPointerDownCapture={event => {
        if (event.target instanceof Element) {
          event.target
            .closest('input, textarea, [contenteditable]')
            ?.setAttribute('data-pointer-edit', '');
        }
      }}
      onBlurCapture={event => event.target.removeAttribute('data-pointer-edit')}
    >
      <div className='flex min-h-0 min-w-0 flex-1'>
        <section
          aria-label='Documents List'
          className={
            selected
              ? 'hidden min-w-0 shrink-0 flex-col @3xl/documents:flex @3xl/documents:w-64 @5xl/documents:w-80'
              : 'flex min-w-0 flex-1 flex-col'
          }
        >
          <div className='flex min-h-12 shrink-0 items-center justify-between gap-2 px-3'>
            {selected ? (
              <Button
                variant='ghost'
                size='sm'
                onClick={() => selectDocument(null)}
              >
                <ChevronLeft className='size-4' aria-hidden />
                All Documents
              </Button>
            ) : (
              <h2 className='truncate text-sm font-semibold text-primary-token'>
                Documents
              </h2>
            )}
            {showCapture ? (
              <Button
                size='sm'
                variant='ghost'
                disabled={ideaStatus === 'saving'}
                onClick={() => {
                  if (hasIdeaDraft) setPendingCapture('close');
                  else discardPersistedDrafts();
                }}
              >
                Cancel
              </Button>
            ) : !empty ? (
              <Button
                size='sm'
                variant={selected ? 'ghost' : 'primary'}
                className='shrink-0 whitespace-nowrap'
                onClick={openCapture}
              >
                <Plus className='size-4' aria-hidden /> Save Idea
              </Button>
            ) : null}
          </div>
          <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto'>
            {showCapture ? (
              <form
                aria-label='New Idea'
                className='mx-auto flex w-full max-w-prose-canonical flex-col gap-4 px-5 py-8'
                onSubmit={event => {
                  event.preventDefault();
                  if (title.trim() && body.trim()) void saveIdea();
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
                    className='min-h-40 resize-y bg-transparent text-base leading-relaxed text-primary-token'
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
                    disabled={!title.trim() || !body.trim()}
                  >
                    {ideaStatus === 'error'
                      ? 'Retry Private Save'
                      : 'Save Privately'}
                  </Button>
                </div>
              </form>
            ) : null}
            {dialogs}
            {listStatus === 'loading' && empty ? (
              <DocumentListLoading />
            ) : !showCapture || !empty ? (
              <CreatorDocumentList
                getItems={getItems}
                documents={documents}
                loadFailed={listStatus === 'error'}
                onCreate={openCapture}
                onSelect={selectDocument}
                selectedId={selectedId}
              />
            ) : null}
            {listStatus === 'error' ? (
              <div
                role='alert'
                className={`flex items-center gap-3 px-3 py-4 text-sm text-pretty text-secondary-token ${empty ? 'flex-1 flex-col justify-center text-center' : 'flex-wrap'}`}
              >
                <span>
                  {empty
                    ? 'Private documents could not be loaded. Your work is still saved.'
                    : 'Couldn’t load older documents.'}
                </span>
                <Button
                  size='sm'
                  variant='secondary'
                  onClick={() => void loadDocuments(failedCursor.current)}
                >
                  Retry
                </Button>
              </div>
            ) : nextCursor ? (
              <Button
                type='button'
                variant='ghost'
                className='mx-3 mt-2 self-start'
                disabled={listStatus === 'loading'}
                onClick={() => void loadDocuments(nextCursor)}
              >
                {listStatus === 'loading' ? 'Loading…' : 'Load Older Documents'}
              </Button>
            ) : null}
          </div>
        </section>
        {panel}
      </div>
      <ConfirmDialog
        open={pendingSelectId !== undefined || pendingCapture !== null}
        onOpenChange={open => {
          if (!open) {
            setPendingSelectId(undefined);
            setPendingCapture(null);
          }
        }}
        title='Discard Unsaved Changes?'
        body='Unsaved document changes will be lost.'
        confirmLabel='Discard'
        variant='destructive'
        onConfirm={() => {
          discardPersistedDrafts();
          if (pendingSelectId !== undefined) {
            commitSelection(pendingSelectId);
          } else if (pendingCapture === 'open') {
            focusCapture.current = true;
            setSelectedId(null);
            setShowCapture(true);
          }
          setPendingSelectId(undefined);
          setPendingCapture(null);
        }}
      />
    </section>
  );
}
