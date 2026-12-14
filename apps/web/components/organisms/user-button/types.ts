import type { SidebarDockStatus } from '@/components/shell/SidebarDock';
import type { SidebarFooterAccountStatus } from '@/components/shell/SidebarOPresence';
import type { Artist } from '@/types/db';

export interface UserButtonProps {
  readonly calm?: boolean;
  readonly canSwitchWorkspaces?: boolean;
  readonly dockStatus?: SidebarDockStatus;
  readonly footerStatus?: SidebarFooterAccountStatus;
  readonly artist?: Artist | null;
  readonly profileHref?: string;
  readonly settingsHref?: string;
  readonly showUserInfo?: boolean;
  readonly trigger?: React.ReactNode;
}

export interface UserDisplayInfo {
  userImageUrl: string | undefined;
  displayName: string;
  userInitials: string;
  contactEmail: string | undefined;
  formattedUsername: string | null;
  profileUrl: string;
  settingsUrl: string;
}
