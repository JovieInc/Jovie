// @coverage-via apps/web/tests/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleasesView.test.tsx
import {
  type ContextMenuItemType,
  convertContextMenuItems,
} from '@/components/organisms/table';
import { buildReleaseFacesRoute } from '@/constants/routes';

export function buildShellReleaseActionMenus(
  contextMenus: ReadonlyMap<string, ContextMenuItemType[]>,
  demo: boolean,
  navigate: (path: string) => void
) {
  return new Map(
    [...contextMenus].map(([releaseId, items]) => {
      const actions = convertContextMenuItems(items);
      if (!demo) {
        actions.push({
          id: 'review-faces',
          label: 'Face Approvals',
          onClick: () => navigate(buildReleaseFacesRoute(releaseId)),
        });
      }
      return [releaseId, actions];
    })
  );
}
