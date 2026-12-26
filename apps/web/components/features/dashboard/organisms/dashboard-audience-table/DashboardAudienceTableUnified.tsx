'use client';

import {
  Button,
  CommonDropdown,
  type CommonDropdownItem,
  ConfirmDialog,
} from '@jovie/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Users } from 'lucide-react';
import * as React from 'react';
import { memo, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/atoms/Icon';
import { toast } from '@/components/feedback';
import type { EmptyStateProps } from '@/components/molecules/EmptyState';
import { PageShell } from '@/components/organisms/PageShell';
import {
  AudienceMobileCard,
  type ContextMenuItemType,
  convertToCommonDropdownItems,
  TableBulkActionsToolbar,
  TableEmptyState,
  UnifiedTable,
} from '@/components/organisms/table';
import { columnPrioritySpecsFromDefs } from '@/components/organisms/table/column-priority';
import { useColumnPriorityLayout } from '@/components/organisms/table/hooks/useColumnPriorityLayout';
import { APP_ROUTES } from '@/constants/routes';
import { useSetHeaderActions } from '@/contexts/HeaderActionsContext';
import {
  DASHBOARD_HEADER_ACTION_ICON_BUTTON_CLASS,
  DashboardHeaderActionButton,
} from '@/features/dashboard/atoms/DashboardHeaderActionButton';
import { DashboardHeaderActionGroup } from '@/features/dashboard/atoms/DashboardHeaderActionGroup';
import { AudienceOverview } from '@/features/dashboard/audience/AudienceOverview';
import { useAudiencePanel } from '@/features/dashboard/organisms/AudiencePanelContext';
import {
  AnalyticsSidebar,
  StaticAnalyticsSidebar,
} from '@/features/dashboard/organisms/analytics-sidebar-lazy';
import { AudienceMemberSidebar } from '@/features/dashboard/organisms/audience-member-sidebar';
import { useBreakpointDown } from '@/hooks/useBreakpoint';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import {
  canShareContactOut,
  redactUnsharedContact,
} from '@/lib/audience/share-gate';
import { captureError } from '@/lib/error-tracking';
import { queryKeys } from '@/lib/queries';
import type {
  OnChangeFn,
  RowSelectionState,
  SortingState,
} from '@/lib/tanstack-table';
import { cn } from '@/lib/utils';
import { downloadBlob } from '@/lib/utils/download';
import {
  generateQrCodeDataUrl,
  qrCodeDataUrlToBlob,
} from '@/lib/utils/qr-code';
import {
  buildTouringCityMap,
  matchTouringCity,
} from '@/lib/utils/touring-city-match';
import type { AudienceMember } from '@/types';
import {
  AudienceTableStableProvider,
  AudienceTableVolatileProvider,
} from './AudienceTableContext';
import { AudienceTableSubheader } from './AudienceTableSubheader';
import { buildAudienceActions } from './audience-actions';
import { NowMsProvider } from './cells';
import {
  AUDIENCE_TABLE_CLASS,
  AUDIENCE_TABLE_CONTAINER_CLASS,
  audienceTableMinWidthForLayout,
  buildAudienceMemberColumns,
} from './table-config';
import type { DashboardAudienceTableProps } from './types';
import { useDashboardAudienceTable } from './useDashboardAudienceTable';
import { copyTextToClipboard, downloadVCard } from './utils';

function getSrDescription(isEmpty: boolean): string {
  if (isEmpty) {
    return 'Track visitors and grow your audience';
  }
  return 'Every visitor, anonymous or identified, lives in this table.';
}

function AudienceCrmEmptyState({
  heading,
  description,
  action,
  secondaryAction,
}: Pick<
  EmptyStateProps,
  'heading' | 'description' | 'action' | 'secondaryAction'
>) {
  return (
    <TableEmptyState
      icon={<Users className='h-5 w-5' aria-hidden='true' />}
      heading={heading}
      description={description}
      action={action}
      secondaryAction={secondaryAction}
      testId='dashboard-audience-empty-state'
    />
  );
}

/** Map column ID → server sort field for URL state bridge. */
const COLUMN_SORT_MAP: Record<string, string> = {
  last: 'lastSeen',
};
const SORT_FIELD_TO_COLUMN: Record<string, string> = {
  lastSeen: 'last',
};

const PROFILE_QR_SOURCE_NAME = 'Profile QR';
const QR_DOWNLOAD_SIZE = 1024;

type SourceLinkPayload = {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly sourceType: string;
  readonly destinationKind: string;
  readonly shortUrl: string;
  readonly archivedAt?: string | null;
};

const profileQrSourceRequests = new Map<string, Promise<SourceLinkPayload>>();

function sanitizeQrFilename(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');
}

/** Mobile card list — plain rendering (no virtualization needed for paginated data). */
const MobileCardList = memo(function MobileCardList({
  rows,
  mode,
  selectedMemberId,
  onTap,
  onAction,
  hasNextPage,
  isFetchingNextPage,
  onLoadMore,
}: {
  rows: AudienceMember[];
  mode: 'members' | 'subscribers';
  selectedMemberId: string | null;
  onTap: (member: AudienceMember) => void;
  onAction?: (member: AudienceMember) => void;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  onLoadMore?: () => void;
}) {
  return (
    <div className='md:hidden'>
      {rows.map(member => (
        <div key={member.id}>
          <AudienceMobileCard
            member={member}
            mode={mode}
            isSelected={selectedMemberId === member.id}
            onTap={onTap}
            onAction={onAction}
          />
        </div>
      ))}
      {hasNextPage ? (
        <div className='p-3'>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            className='w-full'
            loading={isFetchingNextPage}
            onClick={() => onLoadMore?.()}
          >
            Load More Members
          </Button>
        </div>
      ) : null}
    </div>
  );
});

export const DashboardAudienceTableUnified = memo(
  function DashboardAudienceTableUnified({
    overview,
    mode,
    view,
    rows,
    total,
    sort,
    direction,
    onSortChange,
    onViewChange,
    onFiltersChange,
    profileUrl,
    profileId,
    subscriberCount,
    totalAudienceCount,
    filters,
    hasNextPage,
    isFetchingNextPage,
    onLoadMore,
    tourDates,
    actionAdapter,
    analyticsMode = 'live',
    analyticsData,
    analyticsSidebarTestId,
    analyticsTabbedCardTestId,
    testId = 'dashboard-audience-table',
  }: DashboardAudienceTableProps) {
    const queryClient = useQueryClient();
    const {
      openMenuRowId,
      setOpenMenuRowId,
      selectedMember,
      setSelectedMember,
      copiedProfileLink,
      selectedIds,
      selectedCount,
      toggleSelect,
      clearSelection,
      selectRows,
      bulkActions,
      handleCopyProfileLink,
    } = useDashboardAudienceTable({
      mode,
      rows,
      total,
      sort,
      direction,
      profileUrl,
    });

    // Mirror the hook's selection for the table: x, Shift+J/K, shift-click.
    const rowSelectionState = React.useMemo(() => {
      const state: RowSelectionState = {};
      for (const id of selectedIds) state[id] = true;
      return state;
    }, [selectedIds]);
    const toggleMemberSelection = React.useCallback(
      (member: AudienceMember) => toggleSelect(member.id),
      [toggleSelect]
    );

    const [desktopTableNode, setDesktopTableNode] =
      React.useState<HTMLDivElement | null>(null);

    // Bridge URL sort state ↔ TanStack SortingState
    const sorting: SortingState = useMemo(() => {
      const columnId = SORT_FIELD_TO_COLUMN[sort];
      if (!columnId) return [];
      return [{ id: columnId, desc: direction === 'desc' }];
    }, [sort, direction]);

    const handleSortingChange: OnChangeFn<SortingState> = React.useCallback(
      updater => {
        const next = typeof updater === 'function' ? updater(sorting) : updater;
        if (next.length > 0) {
          const sortField = COLUMN_SORT_MAP[next[0].id];
          if (sortField) onSortChange(sortField);
        }
      },
      [sorting, onSortChange]
    );

    const handleRemoveMember = React.useCallback(
      async (member: AudienceMember) => {
        if (!profileId) {
          toast.error(
            'Unable to remove member — please refresh and try again.'
          );
          return;
        }
        try {
          const res = await fetch('/api/dashboard/audience/members', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ memberId: member.id, profileId }),
          });
          if (!res.ok) {
            throw new Error('Failed to remove member');
          }
          toast.success('Member removed');
          if (selectedMember?.id === member.id) {
            setSelectedMember(null);
          }
          queryClient.invalidateQueries({
            queryKey: queryKeys.audience.all,
          });
        } catch {
          toast.error('Failed to remove member');
        }
      },
      [profileId, selectedMember, setSelectedMember, queryClient]
    );

    const defaultExportMember = React.useCallback((member: AudienceMember) => {
      if (!canShareContactOut(member)) {
        toast.error('This person has not shared their contact with you');
        return;
      }
      downloadVCard(redactUnsharedContact(member));
      toast.success('Contact exported as vCard');
    }, []);

    const handleExportMember = React.useCallback(
      (member: AudienceMember) => {
        const callback = actionAdapter?.onExportMember ?? defaultExportMember;
        callback(member);
      },
      [actionAdapter, defaultExportMember]
    );

    const {
      mode: panelMode,
      toggle,
      open: openPanel,
      close: closePanel,
    } = useAudiencePanel();
    const { setHeaderActions } = useSetHeaderActions();

    // Auto-select first row when contact panel opens with no selection
    React.useEffect(() => {
      if (panelMode === 'contact' && !selectedMember && rows.length > 0) {
        setSelectedMember(rows[0]);
      }
    }, [panelMode, selectedMember, rows, setSelectedMember]);

    const defaultViewProfile = React.useCallback(
      (member: AudienceMember) => {
        setSelectedMember(member);
        openPanel('contact');
      },
      [setSelectedMember, openPanel]
    );

    const handleViewProfile = React.useCallback(
      (member: AudienceMember) => {
        const callback = actionAdapter?.onViewProfile ?? defaultViewProfile;
        callback(member);
      },
      [actionAdapter, defaultViewProfile]
    );

    const defaultCopyContact = React.useCallback((member: AudienceMember) => {
      const contact = canShareContactOut(member)
        ? (member.email ?? member.phone)
        : null;
      if (!contact) {
        return;
      }

      void copyTextToClipboard(contact).then(success => {
        if (!success) {
          toast.error('Unable to copy contact details');
          return;
        }

        toast.success('Contact copied');
      });
    }, []);

    const handleCopyContact = React.useCallback(
      (member: AudienceMember) => {
        const callback =
          actionAdapter?.onSendNotification ?? defaultCopyContact;
        callback(member);
      },
      [actionAdapter, defaultCopyContact]
    );

    const [pendingRemoval, handleBlockMember] =
      React.useState<AudienceMember | null>(null);

    const ensureProfileQrSource =
      React.useCallback(async (): Promise<SourceLinkPayload> => {
        if (!profileId) {
          throw new Error('Missing profile');
        }

        const existingRequest = profileQrSourceRequests.get(profileId);
        if (existingRequest) {
          return existingRequest;
        }

        const requestPromise = (async () => {
          const existingResponse = await fetch(
            `/api/dashboard/audience/source-links?profileId=${encodeURIComponent(profileId)}`,
            { cache: 'no-store' }
          );
          if (!existingResponse.ok && existingResponse.status !== 404) {
            void captureError(
              'Audience source links preload failed',
              new Error(
                `source-links preload failed with ${existingResponse.status}`
              ),
              {
                profileId,
                status: existingResponse.status,
              }
            );
          }
          if (existingResponse.ok) {
            const existingPayload = (await existingResponse.json()) as {
              links?: SourceLinkPayload[];
            };
            const existingLink = existingPayload.links?.find(
              link =>
                link.name === PROFILE_QR_SOURCE_NAME &&
                link.sourceType === 'qr' &&
                link.destinationKind === 'profile' &&
                !link.archivedAt &&
                Boolean(link.shortUrl)
            );
            if (existingLink) return existingLink;
          }

          const createResponse = await fetch(
            '/api/dashboard/audience/source-groups',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                profileId,
                name: PROFILE_QR_SOURCE_NAME,
                sourceType: 'qr',
                destinationKind: 'profile',
                destinationUrl: profileUrl,
              }),
            }
          );

          if (!createResponse.ok) {
            throw new Error('Failed to create QR source');
          }

          const createdPayload = (await createResponse.json()) as {
            links?: SourceLinkPayload[];
          };
          const link = createdPayload.links?.[0];
          if (!link?.shortUrl) {
            throw new Error('Source link create returned no link');
          }

          return link;
        })();

        profileQrSourceRequests.set(profileId, requestPromise);

        try {
          return await requestPromise;
        } finally {
          profileQrSourceRequests.delete(profileId);
        }
      }, [profileId, profileUrl]);

    const handleSourceLinkAction = React.useCallback(
      async (action: 'copy' | 'open' | 'download') => {
        if (!profileId) {
          toast.error(
            'Unable to complete action — please refresh and try again.'
          );
          return;
        }

        try {
          if (actionAdapter?.onSourceLinkAction) {
            await actionAdapter.onSourceLinkAction(action);
            return;
          }

          const sourceLink = await ensureProfileQrSource();

          if (action === 'copy') {
            const copied = await copyTextToClipboard(sourceLink.shortUrl);
            if (!copied) {
              toast.error('Unable to copy source link');
              return;
            }
            toast.success('Source link copied');
            return;
          }

          if (action === 'open') {
            globalThis.open(
              sourceLink.shortUrl,
              '_blank',
              'noopener,noreferrer'
            );
            return;
          }

          const dataUrl = await generateQrCodeDataUrl(
            sourceLink.shortUrl,
            QR_DOWNLOAD_SIZE
          );
          const blob = qrCodeDataUrlToBlob(dataUrl);
          const filename =
            sanitizeQrFilename(sourceLink.name) || 'audience-source';
          downloadBlob(blob, `${filename}-qr.png`);
          toast.success('QR code downloaded');
        } catch {
          toast.error('Unable to load source link');
        }
      },
      [actionAdapter, ensureProfileQrSource, profileId]
    );

    const sourceShareItems = React.useMemo<CommonDropdownItem[]>(
      () => [
        {
          type: 'action',
          id: 'copy-source-link',
          label: 'Copy Link',
          icon: Copy,
          onClick: async () => {
            await handleSourceLinkAction('copy');
          },
        },
        {
          type: 'action',
          id: 'open-source-link',
          label: 'Open Link',
          icon: ExternalLink,
          onClick: async () => {
            await handleSourceLinkAction('open');
          },
        },
        {
          type: 'action',
          id: 'download-source-qr',
          label: 'Download QR Code',
          icon: Download,
          onClick: async () => {
            await handleSourceLinkAction('download');
          },
        },
      ],
      [handleSourceLinkAction]
    );

    // Build touring city map for O(1) lookup per member
    const touringCityMap = useMemo(
      () => buildTouringCityMap(tourDates ?? []),
      [tourDates]
    );

    const getTouringCity = React.useCallback(
      (member: AudienceMember) => matchTouringCity(member, touringCityMap),
      [touringCityMap]
    );

    // Context menu items for right-click — uses canonical builder
    const getContextMenuItems = React.useCallback(
      (member: AudienceMember): ContextMenuItemType[] => {
        return buildAudienceActions(member, {
          onViewDetails: handleViewProfile,
          onCopyEmail: m => {
            if (m.email && canShareContactOut(m)) {
              void copyTextToClipboard(m.email).then(success => {
                if (success) {
                  toast.success('Copied');
                  return;
                }
                toast.error('Unable to copy email');
              });
            }
          },
          onCopyPhone: m => {
            if (m.phone && canShareContactOut(m)) {
              void copyTextToClipboard(m.phone).then(success => {
                if (success) {
                  toast.success('Copied');
                  return;
                }
                toast.error('Unable to copy phone number');
              });
            }
          },
          onExportVCard: handleExportMember,
          onBlock: m => {
            handleBlockMember(m);
          },
          canBlock: Boolean(profileId || actionAdapter?.onBlockMember),
        });
      },
      [
        actionAdapter?.onBlockMember,
        handleBlockMember,
        handleExportMember,
        handleViewProfile,
        profileId,
      ]
    );

    const columns = useMemo(() => buildAudienceMemberColumns(mode), [mode]);
    const prioritySpecs = useMemo(
      () => columnPrioritySpecsFromDefs(columns),
      [columns]
    );
    // Wide initial width matches the old first paint: memoized rows keep every
    // cell until ResizeObserver reports a real container width.
    const columnLayout = useColumnPriorityLayout(
      prioritySpecs,
      desktopTableNode,
      { initialWidth: 1280 }
    );
    const columnVisibility = columnLayout.visibility;
    const hiddenMetadataColumns = useMemo(
      () => ({
        location: false,
        source: false,
        engagement: false,
        lastSeen: columnVisibility.last === false,
      }),
      [columnVisibility]
    );
    const tableMinWidth = `${audienceTableMinWidthForLayout(columnLayout)}px`;

    // Stable context: callbacks that rarely change — consumers won't re-render on selection/menu toggle
    const stableContextValue = useMemo(
      () => ({
        toggleSelect,
        setOpenMenuRowId,
        getContextMenuItems,
        onExportMember: handleExportMember,
        onBlockMember: handleBlockMember,
        onViewProfile: handleViewProfile,
        onSendNotification: handleCopyContact,
        getTouringCity,
        hiddenMetadataColumns,
      }),
      [
        toggleSelect,
        setOpenMenuRowId,
        getContextMenuItems,
        handleExportMember,
        handleBlockMember,
        handleViewProfile,
        handleCopyContact,
        getTouringCity,
        hiddenMetadataColumns,
      ]
    );

    // Volatile context: frequently-changing state — only SelectCell and LastSeenCell subscribe
    const volatileContextValue = useMemo(
      () => ({
        selectedIds,
        openMenuRowId,
      }),
      [selectedIds, openMenuRowId]
    );

    const emptyStateHeading = 'Grow Your Audience';
    const emptyStateDescription =
      'Share your profile link on social media to invite visitors. Most creators get their first audience member by sharing on X or IG bio.';
    const emptyStatePrimaryAction = profileUrl
      ? {
          label: copiedProfileLink ? 'Link copied' : 'Copy profile link',
          onClick: () => {
            void handleCopyProfileLink();
          },
        }
      : {
          label: 'Open Profile Settings',
          href: APP_ROUTES.SETTINGS_PROFILE,
        };
    const emptyStateSecondaryAction = {
      label: 'Learn About Audience',
      href: '/support',
    };

    // Row className — compact Linear-style rows with subtle hover
    const getRowClassName = React.useCallback(
      (row: AudienceMember) => {
        const isSelected = selectedMember?.id === row.id;
        return cn(
          isSelected
            ? 'audience-current'
            : 'bg-transparent hover:bg-(--linear-row-hover)'
        );
      },
      [selectedMember]
    );

    // Issue 4: Arrow keys update sidebar when panel is open
    const handleFocusedRowChange = React.useCallback(
      (index: number) => {
        if (panelMode === 'contact' && rows[index]) {
          setSelectedMember(rows[index]);
        }
      },
      [panelMode, rows, setSelectedMember]
    );

    // Close handler for the right panel
    const handleClosePanel = React.useCallback(() => {
      closePanel();
    }, [closePanel]);

    // Register unified right panel — shows contact or analytics based on mode
    const sidebarPanel = useMemo(() => {
      if (panelMode === 'contact' && typeof document !== 'undefined') {
        const panel = (
          <AudienceMemberSidebar
            member={selectedMember}
            isOpen
            onClose={handleClosePanel}
            contextMenuItems={
              selectedMember
                ? convertToCommonDropdownItems(
                    getContextMenuItems(selectedMember)
                  )
                : undefined
            }
          />
        );
        return createPortal(panel, document.body);
      }
      if (panelMode === 'analytics') {
        if (analyticsMode === 'static') {
          if (!analyticsData) {
            return null;
          }

          return (
            <StaticAnalyticsSidebar
              isOpen
              onClose={handleClosePanel}
              data={analyticsData}
              testId={analyticsSidebarTestId}
              tabbedCardTestId={analyticsTabbedCardTestId}
            />
          );
        }

        return <AnalyticsSidebar isOpen onClose={handleClosePanel} />;
      }
      // Panel closed — render closed drawer to animate out
      return (
        <AudienceMemberSidebar
          member={null}
          isOpen={false}
          onClose={handleClosePanel}
        />
      );
    }, [
      analyticsData,
      analyticsMode,
      analyticsSidebarTestId,
      analyticsTabbedCardTestId,
      getContextMenuItems,
      handleClosePanel,
      panelMode,
      selectedMember,
    ]);

    useRegisterRightPanel(sidebarPanel);

    const headerActions = useMemo(
      () => (
        <DashboardHeaderActionGroup
          trailing={
            <DashboardHeaderActionButton
              ariaLabel={
                panelMode === 'contact'
                  ? 'Close contact details'
                  : 'Open contact details'
              }
              pressed={panelMode === 'contact'}
              onClick={() => toggle('contact')}
              icon={<Icon name='User' className='h-4 w-4' strokeWidth={1.9} />}
              iconOnly
              tooltipLabel='Contact details'
            />
          }
        >
          <CommonDropdown
            variant='dropdown'
            align='end'
            items={sourceShareItems}
            trigger={
              <Button
                type='button'
                variant='ghost'
                size='icon'
                aria-label='Source Link Actions'
                title='Source link'
                className={DASHBOARD_HEADER_ACTION_ICON_BUTTON_CLASS}
              >
                <Icon name='QrCode' className='h-4 w-4' strokeWidth={1.9} />
              </Button>
            }
          />
          <DashboardHeaderActionButton
            ariaLabel={
              panelMode === 'analytics'
                ? 'Close analytics panel'
                : 'Open analytics panel'
            }
            pressed={panelMode === 'analytics'}
            onClick={() => toggle('analytics')}
            icon={
              <Icon name='ChartBar' className='h-4 w-4' strokeWidth={1.9} />
            }
            iconOnly
            tooltipLabel='Analytics'
          />
        </DashboardHeaderActionGroup>
      ),
      [panelMode, sourceShareItems, toggle]
    );

    React.useEffect(() => {
      setHeaderActions(headerActions);

      return () => {
        setHeaderActions(null);
      };
    }, [headerActions, setHeaderActions]);

    const mobile = useBreakpointDown('md');
    const toolbar = (
      <>
        {overview && <AudienceOverview {...overview} />}
        <div className='relative'>
          <TableBulkActionsToolbar
            selectedCount={selectedCount}
            onClearSelection={clearSelection}
            actions={bulkActions}
          />
          <AudienceTableSubheader
            counts={overview?.counts}
            direction={direction}
            onSortLast={() => onSortChange('lastSeen')}
            mode={mode}
            profileId={profileId}
            view={view}
            onViewChange={onViewChange}
            filters={filters}
            onFiltersChange={onFiltersChange}
            rows={rows}
            selectedIds={selectedIds}
            subscriberCount={subscriberCount}
            totalAudienceCount={totalAudienceCount}
            total={total}
          />
        </div>
      </>
    );
    if (overview?.counts.all === 0 && !filters.segments.length && profileUrl) {
      return (
        <div
          data-shell-surface-mode='table'
          data-testid={testId}
          className='audience-workspace px-5 py-4 md:px-7'
        >
          <p className='mb-3 text-pretty text-secondary-token'>
            Share your profile link to start growing your audience.
          </p>
          <Button onClick={handleCopyProfileLink}>
            {copiedProfileLink ? 'Link Copied' : 'Copy Profile Link'}
          </Button>
        </div>
      );
    }
    return (
      <NowMsProvider>
        {pendingRemoval && (
          <ConfirmDialog
            open
            onOpenChange={open => {
              if (!open) handleBlockMember(null);
            }}
            title='Remove this person from your audience?'
            body='This removes their activity from your audience. It won’t cancel their alert sign-up.'
            confirmLabel='Remove'
            variant='destructive'
            onConfirm={() =>
              actionAdapter?.onBlockMember
                ? actionAdapter.onBlockMember(pendingRemoval)
                : handleRemoveMember(pendingRemoval)
            }
          />
        )}
        <AudienceTableStableProvider value={stableContextValue}>
          <AudienceTableVolatileProvider value={volatileContextValue}>
            <PageShell
              frame='none'
              contentPadding='none'
              className='audience-workspace overflow-hidden'
              data-testid={testId}
              surfaceMode='table'
              toolbar={overview ? undefined : toolbar}
            >
              <h1 className='sr-only'>
                {rows.length === 0 ? 'Audience' : 'Audience CRM'}
              </h1>
              <p className='sr-only'>{getSrDescription(rows.length === 0)}</p>

              <div className='flex-1 min-h-0 overflow-auto md:overflow-hidden'>
                {mobile && overview && toolbar}
                {(!overview || mobile) &&
                  (rows.length === 0 ? (
                    <div className='md:hidden'>
                      <AudienceCrmEmptyState
                        heading={emptyStateHeading}
                        description={emptyStateDescription}
                        action={emptyStatePrimaryAction}
                        secondaryAction={emptyStateSecondaryAction}
                      />
                    </div>
                  ) : (
                    <MobileCardList
                      rows={rows}
                      mode={mode}
                      selectedMemberId={selectedMember?.id ?? null}
                      onTap={handleViewProfile}
                      onAction={handleCopyContact}
                      hasNextPage={hasNextPage}
                      isFetchingNextPage={isFetchingNextPage}
                      onLoadMore={onLoadMore}
                    />
                  ))}
                {/* Desktop CRM keeps its columns when the workspace is empty. */}
                {(!overview || !mobile) && (
                  <div
                    ref={setDesktopTableNode}
                    className='max-md:hidden h-full'
                  >
                    <UnifiedTable
                      beforeTable={overview && toolbar}
                      data={rows}
                      columns={columns}
                      isLoading={false}
                      emptyState={
                        <AudienceCrmEmptyState
                          heading={emptyStateHeading}
                          description={emptyStateDescription}
                          action={emptyStatePrimaryAction}
                          secondaryAction={emptyStateSecondaryAction}
                        />
                      }
                      getRowId={row => row.id}
                      enableVirtualization={true}
                      enableKeyboardNavigation={true}
                      rowMode='compact'
                      rowSelection={rowSelectionState}
                      onToggleRowSelection={toggleMemberSelection}
                      onSelectRowRange={selectRows}
                      sorting={sorting}
                      onSortingChange={handleSortingChange}
                      columnVisibility={columnVisibility}
                      minWidth={tableMinWidth}
                      className={AUDIENCE_TABLE_CLASS}
                      getRowClassName={getRowClassName}
                      onRowClick={row => handleViewProfile(row)}
                      onFocusedRowChange={handleFocusedRowChange}
                      getContextMenuItems={getContextMenuItems}
                      hasNextPage={hasNextPage}
                      isFetchingNextPage={isFetchingNextPage}
                      onLoadMore={onLoadMore}
                      containerClassName={AUDIENCE_TABLE_CONTAINER_CLASS}
                    />
                  </div>
                )}
              </div>

              <div className='sr-only' aria-live='polite' aria-atomic='true'>
                {rows.length > 0 && `Showing ${rows.length} members`}
                {selectedCount > 0 &&
                  `. ${selectedCount} ${selectedCount === 1 ? 'row' : 'rows'} selected`}
              </div>
            </PageShell>
          </AudienceTableVolatileProvider>
        </AudienceTableStableProvider>
      </NowMsProvider>
    );
  }
);
