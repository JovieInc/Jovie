'use client';

import { RailToggleButton } from '@/components/atoms/RailToggleButton';
import { useSidebar } from '@/components/shell/SidebarContext';

interface SidebarCollapseButtonProps {
  readonly className?: string;
  /** Glyph size override, passed through to the rail toggle. */
  readonly iconClassName?: string;
  /** In-content instances opt out so a peek cannot cover the control the
   * pointer is on (the flyout would swap it for the sidebar header). */
  readonly previewTrigger?: boolean;
  readonly outlinePanel?: boolean;
}

export function SidebarCollapseButton({
  className,
  iconClassName,
  previewTrigger,
  outlinePanel = false,
}: SidebarCollapseButtonProps) {
  const { toggleSidebar, state, isPreview, open: pinned } = useSidebar();
  const isCollapsed = state === 'closed';

  return (
    <RailToggleButton
      side='left'
      controlsId='shell-left-rail'
      open={!isCollapsed}
      previewTrigger={previewTrigger}
      // Pinned open, the control collapses the rail, so it shows the rail
      // panel glyph (Pen canonical) rather than a crossed-out pin. Only the
      // floating peek offers to pin.
      iconOverride={isPreview ? 'Pin' : outlinePanel ? 'PanelLeft' : undefined}
      pinned={pinned}
      openLabel={isPreview ? 'Pin sidebar' : 'Collapse sidebar'}
      closedLabel='Expand sidebar'
      onToggle={toggleSidebar}
      className={className}
      iconClassName={iconClassName}
      dataTestId='sidebar-rail-toggle'
      iconTestId='sidebar-rail-toggle-icon'
    />
  );
}
