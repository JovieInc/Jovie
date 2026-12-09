/** Electron Pen rail: inbox bell lives in DesktopTitlebar, not SidebarHeader. */
export function usesElectronPenTitlebarHeader(options: {
  readonly isDesktop: boolean;
  readonly penRail: boolean;
  readonly isRouteSidebar: boolean;
  readonly isOperatorSection: boolean;
  readonly isDemoRoute: boolean;
}): boolean {
  const { isDesktop, penRail, isRouteSidebar, isOperatorSection, isDemoRoute } =
    options;
  return (
    isDesktop &&
    penRail &&
    !isRouteSidebar &&
    !isOperatorSection &&
    !isDemoRoute
  );
}
