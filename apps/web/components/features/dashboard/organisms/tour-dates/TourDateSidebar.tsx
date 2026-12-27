'use client';

// @coverage-via apps/web/tests/unit/tour-date-sidebar-analytics.test.tsx

import {
  Button,
  type CommonDropdownItem,
  ConfirmDialog,
  Input,
  Label,
  PlainButton,
} from '@jovie/ui';
import { parseISO } from 'date-fns';
import { Globe, MapPin } from 'lucide-react';
import {
  type ComponentType,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Icon } from '@/components/atoms/Icon';
import { toast } from '@/components/feedback';
import { DatePicker } from '@/components/molecules/DatePicker';
import { DrawerSection } from '@/components/molecules/drawer';
import { EntityHeaderThumbnail } from '@/components/molecules/drawer/EntityHeader';
import { EntityRail } from '@/components/molecules/drawer/EntityRail';
import { ENTITY_RAIL_ENTITY_TABLE } from '@/components/molecules/drawer/entityRailConfig';
import { LoadingSkeleton } from '@/components/molecules/LoadingSkeleton';
import { convertToCommonDropdownItems } from '@/components/organisms/table';
import {
  useDeleteTourDateMutation,
  useTourDateAnalyticsQuery,
  useUpdateTourDateMutation,
} from '@/lib/queries';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import { cn } from '@/lib/utils';
import { formatISODate } from '@/lib/utils/date-formatting';
import { buildTourDateActions } from './tour-date-actions';

const numberFormatter = new Intl.NumberFormat();
interface MiniRankedItem {
  readonly key: string;
  readonly label: string;
  readonly value: string;
}

function MiniRankedList({
  icon: IconComponent,
  items,
  emptyMessage,
}: {
  readonly icon: ComponentType<{ className?: string }>;
  readonly items: readonly MiniRankedItem[];
  readonly emptyMessage: string;
}) {
  if (items.length === 0) {
    return <p className='py-2 text-xs text-tertiary-token'>{emptyMessage}</p>;
  }

  return (
    <ul className='space-y-1'>
      {items.map((item, index) => (
        <li
          key={item.key}
          className='flex h-7 items-center justify-between rounded-md px-1.5'
        >
          <div className='flex min-w-0 flex-1 items-center gap-1.5'>
            <span className='w-3 text-3xs font-caption text-tertiary-token tabular-nums'>
              {index + 1}
            </span>
            <IconComponent className='h-3 w-3 text-tertiary-token' />
            <span className='truncate text-xs text-secondary-token'>
              {item.label}
            </span>
          </div>
          <span className='ml-2 text-xs font-caption text-primary-token tabular-nums'>
            {item.value}
          </span>
        </li>
      ))}
    </ul>
  );
}

interface TourDateSidebarProps {
  readonly tourDate: TourDateViewModel | null;
  readonly profileId: string;
  readonly onClose: () => void;
}

type TicketStatus = 'available' | 'sold_out' | 'cancelled';

export function TourDateSidebar({
  tourDate,
  profileId,
  onClose,
}: TourDateSidebarProps) {
  const [formData, setFormData] = useState({
    title: '',
    startDate: '',
    startTime: '',
    venueName: '',
    city: '',
    region: '',
    country: '',
    timezone: '',
    ticketUrl: '',
    ticketStatus: 'available' as TicketStatus,
  });
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const updateMutation = useUpdateTourDateMutation(profileId);
  const deleteMutation = useDeleteTourDateMutation(profileId);
  const {
    data: analyticsData,
    isLoading: analyticsLoading,
    isError: analyticsError,
  } = useTourDateAnalyticsQuery({
    tourDateId: tourDate?.id ?? null,
    enabled: Boolean(tourDate),
  });

  useEffect(() => {
    if (tourDate) {
      setFormData({
        title: tourDate.title ?? '',
        startDate: formatISODate(tourDate.startDate),
        startTime: tourDate.startTime ?? '',
        timezone: tourDate.timezone ?? '',
        venueName: tourDate.venueName,
        city: tourDate.city,
        region: tourDate.region ?? '',
        country: tourDate.country,
        ticketUrl: tourDate.ticketUrl ?? '',
        ticketStatus: tourDate.ticketStatus,
      });
    }
  }, [tourDate]);

  const handleSave = useCallback(async () => {
    if (!tourDate) return;

    const startDate = parseISO(formData.startDate);
    if (Number.isNaN(startDate.getTime())) {
      toast.error('Please choose a valid tour date');
      return;
    }

    try {
      await updateMutation.mutateAsync({
        id: tourDate.id,
        title: formData.title || null,
        startDate: startDate.toISOString(),
        startTime: formData.startTime || null,
        timezone: formData.timezone || null,
        venueName: formData.venueName,
        city: formData.city,
        region: formData.region || null,
        country: formData.country,
        ticketUrl: formData.ticketUrl || null,
        ticketStatus: formData.ticketStatus,
      });
      toast.success('Tour date updated');
      onClose();
    } catch {
      toast.error('Failed to update tour date');
    }
  }, [tourDate, formData, updateMutation, onClose]);

  const handleDeleteClick = useCallback(() => {
    setDeleteDialogOpen(true);
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    if (!tourDate) return;

    try {
      await deleteMutation.mutateAsync(tourDate.id);
      toast.success('Tour date deleted');
      onClose();
    } catch {
      toast.error('Failed to delete tour date');
    }
  }, [tourDate, deleteMutation, onClose]);

  const isPending = updateMutation.isPending || deleteMutation.isPending;

  // Build sidebar overflow menu from canonical tour date actions
  const contextMenuItems = useMemo<CommonDropdownItem[]>(() => {
    if (!tourDate) return [];
    return convertToCommonDropdownItems(
      buildTourDateActions(tourDate, {
        onEdit: () => {
          // Already editing — no-op in sidebar context
        },
        onDelete: () => setDeleteDialogOpen(true),
      })
    );
  }, [tourDate]);

  const actionRow = tourDate ? (
    <div className='flex items-center gap-2'>
      <Button
        onClick={handleSave}
        disabled={
          isPending ||
          !formData.startDate ||
          !formData.venueName ||
          !formData.city ||
          !formData.country
        }
        className='h-8 flex-1 rounded-full'
      >
        {updateMutation.isPending ? (
          <>
            <Icon
              name='Loader2'
              className='mr-2 h-4 w-4 animate-spin'
              aria-hidden='true'
            />
            Saving...
          </>
        ) : (
          'Save Changes'
        )}
      </Button>
      <Button
        variant='ghost'
        onClick={handleDeleteClick}
        aria-label='Delete Tour Date'
        disabled={isPending}
        className='h-8 rounded-full border border-destructive/15 px-2.5 text-destructive hover:bg-destructive/10 hover:text-destructive'
      >
        <Icon name='Trash2' className='h-4 w-4' />
      </Button>
    </div>
  ) : undefined;
  const title = tourDate?.title?.trim() || tourDate?.venueName;
  return (
    <>
      <EntityRail
        entityType='tour-date'
        isOpen={Boolean(tourDate)}
        data-testid='tour-date-rail'
        itemId={tourDate?.id}
        onClose={onClose}
        data={
          tourDate
            ? ENTITY_RAIL_ENTITY_TABLE['tour-date']({
                identity: {
                  title: title ?? tourDate.venueName,
                  who:
                    tourDate.provider === 'bandsintown'
                      ? 'Synced from Bandsintown'
                      : undefined,
                  picture: (
                    <EntityHeaderThumbnail
                      variant='event'
                      name={title ?? tourDate.venueName}
                      eventDate={tourDate.startDate}
                    />
                  ),
                },
                actions: contextMenuItems,
                keyValues: [
                  { label: 'Date', value: formData.startDate },
                  { label: 'City', value: tourDate.city },
                  {
                    label: 'Ticket Clicks',
                    value: analyticsError
                      ? undefined
                      : analyticsData?.ticketClicks,
                  },
                ],
                primary: formData.ticketUrl
                  ? {
                      kind: 'item',
                      url: formData.ticketUrl,
                      title: 'Ticket Link',
                    }
                  : undefined,
                tabs: [
                  {
                    id: 'details',
                    label: 'Details',
                    sections: [
                      {
                        kind: 'custom',
                        content: (
                          <div className='space-y-4 pb-3'>
                            <div className='space-y-3'>
                              {/* Title */}
                              <div className='space-y-1.5'>
                                <Label htmlFor='title'>
                                  Event Title (Optional)
                                </Label>
                                <Input
                                  id='title'
                                  type='text'
                                  placeholder='e.g., Summer Tour 2025' // ui-casing-allow: literal example placeholder
                                  value={formData.title}
                                  onChange={e =>
                                    setFormData(prev => ({
                                      ...prev,
                                      title: e.target.value,
                                    }))
                                  }
                                  disabled={isPending}
                                />
                              </div>

                              {/* Date, Time, and Timezone */}
                              <div className='grid grid-cols-2 gap-2'>
                                <div className='space-y-1.5'>
                                  <Label htmlFor='startDate'>Date</Label>
                                  <DatePicker
                                    id='startDate'
                                    value={formData.startDate}
                                    onChange={next =>
                                      setFormData(prev => ({
                                        ...prev,
                                        startDate: next,
                                      }))
                                    }
                                    disabled={isPending}
                                  />
                                </div>
                                <div className='space-y-1.5'>
                                  <Label htmlFor='startTime'>Time</Label>
                                  <Input
                                    id='startTime'
                                    type='text'
                                    placeholder='8:00 PM'
                                    value={formData.startTime}
                                    onChange={e =>
                                      setFormData(prev => ({
                                        ...prev,
                                        startTime: e.target.value,
                                      }))
                                    }
                                    disabled={isPending}
                                  />
                                </div>
                              </div>

                              {/* Timezone */}
                              <div className='space-y-1.5'>
                                <Label htmlFor='timezone'>
                                  Timezone (Optional)
                                </Label>
                                <Input
                                  id='timezone'
                                  type='text'
                                  placeholder='e.g., America/New_York' // ui-casing-allow: literal example placeholder
                                  value={formData.timezone}
                                  onChange={e =>
                                    setFormData(prev => ({
                                      ...prev,
                                      timezone: e.target.value,
                                    }))
                                  }
                                  disabled={isPending}
                                />
                              </div>

                              {/* Venue */}
                              <div className='space-y-1.5'>
                                <Label htmlFor='venueName'>Venue</Label>
                                <Input
                                  id='venueName'
                                  type='text'
                                  placeholder='Venue name'
                                  value={formData.venueName}
                                  onChange={e =>
                                    setFormData(prev => ({
                                      ...prev,
                                      venueName: e.target.value,
                                    }))
                                  }
                                  disabled={isPending}
                                  required
                                />
                              </div>

                              {/* Location */}
                              <div className='grid grid-cols-2 gap-2'>
                                <div className='space-y-1.5'>
                                  <Label htmlFor='city'>City</Label>
                                  <Input
                                    id='city'
                                    type='text'
                                    placeholder='City'
                                    value={formData.city}
                                    onChange={e =>
                                      setFormData(prev => ({
                                        ...prev,
                                        city: e.target.value,
                                      }))
                                    }
                                    disabled={isPending}
                                    required
                                  />
                                </div>
                                <div className='space-y-1.5'>
                                  {/* ui-casing-allow: slash-compound label */}
                                  <Label htmlFor='region'>State/region</Label>
                                  <Input
                                    id='region'
                                    type='text'
                                    placeholder='CA'
                                    value={formData.region}
                                    onChange={e =>
                                      setFormData(prev => ({
                                        ...prev,
                                        region: e.target.value,
                                      }))
                                    }
                                    disabled={isPending}
                                  />
                                </div>
                              </div>

                              <div className='space-y-1.5'>
                                <Label htmlFor='country'>Country</Label>
                                <Input
                                  id='country'
                                  type='text'
                                  placeholder='USA'
                                  value={formData.country}
                                  onChange={e =>
                                    setFormData(prev => ({
                                      ...prev,
                                      country: e.target.value,
                                    }))
                                  }
                                  disabled={isPending}
                                  required
                                />
                              </div>

                              {/* Ticket URL */}
                              <div className='space-y-1.5'>
                                <Label htmlFor='ticketUrl'>Ticket URL</Label>
                                <Input
                                  id='ticketUrl'
                                  type='url'
                                  placeholder='https://...'
                                  value={formData.ticketUrl}
                                  onChange={e =>
                                    setFormData(prev => ({
                                      ...prev,
                                      ticketUrl: e.target.value,
                                    }))
                                  }
                                  disabled={isPending}
                                />
                              </div>

                              {/* Status */}
                              <div className='space-y-1.5'>
                                <Label>Status</Label>
                                <div className='flex gap-2'>
                                  {(
                                    [
                                      'available',
                                      'sold_out',
                                      'cancelled',
                                    ] as const
                                  ).map(status => (
                                    <PlainButton
                                      key={status}
                                      onClick={() =>
                                        setFormData(prev => ({
                                          ...prev,
                                          ticketStatus: status,
                                        }))
                                      }
                                      disabled={isPending}
                                      className={cn(
                                        'flex-1 rounded-full border px-3 py-2 text-xs font-caption transition-[background-color,border-color,color] duration-subtle',
                                        formData.ticketStatus === status
                                          ? 'border-accent/35 bg-accent/10 text-accent'
                                          : 'border-subtle bg-surface-0 text-secondary-token hover:bg-surface-1 hover:text-primary-token'
                                      )}
                                    >
                                      {status === 'available' && 'On Sale'}
                                      {status === 'sold_out' && 'Sold Out'}
                                      {status === 'cancelled' && 'Cancelled'}
                                    </PlainButton>
                                  ))}
                                </div>
                              </div>
                            </div>

                            {/* Analytics */}
                            <DrawerSection
                              title='Analytics'
                              collapsible={false}
                            >
                              {analyticsLoading && (
                                <div className='space-y-2'>
                                  <LoadingSkeleton
                                    height='h-5'
                                    width='w-20'
                                    rounded='sm'
                                  />
                                  <LoadingSkeleton
                                    height='h-3'
                                    width='w-32'
                                    rounded='sm'
                                  />
                                  <LoadingSkeleton
                                    height='h-3'
                                    width='w-24'
                                    rounded='sm'
                                  />
                                </div>
                              )}
                              {!analyticsLoading && analyticsError && (
                                <p className='text-xs text-tertiary-token'>
                                  Unable to load analytics data.
                                </p>
                              )}
                              {!analyticsLoading && !analyticsError && (
                                <div className='space-y-2'>
                                  {(analyticsData?.topCities?.length ?? 0) >
                                    0 && (
                                    <MiniRankedList
                                      icon={MapPin}
                                      items={(
                                        analyticsData?.topCities ?? []
                                      ).map(c => ({
                                        key: c.city,
                                        label: c.city,
                                        value: numberFormatter.format(c.count),
                                      }))}
                                      emptyMessage='No city data yet'
                                    />
                                  )}

                                  {(analyticsData?.topReferrers?.length ?? 0) >
                                    0 && (
                                    <MiniRankedList
                                      icon={Globe}
                                      items={(
                                        analyticsData?.topReferrers ?? []
                                      ).map(r => ({
                                        key: r.referrer || 'direct',
                                        label: r.referrer || 'Direct',
                                        value: numberFormatter.format(r.count),
                                      }))}
                                      emptyMessage='No referrer data yet'
                                    />
                                  )}

                                  {analyticsData?.ticketClicks === 0 && (
                                    <p className='text-pretty text-xs text-tertiary-token'>
                                      No ticket click data yet. Analytics will
                                      appear when your audience clicks ticket
                                      links for this show.
                                    </p>
                                  )}
                                </div>
                              )}
                            </DrawerSection>
                          </div>
                        ),
                      },
                      { kind: 'custom', content: actionRow },
                    ],
                  },
                ],
              })
            : null
        }
      />

      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title='Delete tour date?'
        description='This action cannot be undone. The tour date will be permanently removed.'
        confirmLabel='Delete'
        variant='destructive'
        onConfirm={handleDeleteConfirm}
        isLoading={deleteMutation.isPending}
      />
    </>
  );
}
