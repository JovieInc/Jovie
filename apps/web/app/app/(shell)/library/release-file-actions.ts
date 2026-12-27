import {
  FileCheck2,
  FilePlus,
  FileSpreadsheet,
  Files,
  FolderOpen,
  type LucideIcon,
} from 'lucide-react';
import type {
  BuildLibraryEntityActionsOptions,
  LibraryEntityAction,
} from './library-entity-actions';
export type ReleaseFileAction =
  | 'documents'
  | 'new-document'
  | 'import-thematic'
  | 'view-files';

export function addFiles(
  actions: LibraryEntityAction[],
  asset: BuildLibraryEntityActionsOptions['asset'],
  profileId: string | null,
  onReleaseFileAction: BuildLibraryEntityActionsOptions['onReleaseFileAction']
) {
  if (onReleaseFileAction && (asset.itemKind ?? 'release') === 'release') {
    const entries: readonly [ReleaseFileAction, string, LucideIcon][] = [
      ['documents', 'Documents', FileCheck2],
      ['new-document', 'New Document', FilePlus],
      ['import-thematic', 'Import Thematic CSV', FileSpreadsheet],
      ['view-files', 'Files', Files],
    ];
    actions.push({
      id: 'files-documents',
      label: 'Files & Documents',
      icon: FolderOpen,
      authority: 'none',
      disabled: false,
      destructive: false,
      children: entries.map(([id, label, icon]) => ({
        id,
        label,
        icon,
        authority: id === 'view-files' ? 'none' : 'profile-owner',
        disabled: id !== 'view-files' && !profileId,
        destructive: false,
        onExecute: () => onReleaseFileAction(id),
      })),
    });
  }
}
