'use client';

import { toast } from '@/components/feedback';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { APP_ROUTES } from '@/constants/routes';
import { openChatWithDraft } from '@/lib/chat/open-chat-with-prompt';
import { serializeEntity } from '@/lib/chat/tokens';
import { getEventLocalDateKey } from '@/lib/events/date';
import { normalizeTicketUrl } from '@/lib/events/ticket-url';
import type {
  ConfirmationStatusValue,
  TourDateViewModel,
} from '@/lib/tour-dates/types';
import { stageTaskDraft } from '../../tasks/task-draft';

export type ReviewShow = (id: string, status: ConfirmationStatusValue) => void;

type Show = Pick<
  TourDateViewModel,
  'id' | 'startDate' | 'timezone' | 'confirmationStatus' | 'ticketUrl'
> & { title: string };

export function buildTourDateActions(
  show: Show,
  callbacks: Readonly<{
    router: { push: (path: string) => void };
    onAddTicket?: (id: string) => void;
    onEdit?: () => void;
    onDelete?: () => void;
    onReview?: ReviewShow;
    disabled?: boolean;
  }>
): ContextMenuItemType[] {
  const { router, onAddTicket, onEdit, onDelete, onReview, disabled } =
    callbacks;
  const items: ContextMenuItemType[] = [];
  const url = normalizeTicketUrl(show.ticketUrl);
  const day = getEventLocalDateKey(show);
  const past =
    day <
    getEventLocalDateKey({ startDate: new Date(), timezone: show.timezone });
  const status = show.confirmationStatus;
  const label = show.title;
  if (url) {
    items.push(
      {
        kind: 'show',
        id: 'copy-ticket',
        label: 'Copy Ticket Link',
        onClick: () => {
          void navigator.clipboard.writeText(url).then(
            () => toast.success('Ticket link copied'),
            () => toast.error('Could not copy ticket link')
          );
        },
      },
      {
        kind: 'show',
        id: 'open-tickets',
        label: 'Open Ticket Page',
        onClick: () => {
          globalThis.open(url, '_blank', 'noopener,noreferrer');
        },
      }
    );
  } else if (!past && onAddTicket && status !== 'rejected') {
    items.push({
      kind: 'show',
      id: 'add-ticket',
      label: 'Add Ticket Link…',
      onClick: () => onAddTicket(show.id),
    });
  }
  if (!past && status !== 'rejected')
    items.push({
      id: 'ask-jovie',
      label: 'Ask Jovie',
      items: [
        {
          kind: 'show',
          id: 'draft-show-posts',
          label: 'Draft Show Posts',
          onClick: () => {
            const chip = serializeEntity({ kind: 'event', id: show.id, label });
            if (
              !openChatWithDraft('Draft social posts for ' + chip + '.', router)
            )
              toast.error('Could not open Jovie');
          },
        },
      ],
    });
  items.push({
    kind: 'show',
    id: 'add-task',
    label: 'Add Task…',
    onClick: () => {
      if (stageTaskDraft(label + ' (' + day + ')'))
        router.push(APP_ROUTES.TASKS);
      else toast.error('Could not open a task for this profile');
    },
  });
  const review = (id: string, text: string, next: ConfirmationStatusValue) => ({
    kind: 'show' as const,
    id,
    label: text,
    disabled,
    subText: disabled ? 'Updating show…' : undefined,
    onClick: () => onReview?.(show.id, next),
  });
  if (status === 'pending' && onReview)
    items.push(
      review('confirm', 'Confirm', 'confirmed'),
      { type: 'separator' },
      { ...review('reject', 'Reject', 'rejected'), destructive: true }
    );
  if (status === 'rejected' && onReview)
    items.push(review('undo-reject', 'Undo Reject', 'pending'));
  if (status === 'confirmed') {
    if (onEdit)
      items.push({ kind: 'show', id: 'edit', label: 'Edit…', onClick: onEdit });
    if (onDelete)
      items.push(
        { type: 'separator' },
        {
          kind: 'show',
          id: 'remove',
          label: 'Remove…',
          destructive: true,
          onClick: onDelete,
        }
      );
  }
  return items;
}
