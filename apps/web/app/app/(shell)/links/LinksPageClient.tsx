'use client';

import { Link2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/components/feedback';
import { defineEntityRail, EntityRail } from '@/components/molecules/drawer';
import { TableEmptyState } from '@/components/organisms/table/atoms/TableEmptyState';
import { convertToCommonDropdownItems } from '@/components/organisms/table/molecules/TableContextMenu';
import { UnifiedTable } from '@/components/organisms/table/organisms/UnifiedTable';
import { APP_ROUTES } from '@/constants/routes';
import { copyToClipboard } from '@/hooks/useClipboard';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import { TABLE_MIN_WIDTHS } from '@/lib/constants/layout';
import { captureError } from '@/lib/error-tracking';
import { detectPlatform } from '@/lib/utils/platform-detection';
import { buildUTMUrl, getDefaultQuickPresets } from '@/lib/utm';
import {
  LINKS_COLUMNS,
  LINKS_ROW_MODE,
  OpenLinkInspectorContext,
} from './links-columns';
import type { LinkRow } from './links-model';
import {
  buildLinksStewardshipActions,
  LINKS_COPY_TRACKED_ACTION_ID,
} from './links-stewardship-actions';
import {
  buildLinksUtmContext,
  buildOneTapTrackedUrl,
  isAudienceSourceLinkRow,
} from './links-tracked';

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
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  return useMemo(
    () => ({
      copiedId,
      onCopyTracked: async (row: LinkRow) => {
        if (await copyOneTapTrackedLink(row)) {
          if (timer.current) clearTimeout(timer.current);
          setCopiedId(row.id);
          timer.current = setTimeout(() => setCopiedId(null), 1200);
        }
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
    [copiedId]
  );
}

const statuses = {
  active: 'Active',
  draft: 'Draft',
  scheduled: 'Scheduled',
  archived: 'Archived',
};
export const linkRail = defineEntityRail<{
  row: LinkRow;
  actions: ReturnType<typeof buildLinksStewardshipActions>;
}>()(({ row, actions }) => {
  const destination = row.destination.trim();
  const platform = detectPlatform(destination).platform;
  const context = buildLinksUtmContext(row);
  const presets = actions.some(
    item => 'id' in item && item.id === 'utm-share-submenu'
  )
    ? getDefaultQuickPresets()
    : [];
  return {
    identity: { title: row.title, who: row.type, picture: <Link2 /> },
    keyValues:
      row.clicks == null
        ? [{ label: 'Status', value: statuses[row.status] }]
        : [
            {
              label:
                row.clicksLabel === 'scans'
                  ? 'Scans'
                  : row.clicksLabel === '7d clicks'
                    ? '7d Clicks'
                    : 'Clicks',
              value: row.clicks,
            },
          ],
    primary: {
      kind: 'item',
      title: row.jovieUrl.replace(/^https?:\/\//u, ''),
      url: row.jovieUrl,
    },
    tabs: [
      {
        id: 'details',
        label: 'Details',
        sections: [
          {
            kind: 'properties',
            items: [
              { label: 'Status', value: statuses[row.status] },
              { label: 'Campaign', value: row.campaign },
              { label: 'Tracking', value: row.utmSummary },
              {
                label: 'Created',
                value: row.createdAt
                  ? new Date(row.createdAt).toLocaleDateString('en-US')
                  : null,
              },
            ],
          },
        ],
      },
      {
        id: 'destinations',
        label: 'Destinations',
        sections: [
          {
            kind: 'rows',
            items: /^https?:\/\//iu.test(destination)
              ? [
                  {
                    url: destination,
                    label: platform.id === 'website' ? row.type : platform.name,
                    provider: platform.id,
                  },
                ]
              : [],
          },
        ],
      },
      {
        id: 'share',
        label: 'Where To Share',
        sections: [
          {
            kind: 'rows',
            items: presets.map(preset => ({
              label: preset.label,
              provider: preset.params.utm_source,
              url: buildUTMUrl({
                url: row.jovieUrl,
                params: preset.params,
                context,
              }).url,
            })),
          },
        ],
      },
    ],
    actions: convertToCommonDropdownItems(actions),
    nextStep: LINKS_COPY_TRACKED_ACTION_ID,
  };
});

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

  const open = Boolean(selectedRow);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) closeInspector();
    }
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('keydown', dismiss);
      restoreOriginatingFocus();
    };
  }, [open, closeInspector, restoreOriginatingFocus]);
  const inspectorPanel = useMemo(
    () =>
      selectedRow ? (
        <EntityRail
          entityType='link'
          isOpen
          itemId={selectedRow.id}
          onClose={closeInspector}
          data={linkRail({
            row: selectedRow,
            actions: getContextMenuItems(selectedRow),
          })}
          data-testid='links-inspector'
        />
      ) : null,
    [selectedRow, closeInspector, getContextMenuItems]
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
