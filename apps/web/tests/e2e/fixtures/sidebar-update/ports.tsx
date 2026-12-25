import type { ReactNode } from 'react';
import { DesktopTitlebar } from '@/components/organisms/DesktopTitlebar';
export const usePathname = () => '/app/people';
export const useOptionalDashboardData = () => null;
export const useShellSidebarOverride = () => null;
export const SidebarInboxLink = () => null;
export const useDesktopNavigation = () => ({});
export const useDesktopBuildIdentity = () => undefined;
export const observeDesktopFullScreen = () => undefined;
export const useIsElectronRuntime = () =>
  document.documentElement.dataset.desktopRuntime === 'electron';
export const useDesktopUpdate = () => ({
  available: useIsElectronRuntime(),
  downloaded: useIsElectronRuntime(),
});
export const useVersionMonitor = () => ({ hasMismatch: true });
export const env = {};
export const DesktopUpdateProvider = ({ children }: { children: ReactNode }) =>
  children;
export const DesktopTitlebarSlot = () =>
  useIsElectronRuntime() ? <DesktopTitlebar /> : null;
export const onDesktopToggleSidebar = () => undefined;
export const useDesktopUpdateContext = () => ({
  state: { state: useIsElectronRuntime() ? 'ready' : 'unsupported' },
});
