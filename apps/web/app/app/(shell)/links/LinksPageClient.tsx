'use client';

import { Button } from '@jovie/ui';
import { ExternalLink, Link2, Share2 } from 'lucide-react';
import Link from 'next/link';
import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { TableActionMenu } from '@/components/atoms/table-action-menu';
import { toast } from '@/components/feedback';
import {
  DrawerPropertyRow,
  EntityHeaderThumbnail,
} from '@/components/molecules/drawer';
import { EntityRail } from '@/components/molecules/drawer/EntityRail';
import {
  ENTITY_RAIL_OVERVIEW_TAB_ID,
  getEntityRailConfig,
} from '@/components/molecules/drawer/entityRailConfig';
import { commonDropdownItemsToTableActionMenuItems } from '@/components/molecules/drawer/menu-items';
import { TableEmptyState } from '@/components/organisms/table/atoms/TableEmptyState';
import { convertToCommonDropdownItems } from '@/components/organisms/table/molecules/TableContextMenu';
import { UnifiedTable } from '@/components/organisms/table/organisms/UnifiedTable';
import { APP_ROUTES } from '@/constants/routes';
import { copyToClipboard } from '@/hooks/useClipboard';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import { TABLE_MIN_WIDTHS } from '@/lib/constants/layout';
import { captureError } from '@/lib/error-tracking';
import { formatShortDateUTC } from '@/lib/utils/date-formatting';
import {
  LINKS_COLUMNS,
  LINKS_ROW_MODE,
  LinkStatusBadge,
  OpenLinkInspectorContext,
  stripProtocol,
} from './links-columns';
import type { LinkRow } from './links-model';
import {
  buildLinksStewardshipActions,
  findLinksCopyTrackedAction,
  LINKS_COPY_TRACKED_ACTION_ID,
} from './links-stewardship-actions';
import {
  buildOneTapTrackedUrl,
  isAudienceSourceLinkRow,
} from './links-tracked';

const COPY_FEEDBACK_MS = 1200;
const [clicks, lastClick, topSource] = getEntityRailConfig('link').stats;

async function copyOneTapTrackedLink(row: LinkRow): Promise<boolean> {
  const { url, presetLabel } = buildOneTapTrackedUrl(row);
  const copied = await copyToClipboard(url);

  if (copied) {
    toast.success(
      presetLabel ? `Copied with ${presetLabel} UTM` : 'Copied Tracked Link',
      {
        description: isAudienceSourceLinkRow(row)
          ? 'Short link already includes campaign tracking'
          : 'Link includes tracking parameters',
      }
    );
    return true;
  }

  captureError(
    'Failed to copy tracked link',
    new Error('Tracked link clipboard copy failed'),
    { linkId: row.id, linkType: row.type }
  );
  toast.error('Could not copy tracked link', {
    description: 'Please try again or copy manually.',
  });
  return false;
}

async function copyCleanLink(row: LinkRow): Promise<boolean> {
  const copied = await copyToClipboard(row.jovieUrl);
  if (copied) {
    toast.success('Copied link', {
      description: 'Clean Jovie URL without campaign parameters',
    });
    return true;
  }
  toast.error('Could not copy link', {
    description: 'Please try again or copy manually.',
  });
  return false;
}

function useLinksStewardshipCallbacks() {
  return useMemo(
    () => ({
      onCopyTracked: (row: LinkRow) => {
        void copyOneTapTrackedLink(row);
      },
      onCopyLink: (row: LinkRow) => {
        void copyCleanLink(row);
      },
      onOpenEntity: (row: LinkRow) => {
        if (row.entityHref) {
          globalThis.location.assign(row.entityHref);
        }
      },
    }),
    []
  );
}

function LinkInspectorDestinationsTab({ row }: { readonly row: LinkRow }) {
  return (
    <dl className='space-y-1'>
      <DrawerPropertyRow
        definitionList
        label='Destination'
        value={
          <span className='block min-w-0 truncate' title={row.destination}>
            {row.destination}
          </span>
        }
      />
      {row.utmSummary?.trim() ? (
        <DrawerPropertyRow
          definitionList
          label='Tracking'
          value={`utm: ${row.utmSummary}`}
          valueClassName='truncate'
        />
      ) : null}
    </dl>
  );
}

function LinkInspectorShareTab({
  trackedCopied,
  copyTrackedEnabled,
  utmMenuItems,
  onCopyTracked,
  onCopyLink,
}: {
  readonly trackedCopied: boolean;
  readonly copyTrackedEnabled: boolean;
  readonly utmMenuItems: ReturnType<
    typeof commonDropdownItemsToTableActionMenuItems
  >;
  readonly onCopyTracked: () => void;
  readonly onCopyLink: () => void;
}) {
  return (
    <div className='flex flex-col gap-3'>
      <Button
        type='button'
        variant='secondary'
        size='sm'
        className='w-full'
        data-testid='links-copy-tracked-link'
        data-action-id={LINKS_COPY_TRACKED_ACTION_ID}
        disabled={!copyTrackedEnabled}
        onClick={onCopyTracked}
      >
        {trackedCopied ? 'Copied Tracked Link' : 'Copy Tracked Link'}
      </Button>

      <Button
        type='button'
        variant='ghost'
        size='sm'
        className='w-full'
        data-testid='links-copy-link'
        onClick={onCopyLink}
      >
        Copy Link
      </Button>

      {utmMenuItems.length > 0 ? (
        <TableActionMenu
          items={utmMenuItems}
          trigger='custom'
          align='start'
          searchable
          searchPlaceholder='Share presets'
          searchMode='recursive'
        >
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='w-full'
            data-testid='links-copy-with-utm'
          >
            <Share2 className='size-3.5' aria-hidden='true' />
            Copy With UTM
          </Button>
        </TableActionMenu>
      ) : null}
    </div>
  );
}

function LinkInspector({
  row,
  onClose,
  onUnmount,
}: {
  readonly row: LinkRow;
  readonly onClose: () => void;
  readonly onUnmount: () => void;
}) {
  const [trackedCopied, setTrackedCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<string>(
    ENTITY_RAIL_OVERVIEW_TAB_ID
  );
  const trackedResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stewardshipCallbacks = useLinksStewardshipCallbacks();

  const stewardshipActions = useMemo(
    () => buildLinksStewardshipActions(row, stewardshipCallbacks),
    [row, stewardshipCallbacks]
  );
  const overflowMenuItems = useMemo(
    () => convertToCommonDropdownItems(stewardshipActions),
    [stewardshipActions]
  );
  const copyTrackedAction = findLinksCopyTrackedAction(stewardshipActions);
  const utmMenuItems = useMemo(() => {
    const utmOnly = stewardshipActions.filter(
      item => 'id' in item && item.id === 'utm-share-submenu'
    );
    return commonDropdownItemsToTableActionMenuItems(
      convertToCommonDropdownItems(utmOnly)
    );
  }, [stewardshipActions]);

  useEffect(() => onUnmount, [onUnmount]);

  useEffect(() => {
    setTrackedCopied(false);
  }, [row.id]);

  useEffect(
    () => () => {
      if (trackedResetRef.current !== null) {
        clearTimeout(trackedResetRef.current);
      }
    },
    []
  );

  const markTrackedCopied = (
    resetRef: MutableRefObject<ReturnType<typeof setTimeout> | null>
  ) => {
    setTrackedCopied(true);
    if (resetRef.current !== null) clearTimeout(resetRef.current);
    resetRef.current = setTimeout(
      () => setTrackedCopied(false),
      COPY_FEEDBACK_MS
    );
  };

  const handleCopyTracked = async () => {
    if (await copyOneTapTrackedLink(row)) {
      markTrackedCopied(trackedResetRef);
    }
  };
  const isScanCount = row.clicksLabel === 'scans';

  return (
    <EntityRail
      entityType='link'
      isOpen
      title={row.title}
      subtitle={row.type}
      thumbnail={
        <EntityHeaderThumbnail
          variant='connection'
          icon={<Link2 className='size-5' aria-hidden='true' />}
        />
      }
      onClose={onClose}
      contextMenuItems={overflowMenuItems}
      stats={[
        {
          label: isScanCount ? 'Scans' : clicks.label,
          value: row.clicks === null ? undefined : String(row.clicks),
          hint:
            row.clicks !== null && row.clicksLabel === '7d clicks'
              ? 'Last 7 days'
              : undefined,
          notMeasuredSource: clicks.measuredBy,
        },
        {
          label: isScanCount ? 'Last scan' : lastClick.label,
          value:
            isScanCount &&
            row.lastScannedAt &&
            Number.isFinite(Date.parse(row.lastScannedAt))
              ? formatShortDateUTC(row.lastScannedAt)
              : undefined,
          notMeasuredSource: isScanCount
            ? 'source-link scan timestamp'
            : lastClick.measuredBy,
        },
        { label: topSource.label, notMeasuredSource: topSource.measuredBy },
      ]}
      overviewProperties={[
        { label: 'Status', value: <LinkStatusBadge status={row.status} /> },
        {
          label: 'Jovie Link',
          value: (
            <a
              href={row.jovieUrl}
              target='_blank'
              rel='noopener noreferrer'
              title={row.jovieUrl}
              className='block min-w-0 truncate text-primary-token underline-offset-2 hover:underline'
            >
              {stripProtocol(row.jovieUrl)}
            </a>
          ),
        },
        ...(row.campaign?.trim()
          ? [{ label: 'Campaign', value: row.campaign }]
          : []),
      ]}
      overviewContent={
        row.entityHref ? (
          <div className='px-3'>
            <Button asChild variant='ghost' size='sm'>
              <Link href={row.entityHref}>
                <ExternalLink className='size-3.5' aria-hidden='true' />
                {row.entityHref === APP_ROUTES.TOUR_DATES
                  ? 'Open tour dates'
                  : `Open ${row.type.toLowerCase()}`}
              </Link>
            </Button>
          </div>
        ) : null
      }
      activeTab={activeTab}
      onTabChange={setActiveTab}
      data-testid='links-inspector'
    >
      {activeTab === 'destinations' || activeTab === 'share' ? (
        <div
          className='px-3 pb-3'
          data-testid={
            activeTab === 'destinations'
              ? 'links-inspector-tab-destinations'
              : 'links-inspector-tab-share'
          }
        >
          {activeTab === 'destinations' ? (
            <LinkInspectorDestinationsTab row={row} />
          ) : (
            <LinkInspectorShareTab
              trackedCopied={trackedCopied}
              copyTrackedEnabled={Boolean(copyTrackedAction)}
              utmMenuItems={utmMenuItems}
              onCopyTracked={() => {
                void handleCopyTracked();
              }}
              onCopyLink={() => {
                void copyCleanLink(row);
              }}
            />
          )}
        </div>
      ) : null}
    </EntityRail>
  );
}

export function LinksPageClient({ rows }: { readonly rows: LinkRow[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRow = useMemo(
    () => rows.find(row => row.id === selectedId) ?? null,
    [rows, selectedId]
  );
  const closeInspector = useCallback(() => setSelectedId(null), []);
  const originatingControlRef = useRef<HTMLElement | null>(null);
  const stewardshipCallbacks = useLinksStewardshipCallbacks();

  const openInspector = useCallback((rowId: string) => {
    originatingControlRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setSelectedId(rowId);
  }, []);

  const handleRowClick = useCallback(
    (row: LinkRow) => openInspector(row.id),
    [openInspector]
  );

  const handleFocusedRowChange = useCallback(
    (_index: number, next: LinkRow | undefined) => {
      if (selectedId && next) setSelectedId(next.id);
    },
    [selectedId]
  );

  const restoreOriginatingFocus = useCallback(() => {
    const target = originatingControlRef.current;
    const active = document.activeElement;
    const railOwnedFocus =
      active === document.body || active === document.documentElement;
    if (!target || !railOwnedFocus || !target.isConnected) return;
    if (target.closest('[inert], [aria-hidden="true"]')) return;
    target.focus({ preventScroll: true });
  }, []);

  const getContextMenuItems = useCallback(
    (row: LinkRow) => buildLinksStewardshipActions(row, stewardshipCallbacks),
    [stewardshipCallbacks]
  );

  const inspectorPanel = useMemo(
    () =>
      selectedRow ? (
        <LinkInspector
          row={selectedRow}
          onClose={closeInspector}
          onUnmount={restoreOriginatingFocus}
        />
      ) : null,
    [selectedRow, closeInspector, restoreOriginatingFocus]
  );
  useRegisterRightPanel(inspectorPanel);

  if (rows.length === 0) {
    return (
      <TableEmptyState
        testId='links-empty-state'
        icon={<Link2 className='size-5' aria-hidden='true' />}
        heading='No Links Yet'
        description='Every release, show, and video Jovie finds gets a trackable link here.'
        action={{ label: 'Open Releases', href: APP_ROUTES.RELEASES }}
      />
    );
  }

  return (
    <div
      className='flex min-h-0 flex-1 flex-col lg:flex-row'
      data-testid='links-workspace'
    >
      <div className='flex min-h-0 min-w-0 flex-1 overflow-auto'>
        <OpenLinkInspectorContext value={openInspector}>
          <UnifiedTable
            data={rows}
            columns={LINKS_COLUMNS}
            rowMode={LINKS_ROW_MODE}
            columnSizing='schema'
            getRowId={row => row.id}
            getRowTestId={row => `links-row-${row.id}`}
            isRowSelected={row => row.id === selectedId}
            onRowClick={handleRowClick}
            onFocusedRowChange={handleFocusedRowChange}
            getContextMenuItems={getContextMenuItems}
            minWidth={`${TABLE_MIN_WIDTHS.MEDIUM}px`}
            className='text-app'
            caption='Links'
          />
        </OpenLinkInspectorContext>
      </div>
    </div>
  );
}
