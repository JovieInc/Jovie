'use client';
import { useRouter } from 'next/navigation';
import { TableActionMenu } from '@/components/atoms/table-action-menu/TableActionMenu';
import { buildTourDateActions } from '@/components/features/dashboard/organisms/tour-dates/tour-date-actions';
import { TableContextMenu } from '@/components/organisms/table';
import { convertContextMenuItems } from '@/components/organisms/table/molecules/TableContextMenu';
import type { EventRecord } from '@/lib/queries/useEventsQuery';
import { cn } from '@/lib/utils';
export const EVENT_TYPE_LABEL: Record<EventRecord['eventType'], string> = {
  tour: 'Tour',
  livestream: 'Livestream',
  listening_party: 'Listening party',
  ama: 'AMA',
  signing: 'Signing',
};

function formatReviewedAt(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

interface EventRowProps {
  readonly onAddTicket: (id: string) => void;
  readonly event: EventRecord;
  readonly variant: 'confirmed' | 'pending' | 'rejected';
  readonly selected?: boolean;
  readonly onToggleSelect?: () => void;
  readonly onEdit?: () => void;
  readonly onRemove?: () => void;
  readonly onConfirm?: () => void;
  readonly onReject?: () => void;
  readonly onUndoReject?: () => void;
  readonly disabled?: boolean;
}

export function EventRow(props: EventRowProps) {
  const { event } = props;
  const reviewedLabel = formatReviewedAt(event.reviewedAt);
  const router = useRouter();
  const actionItems = buildTourDateActions(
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
  const menuItems = convertContextMenuItems(actionItems);

  return (
    <TableContextMenu items={actionItems}>
      <li
        tabIndex={-1}
        className='system-b-calendar-event-row group flex items-start gap-3 rounded-lg border p-3'
      >
        {props.variant === 'pending' && props.onToggleSelect && (
          <input
            type='checkbox'
            checked={!!props.selected}
            onChange={props.onToggleSelect}
            disabled={props.disabled}
            aria-label={`Select ${event.title}`}
            className='system-b-calendar-pending-checkbox mt-1 h-3.5 w-3.5 cursor-pointer'
          />
        )}
        <div className='min-w-0 flex-1'>
          <div className='flex flex-wrap items-center gap-2'>
            <span className='system-b-calendar-row-title truncate font-caption'>
              {event.title}
            </span>
            <ProviderChip provider={event.provider ?? 'Manual'} />
            <TypeChip type={event.eventType} />
            {event.status && (
              <span className='system-b-calendar-status-text'>
                {event.status}
              </span>
            )}
          </div>
          <div className='system-b-calendar-row-description mt-1'>
            {event.subtitle}
          </div>
          {props.variant === 'pending' && event.lastSyncedAt && (
            <div className='system-b-calendar-row-secondary mt-1'>
              Last synced {formatReviewedAt(event.lastSyncedAt)}
            </div>
          )}
          {props.variant === 'confirmed' && reviewedLabel && (
            <div className='system-b-calendar-row-secondary mt-1'>
              Reviewed {reviewedLabel}
            </div>
          )}
        </div>
        <div className='flex h-7 w-7 shrink-0 items-center justify-center'>
          <div
            data-selected={props.selected || undefined}
            className={cn(
              'transition-opacity duration-subtle ease-subtle group-hover:opacity-100 group-focus-within:opacity-100',
              props.selected ? 'opacity-100' : 'opacity-0'
            )}
          >
            <TableActionMenu items={menuItems} align='end' />
          </div>
        </div>
      </li>
    </TableContextMenu>
  );
}

type ProviderChipProps = Readonly<{
  provider: string;
}>;

function ProviderChip({ provider }: ProviderChipProps) {
  return (
    <span className='system-b-calendar-provider-chip rounded px-1.5 py-0.5'>
      {provider}
    </span>
  );
}

type TypeChipProps = Readonly<{
  type: EventRecord['eventType'];
}>;

function TypeChip({ type }: TypeChipProps) {
  return (
    <span className='system-b-calendar-type-chip rounded px-1.5 py-0.5'>
      {EVENT_TYPE_LABEL[type]}
    </span>
  );
}
