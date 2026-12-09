import {
  resolveShellSidebarCanonicalNavigation,
  resolveShellSidebarFollowUpNavigation,
} from '@/lib/app-shell/sidebar-ia';

/** OV desktop sidebar landmark links (mirrored shell IA, JOV-16959). */
export const OV_SHELL_SIDEBAR_LINKS = [
  ...resolveShellSidebarCanonicalNavigation('ov'),
  ...resolveShellSidebarFollowUpNavigation('ov'),
] as const;
