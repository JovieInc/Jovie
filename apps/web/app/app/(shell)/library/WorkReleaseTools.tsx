import { Dialog, DialogContent, DialogTitle, IconButton } from '@jovie/ui';
import { ExternalLink, X } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { LibraryAssetSharePanel } from '@/components/features/library-asset-share/LibraryAssetSharePanel';
import { LibraryShareDropCreator } from '@/components/features/library-share/LibraryShareDropCreator';
import { DrawerHeaderActions } from '@/components/molecules/drawer-header/DrawerHeaderActions';
import type { WorkInspectorTabId } from '@/components/molecules/inspector';
import type { ContextMenuItemType } from '@/components/organisms/table/molecules/TableContextMenu';
import { convertToCommonDropdownItems } from '@/components/organisms/table/molecules/TableContextMenu';
import type { LibraryApprovalStatus } from '@/lib/library/approval-status';
import type { LibraryAssetShareViewModel } from '@/lib/library/asset-share';
import type { LibraryPostReleaseBundle } from '@/lib/library/post-release-types';
import type { LibraryRelationshipView } from '@/lib/library/track-drawer-types';
import type { WorkLaunchSummary } from '@/lib/library/work-actions';
import { CreatorPlacementsPanel } from './CreatorPlacementsPanel';
import type { LibraryReleaseAsset } from './library-data';
import type { ReleaseFileAction } from './library-entity-actions';
import type { useLibraryVisibility } from './useLibraryVisibility';
export type LibraryPreviewToggle = (
  asset: LibraryReleaseAsset,
  event?: MouseEvent<HTMLElement>
) => void;
export type LibraryContextMenuBuilder = (
  asset: LibraryReleaseAsset
) => ContextMenuItemType[];
export type InspectorSelection = {
  objectId: string | null;
  tab: WorkInspectorTabId;
  action?: ReleaseFileAction | 'files' | 'reset';
};

export interface AssetDrawerProps {
  readonly selection: InspectorSelection;
  readonly setSelection: (next: InspectorSelection) => void;
  readonly asset: LibraryReleaseAsset | null;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly activePreviewId: string | null;
  readonly playingPreviewId: string | null;
  readonly onTogglePreview: LibraryPreviewToggle;
  readonly onAudioUploaded: (assetId: string, previewUrl: string) => void;
  readonly onArtworkUploaded: (assetId: string, artworkUrl: string) => void;
  readonly getContextMenuItems: LibraryContextMenuBuilder;
  readonly profileId: string | null;
  readonly approvalSavingIds: ReadonlySet<string>;
  readonly artistHandle: string | null;
  readonly shareCandidates: readonly LibraryReleaseAsset[];
  readonly workLaunches: readonly WorkLaunchSummary[];
  readonly merchProducts: readonly {
    readonly id: string;
    readonly title: string;
  }[];
  readonly relationships: readonly LibraryRelationshipView[];
  readonly postReleaseBundle: LibraryPostReleaseBundle;
  readonly onApprovalStatusChange: (
    asset: LibraryReleaseAsset,
    approvalStatus: LibraryApprovalStatus
  ) => Promise<void>;
  readonly savingVisibility: ReadonlySet<string>;
  readonly onVisibilityChange: ReturnType<
    typeof useLibraryVisibility
  >['changeVisibility'];
  readonly onShareChange: (
    assetId: string,
    share: LibraryAssetShareViewModel
  ) => void;
}

export function WorkReleaseTools({
  drawer,
  current,
  activeTab,
  filePanel,
  documentsPanel,
  isAttaching,
  clearAttachRequest,
}: Readonly<{
  drawer: AssetDrawerProps;
  current: LibraryReleaseAsset;
  activeTab: WorkInspectorTabId;
  filePanel: ReactNode;
  documentsPanel: ReactNode;
  isAttaching: boolean;
  clearAttachRequest: () => void;
}>) {
  const {
    selection,
    setSelection,
    open,
    artistHandle,
    profileId,
    savingVisibility,
    onVisibilityChange,
    onShareChange,
    shareCandidates,
  } = drawer;
  const selected = selection.objectId === current.id;
  const closedTabIndex = open ? undefined : -1;
  const tools = {
    documents: 'Documents',
    'new-document': 'New Document',
    'import-thematic': 'Import Thematic CSV',
    'view-files': 'Files',
  } satisfies Record<ReleaseFileAction, string>;
  const action = selected ? selection.action : undefined;
  const showTool =
    action && action !== 'reset' && action !== 'files' ? tools[action] : null;

  const privateShareOpen = action === 'files';
  const handlePrivateShareOpenChange = (next: boolean) =>
    setSelection({
      objectId: current.id,
      tab: activeTab,
      action: next ? 'files' : undefined,
    });
  return (
    <>
      {' '}
      {open && selected && selection.action === 'reset' && (
        <LibraryAssetSharePanel
          key={current.id}
          asset={current}
          profileId={profileId}
          artistHandle={artistHandle}
          disabled={!open}
          initialShare={current.share}
          access={{
            reset: {
              open: open && selected && selection.action === 'reset',
              onOpenChange: next =>
                setSelection({
                  objectId: current.id,
                  tab: activeTab,
                  action: next ? 'reset' : undefined,
                }),
            },
            disabled: !profileId || savingVisibility.has(current.id),
            onValueChange: value => void onVisibilityChange(current, value),
          }}
          onShareChange={onShareChange}
          onSharePrivately={() => handlePrivateShareOpenChange(true)}
        />
      )}
      <Dialog
        open={open && Boolean(privateShareOpen || showTool || isAttaching)}
        onOpenChange={next => {
          if (!next) {
            if (showTool) handlePrivateShareOpenChange(false);
            clearAttachRequest();
            if (privateShareOpen) handlePrivateShareOpenChange(false);
          }
        }}
      >
        <DialogContent>
          <div className='max-h-144 overflow-y-auto'>
            <DialogTitle>
              {privateShareOpen ? 'Share Files' : (showTool ?? 'Files')}
            </DialogTitle>
            {privateShareOpen ? (
              <LibraryShareDropCreator
                key={current.id}
                open
                onOpenChange={handlePrivateShareOpenChange}
                releaseIds={[current.id]}
                candidateAssets={shareCandidates.map(item => ({
                  id: item.id,
                  title: item.title,
                }))}
                defaultTitle={`${current.title} files`}
              />
            ) : showTool === 'Documents' || showTool === 'New Document' ? (
              documentsPanel
            ) : showTool === 'Import Thematic CSV' ? (
              <CreatorPlacementsPanel
                profileId={profileId}
                releaseId={current.id}
                disabled={!open}
                closedTabIndex={closedTabIndex}
              />
            ) : showTool === 'Files' || isAttaching ? (
              filePanel
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
// A release can open a public smart link instead of an in-app view.
export function workPrimaryActionLabel(
  asset: Pick<LibraryReleaseAsset, 'primaryActionHref'>
): string {
  const href = asset.primaryActionHref;
  if (!href) return 'View Public Page';
  return href.startsWith('/app') ? 'Open Full View' : 'Open Original';
}

export function WorkDrawerHeader({
  current,
  isTake,
  drawer,
}: Readonly<{
  current: LibraryReleaseAsset;
  isTake: boolean;
  drawer: AssetDrawerProps;
}>) {
  const { getContextMenuItems, onClose } = drawer;
  return (
    <div className='flex items-center gap-0.5'>
      <DrawerHeaderActions
        primaryActions={[
          {
            id: 'open-full-view',
            label:
              isTake && current.primaryActionLabel
                ? current.primaryActionLabel
                : workPrimaryActionLabel(current),
            icon: ExternalLink,
            href: current.primaryActionHref ?? current.smartLinkPath,
          },
        ]}
        menuItems={convertToCommonDropdownItems(getContextMenuItems(current))}
        searchable
        searchPlaceholder='Search actions'
        searchMode='recursive'
      />
      <IconButton
        variant='ghost'
        size='sm'
        ariaLabel='Close'
        onClick={onClose}
        className='lg:hidden'
        data-testid='drawer-header-close'
      >
        <X aria-hidden='true' />
      </IconButton>
    </div>
  );
}
