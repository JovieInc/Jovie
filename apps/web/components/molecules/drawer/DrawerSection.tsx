'use client';

import { type ReactNode, useCallback, useEffect, useId, useState } from 'react';
import { cn } from '@/lib/utils';
import { CollapsibleSectionHeading } from './CollapsibleSectionHeading';
import { useDrawerSectionGroup } from './DrawerSectionGroup';
import { DrawerSectionHeading } from './DrawerSectionHeading';
import { DrawerSurfaceCard } from './DrawerSurfaceCard';

export interface DrawerSectionProps {
  /** Semantic entity-inspector order; styling remains shared and non-cardy. */
  readonly sectionKind?: 'facts' | 'links' | 'status' | 'details';
  readonly title?: string;
  readonly children: ReactNode;
  readonly actions?: ReactNode;
  readonly className?: string;
  readonly contentClassName?: string;
  readonly surface?: 'plain' | 'card';
  readonly surfaceClassName?: string;
  readonly testId?: string;
  /** Opt into disclosure. Titled sections stay visible unless explicitly grouped. */
  readonly collapsible?: boolean;
  /** Whether a collapsible section starts open. Defaults to true. */
  readonly defaultOpen?: boolean;
  /** Stable id used by DrawerSectionGroup for single-open accordion behavior. */
  readonly sectionId?: string;
  /** Delay collapsed content until it first opens; static content always mounts. */
  readonly lazyMount?: boolean;
  readonly headingTestId?: string;
}

interface DrawerSectionHeadingSlotProps {
  readonly title?: string;
  readonly isCollapsible: boolean;
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  readonly contentId: string;
  readonly testId?: string;
  readonly surface: 'plain' | 'card';
}

function DrawerSectionHeadingSlot({
  title,
  isCollapsible,
  isOpen,
  onToggle,
  contentId,
  testId,
  surface,
}: DrawerSectionHeadingSlotProps) {
  if (!title) {
    return null;
  }

  if (isCollapsible) {
    return (
      <CollapsibleSectionHeading
        isOpen={isOpen}
        onToggle={onToggle}
        aria-controls={contentId}
        data-testid={testId}
        className={cn('min-w-0 flex-1', surface === 'plain' && 'border-0 px-0')}
      >
        {title}
      </CollapsibleSectionHeading>
    );
  }

  return (
    <DrawerSectionHeading as='h3' className='min-w-0 flex-1'>
      {title}
    </DrawerSectionHeading>
  );
}

interface DrawerSectionHeaderProps {
  readonly title?: string;
  readonly heading: ReactNode;
  readonly actions?: ReactNode;
  readonly isCard: boolean;
  readonly isCollapsible: boolean;
}

function DrawerSectionHeader({
  title,
  heading,
  actions,
  isCard,
  isCollapsible,
}: DrawerSectionHeaderProps) {
  if (!title) {
    return null;
  }

  return (
    <div
      className={cn(
        'flex items-center gap-2',
        isCard && 'min-h-8 py-1.5',
        isCard && (isCollapsible ? 'pr-2.5' : 'px-2.5')
      )}
    >
      {heading}
      {actions ? <div className='shrink-0'>{actions}</div> : null}
    </div>
  );
}

interface DrawerSectionContentProps {
  readonly contentId: string;
  readonly isHidden: boolean;
  readonly shouldRenderContent: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}

function DrawerSectionContent({
  contentId,
  isHidden,
  shouldRenderContent,
  className,
  children,
}: DrawerSectionContentProps) {
  return (
    <div id={contentId} hidden={isHidden} className={className}>
      {shouldRenderContent ? children : null}
    </div>
  );
}

export function DrawerSection({
  sectionKind,
  title,
  children,
  actions,
  className,
  contentClassName,
  surface = 'plain',
  surfaceClassName,
  testId,
  collapsible,
  defaultOpen = true,
  sectionId,
  lazyMount = false,
  headingTestId,
}: DrawerSectionProps) {
  const sectionGroup = useDrawerSectionGroup();
  const isGrouped = Boolean(sectionGroup && sectionId);
  const isCollapsible = Boolean(title) && (collapsible ?? isGrouped);
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [hasOpened, setHasOpened] = useState(defaultOpen);
  const contentId = useId();
  const resolvedIsOpen = isGrouped
    ? sectionGroup?.openSectionId === sectionId
    : isOpen;
  const shouldRenderContent =
    !isCollapsible || !lazyMount || resolvedIsOpen || hasOpened;
  const handleToggle = useCallback(() => {
    if (isGrouped && sectionId) {
      sectionGroup?.toggleSection(sectionId);
      return;
    }
    setIsOpen(previous => !previous);
  }, [isGrouped, sectionGroup, sectionId]);

  useEffect(() => {
    if (resolvedIsOpen) {
      setHasOpened(true);
    }
  }, [resolvedIsOpen]);

  const heading = (
    <DrawerSectionHeadingSlot
      title={title}
      isCollapsible={isCollapsible}
      isOpen={resolvedIsOpen}
      onToggle={handleToggle}
      contentId={contentId}
      testId={headingTestId}
      surface={surface}
    />
  );
  const isContentHidden = isCollapsible && !resolvedIsOpen;

  if (surface === 'card') {
    return (
      <div
        data-right-rail-section={sectionKind}
        className={cn('space-y-2', className)}
      >
        <DrawerSurfaceCard
          variant='card'
          testId={testId}
          className={cn('overflow-hidden', surfaceClassName)}
        >
          <DrawerSectionHeader
            title={title}
            heading={heading}
            actions={actions}
            isCard
            isCollapsible={isCollapsible}
          />
          <DrawerSectionContent
            contentId={contentId}
            isHidden={isContentHidden}
            shouldRenderContent={shouldRenderContent}
            className={cn(title ? 'px-2.5 pb-2.5' : 'p-2.5', contentClassName)}
          >
            {children}
          </DrawerSectionContent>
        </DrawerSurfaceCard>
      </div>
    );
  }

  return (
    <div
      data-testid={testId}
      data-right-rail-section={sectionKind}
      className={cn('space-y-2', className)}
    >
      <DrawerSectionHeader
        title={title}
        heading={heading}
        actions={actions}
        isCard={false}
        isCollapsible={isCollapsible}
      />
      <DrawerSectionContent
        contentId={contentId}
        isHidden={isContentHidden}
        shouldRenderContent={shouldRenderContent}
        className={contentClassName}
      >
        {children}
      </DrawerSectionContent>
    </div>
  );
}
