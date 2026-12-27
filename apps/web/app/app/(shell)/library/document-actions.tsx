'use client';
import { ConfirmDialog } from '@jovie/ui';
import {
  Copy,
  FileType,
  Link2,
  ListPlus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import { toast } from '@/components/feedback';
import { Dialog, DialogBody, DialogTitle } from '@/components/organisms/Dialog';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { RELEASE_CTAS } from '@/lib/creator/segment-registry';
import {
  DOCUMENT_DRAFT_KEY_PREFIX,
  type CreatorDocumentListItem as Doc,
} from '@/lib/creator-documents/types';
import { trackWorkMenu, type WorkSurface } from '@/lib/library/work-menu';
import { capitalizeFirst } from '@/lib/utils/string-utils';
import { DocumentReleasePicker } from './DocumentReleasePicker';
import { defaultCopyText } from './library-browser-actions';
import { useWorkDrafts } from './useWorkDrafts';

type Target = { document: Doc } | { videoId: string; releaseId: string | null };
type Operations = {
  develop: () => void;
  task: () => void;
  attach: () => void;
  change: (kind: Doc['kind']) => void;
  requestDelete: () => void;
};

function documentCopyItems(doc: Doc) {
  const items: ContextMenuItemType[] = [];
  if (doc.plainText)
    items.push({
      id: 'copy-text',
      label: 'Copy Text',
      icon: <Copy />,
      onClick: () => defaultCopyText(doc.plainText, 'text'),
    });
  return items;
}

export function buildDocumentActions(
  doc: Doc,
  ops: Operations,
  surface: WorkSurface
) {
  const items: ContextMenuItemType[] = [
    {
      id: 'develop',
      label: 'Develop With Jovie',
      icon: <Sparkles />,
      onClick: ops.develop,
    },
    {
      id: 'task',
      label: 'Turn Into Task…',
      icon: <ListPlus />,
      onClick: ops.task,
    },
    {
      id: 'attach',
      label: RELEASE_CTAS.attach.text,
      icon: <Link2 />,
      onClick: ops.attach,
    },
  ];
  items.push(...documentCopyItems(doc));
  items.push({
    id: 'change-type',
    label: 'Change Type',
    icon: <FileType />,
    items: (['idea', 'research', 'script'] as const)
      .filter(kind => kind !== doc.kind)
      .map(kind => ({
        id: 'change-' + kind,
        label: capitalizeFirst(kind),
        onClick: () => ops.change(kind),
      })),
  });
  if (doc.canDelete && !doc.isVoiceAndBrand)
    items.push(
      { type: 'separator' },
      {
        id: 'delete',
        label: 'Delete…',
        destructive: true,
        icon: <Trash2 />,
        onClick: ops.requestDelete,
      }
    );
  return trackWorkMenu(items, doc.kind, surface);
}

export function useDocumentActions(
  profileId: string | null,
  onUpdate?: (doc: Doc, changes: Partial<Doc> | null) => void
) {
  const router = useRouter();
  const drafts = useWorkDrafts();
  const [deleting, setDeleting] = useState<Doc | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  const getItems = useCallback(
    (doc: Doc, surface: WorkSurface) => {
      if (!profileId)
        return trackWorkMenu(documentCopyItems(doc), doc.kind, surface);
      return buildDocumentActions(
        doc,
        {
          develop: () =>
            drafts.onAskJovie(
              [doc.title, doc.plainText].join('\n\n'),
              profileId
            ),
          task: () =>
            drafts.onTask(
              { title: doc.title, releaseId: doc.releaseId ?? undefined },
              profileId
            ),
          attach: () => setTarget({ document: doc }),
          requestDelete: () => setDeleting(doc),
          change: async kind => {
            try {
              if (sessionStorage.getItem(DOCUMENT_DRAFT_KEY_PREFIX + doc.id)) {
                toast.error('Save your draft before changing type.');
                return;
              }
              const response = await fetch('/api/library/documents/' + doc.id, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  expectedRevision: doc.currentRevision,
                  title: doc.title,
                  kind,
                  content: doc.content,
                  plainText: doc.plainText,
                }),
              });
              if (!response.ok) throw new Error('Save failed');
              const { revision } = await response.json();
              onUpdate?.(doc, {
                currentRevision: revision,
                kind,
                stage: 'private_draft',
              });
              router.refresh();
            } catch {
              toast.error(
                'Could not change document type. Reload and try again.'
              );
            }
          },
        },
        surface
      );
    },
    [profileId, drafts, onUpdate, router]
  );
  async function confirmDelete() {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      const response = await fetch('/api/library/documents/' + deleting.id, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Delete failed');
      try {
        sessionStorage.removeItem(DOCUMENT_DRAFT_KEY_PREFIX + deleting.id);
      } catch {
        /* Storage can be unavailable. */
      }
      onUpdate?.(deleting, null);
      setDeleting(null);
      router.refresh();
    } catch {
      toast.error('Could not delete this document.');
    } finally {
      setBusy(false);
    }
  }
  const dialogs = (
    <>
      {deleting ? (
        <ConfirmDialog
          open
          onOpenChange={open => {
            if (!open && !busy) setDeleting(null);
          }}
          title='Delete Document?'
          body={`“${deleting.title}” and all its revisions will be permanently deleted.`}
          confirmLabel='Delete'
          variant='destructive'
          onConfirm={confirmDelete}
        />
      ) : null}
      {target ? (
        <Dialog open onClose={() => setTarget(null)}>
          <DialogTitle>Attach To Release</DialogTitle>
          <DialogBody>
            <DocumentReleasePicker
              autoLoad
              documentId={
                'document' in target ? target.document.id : target.videoId
              }
              video={'videoId' in target}
              releaseId={
                'document' in target
                  ? (target.document.releaseId ?? null)
                  : target.releaseId
              }
              onChange={releaseId => {
                if ('document' in target)
                  onUpdate?.(target.document, { releaseId });
                setTarget(null);
                router.refresh();
              }}
            />
          </DialogBody>
        </Dialog>
      ) : null}
    </>
  );
  return { getItems, dialogs, setTarget };
}

export function applyDocumentChange(
  current: Doc[],
  id: string,
  changes: Partial<Doc> | null
) {
  if (!changes) return current.filter(doc => doc.id !== id);
  return current.map(doc => (doc.id === id ? { ...doc, ...changes } : doc));
}
