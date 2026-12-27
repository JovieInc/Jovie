'use client';
import { ConfirmDialog } from '@jovie/ui';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { TicketLinkDialog } from '@/components/features/dashboard/organisms/tour-dates/TicketLinkDialog';
import { TourDateSidebar } from '@/components/features/dashboard/organisms/tour-dates/TourDateSidebar';
import { buildTourDateActions } from '@/components/features/dashboard/organisms/tour-dates/tour-date-actions';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import type { EventRecord } from '@/lib/queries/useEventsQuery';
import { useDeleteTourDateMutation } from '@/lib/queries/useTourDateMutations';
export type CalendarEventActionVariant = 'confirmed' | 'pending' | 'rejected';

export interface EventRowProps {
  readonly event: EventRecord;
  readonly selected?: boolean;
  readonly onToggleSelect?: () => void;
  readonly onAddTicket: (id: string) => void;
  readonly onEdit?: () => void;
  readonly onRemove?: () => void;
  readonly variant: CalendarEventActionVariant;
  readonly onConfirm?: () => void;
  readonly onReject?: () => void;
  readonly onUndoReject?: () => void;
  readonly disabled?: boolean;
}

export function useCalendarEventActions(props: EventRowProps) {
  const { event } = props;
  const router = useRouter();
  return buildTourDateActions(
    {
      id: event.id,
      title: event.title,
      startDate: event.eventDate,
      timezone: event.timezone,
      ticketUrl: event.ticketUrl ?? null,
      confirmationStatus: props.variant,
    },
    {
      router,
      onAddTicket: props.onAddTicket,
      onEdit: props.onEdit,
      onDelete: props.onRemove,
      disabled: props.disabled,
      onReview: (_, next) => {
        if (next === 'confirmed') props.onConfirm?.();
        else if (next === 'rejected') props.onReject?.();
        else props.onUndoReject?.();
      },
    }
  );
}

export function useShowDialogs(
  profileId: string,
  events: readonly EventRecord[] | undefined,
  invalidateEvents: () => void,
  setActionError: (message: string) => void
) {
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const remove = useDeleteTourDateMutation(profileId);
  const editor = useMemo(() => {
    const date = events?.find(e => e.id === editing)?.tourDate;
    return date ? (
      <TourDateSidebar
        onAddTicket={setTicketId}
        key={date.id}
        tourDate={date}
        profileId={profileId}
        onClose={() => {
          setEditing(null);
          invalidateEvents();
        }}
      />
    ) : null;
  }, [editing, events, invalidateEvents, profileId]);
  useRegisterRightPanel(editor);

  return {
    setTicketId,
    setEditing,
    setRemoving,
    dialogs: (
      <>
        {ticketId && events?.some(event => event.id === ticketId) && (
          <TicketLinkDialog
            id={ticketId}
            profileId={profileId}
            onClose={() => setTicketId(null)}
            onSaved={invalidateEvents}
          />
        )}
        <ConfirmDialog
          open={Boolean(removing && events?.some(e => e.id === removing))}
          onOpenChange={open => {
            if (!open) setRemoving(null);
          }}
          title='Remove show?'
          description='This removes the show from your calendar and profile.'
          confirmLabel='Remove'
          variant='destructive'
          onConfirm={async () => {
            if (!removing) return;
            try {
              await remove.mutateAsync(removing);
              invalidateEvents();
            } catch {
              setActionError('Could not remove show');
            }
          }}
        />
      </>
    ),
  };
}

export function formatReviewedAt(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
