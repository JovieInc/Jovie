'use client';

import { Button } from '@jovie/ui';
import { ExternalLink, Link2, Share2 } from 'lucide-react';
import Link from 'next/link';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { TableActionMenu } from '@/components/atoms/table-action-menu';
import { toast } from '@/components/feedback';
import { DrawerTabs, EntitySidebarShell } from '@/components/molecules/drawer';
import { commonDropdownItemsToTableActionMenuItems } from '@/components/molecules/drawer/menu-items';
import { DrawerHeaderActions } from '@/components/molecules/drawer-header/DrawerHeaderActions';
import { TableEmptyState } from '@/components/organisms/table/atoms/TableEmptyState';
import { convertToCommonDropdownItems } from '@/components/organisms/table/molecules/TableContextMenu';
import { UnifiedTable } from '@/components/organisms/table/organisms/UnifiedTable';
import { typography } from '@/components/organisms/table/table.styles';
import { APP_ROUTES } from '@/constants/routes';
import { copyToClipboard } from '@/hooks/useClipboard';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import { TABLE_MIN_WIDTHS } from '@/lib/constants/layout';

import {
  LINKS_COLUMNS,
  LINKS_ROW_MODE,
  LinkStatusBadge,
  OpenLinkInspectorContext,
  stripProtocol,
} from './links-columns';
import type { LinkRow } from './links-model';
import { buildLinksStewardshipActions } from './links-stewardship-actions';

type LinkInspectorTab = 'page' | 'destinations' | 'share';

const LINK_INSPECTOR_TAB_OPTIONS = [
  { value: 'page', label: 'Page' },
  { value: 'destinations', label: 'Destinations' },
  { value: 'share', label: 'Where To Share' },
] as const satisfies ReadonlyArray<{
  readonly value: LinkInspectorTab;
  readonly label: string;
}>;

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

function InspectorField({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className='flex flex-col gap-0.5'>
      <dt className={typography.cellTertiary}>{label}</dt>
      <dd className='text-secondary-token'>{children}</dd>
    </div>
  );
}

function LinkInspectorPageTab({ row }: { readonly row: LinkRow }) {
  return (
    <dl className='flex flex-col gap-3'>
      <InspectorField label='Title'>
        <span className='text-primary-token'>{row.title}</span>
      </InspectorField>
      <InspectorField label='Type'>{row.type}</InspectorField>
      <InspectorField label='Status'>
        <LinkStatusBadge status={row.status} />
      </InspectorField>
      <InspectorField label='Jovie Link'>
        <a
          href={row.jovieUrl}
          target='_blank'
          rel='noopener noreferrer'
          className='truncate text-primary-token underline-offset-2 hover:underline'
        >
          {stripProtocol(row.jovieUrl)}
        </a>
      </InspectorField>
      {row.joins === undefined ? null : (
        <InspectorField label='Fans Joined'>{row.joins}</InspectorField>
      )}
      {row.campaign ? (
        <InspectorField label='Campaign'>{row.campaign}</InspectorField>
      ) : null}
      {row.entityHref ? (
        <div className='pt-1'>
          <Link
            href={row.entityHref}
            className='inline-flex items-center gap-1.5 text-primary-token underline-offset-2 hover:underline'
          >
            <ExternalLink className='size-3.5' aria-hidden='true' />
            Open entity
          </Link>
        </div>
      ) : null}
    </dl>
  );
}

function LinkInspectorDestinationsTab({ row }: { readonly row: LinkRow }) {
  return (
    <dl className='flex flex-col gap-3'>
      <InspectorField label='Destination'>
        <span className='truncate' title={row.destination}>
          {row.destination}
        </span>
      </InspectorField>
      {row.utmSummary ? (
        <InspectorField label='Tracking'>utm: {row.utmSummary}</InspectorField>
      ) : null}
    </dl>
  );
}

function LinkInspectorShareTab({
  row,
  utmMenuItems,

  onCopyLink,
}: {
  readonly row: LinkRow;
  readonly utmMenuItems: ReturnType<
    typeof commonDropdownItemsToTableActionMenuItems
  >;

  readonly onCopyLink: () => void;
}) {
  return (
    <div className='flex flex-col gap-3'>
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
            Copy Link For
          </Button>
        </TableActionMenu>
      ) : null}

      {row.clicks !== null ? (
        <p className={typography.cellTertiary}>
          {row.clicks} {row.clicksLabel}
        </p>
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
  const [activeTab, setActiveTab] = useState<LinkInspectorTab>('page');

  const stewardshipCallbacks = useLinksStewardshipCallbacks();

  const stewardshipActions = useMemo(
    () => buildLinksStewardshipActions(row, stewardshipCallbacks, 'sidebar'),
    [row, stewardshipCallbacks]
  );
  const overflowMenuItems = useMemo(
    () => convertToCommonDropdownItems(stewardshipActions),
    [stewardshipActions]
  );

  const utmMenuItems = useMemo(() => {
    const utmOnly = stewardshipActions.filter(
      item => 'items' in item && item.id === 'utm-share-submenu'
    );
    return commonDropdownItemsToTableActionMenuItems(
      convertToCommonDropdownItems(
        utmOnly.flatMap(item => ('items' in item ? item.items : []))
      )
    );
  }, [stewardshipActions]);

  useEffect(() => onUnmount, [onUnmount]);

  return (
    <EntitySidebarShell
      isOpen
      ariaLabel='Link Details'
      title={row.title}
      onClose={onClose}
      scrollStrategy='shell'
      contextMenuItems={overflowMenuItems}
      headerActions={
        <DrawerHeaderActions
          primaryActions={[]}
          menuItems={overflowMenuItems}
          includeCloseInMenu={false}
          onClose={onClose}
        />
      }
      tabs={
        <DrawerTabs
          value={activeTab}
          onValueChange={setActiveTab}
          options={LINK_INSPECTOR_TAB_OPTIONS}
          ariaLabel='Link inspector tabs'
          distribution='fill'
          overflowMode='scroll'
        />
      }
      data-testid='links-inspector'
    >
      <div
        className='flex flex-col gap-4 pb-3 text-sm'
        data-testid={`links-inspector-tab-${activeTab}`}
      >
        {activeTab === 'page' ? <LinkInspectorPageTab row={row} /> : null}
        {activeTab === 'destinations' ? (
          <LinkInspectorDestinationsTab row={row} />
        ) : null}
        {activeTab === 'share' ? (
          <LinkInspectorShareTab
            row={row}
            utmMenuItems={utmMenuItems}
            onCopyLink={() => {
              const copy = stewardshipActions.find(
                item => 'id' in item && item.id === 'copy-link'
              );
              if (copy && 'onClick' in copy) copy.onClick();
            }}
          />
        ) : null}
      </div>
    </EntitySidebarShell>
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
