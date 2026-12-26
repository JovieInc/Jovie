'use client';

import {
  CommonDropdown,
  type CommonDropdownItem,
  PlainButton,
} from '@jovie/ui';
import { Copy, Mail } from 'lucide-react';
import {
  cloneElement,
  isValidElement,
  type MouseEvent,
  type MouseEventHandler,
  type ReactElement,
  type ReactNode,
  useCallback,
  useMemo,
  useState,
} from 'react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { toast } from '@/components/feedback';
import { ProfileDrawerShell } from '@/features/profile/ProfileDrawerShell';
import { PROFILE_DRAWER_MENU_ITEM_CLASS } from '@/features/profile/profile-drawer-classes';
import { useBreakpointDown } from '@/hooks/useBreakpoint';
import {
  launchPublicShareDestination,
  PUBLIC_SHARE_DESTINATIONS,
} from '@/lib/share/destinations';
import type { PublicShareDestination, ShareContext } from '@/lib/share/types';
export const PUBLIC_SHARE_MENU_ICON_CLASS = 'size-5 text-secondary-token';

function renderDestinationIcon(icon: string) {
  switch (icon) {
    case 'copy':
      return <Copy className={PUBLIC_SHARE_MENU_ICON_CLASS} />;
    case 'mail':
      return <Mail className={PUBLIC_SHARE_MENU_ICON_CLASS} />;
    case 'instagram':
      return (
        <SocialIcon
          platform='instagram'
          className={PUBLIC_SHARE_MENU_ICON_CLASS}
        />
      );
    case 'x':
      return (
        <SocialIcon platform='x' className={PUBLIC_SHARE_MENU_ICON_CLASS} />
      );
    case 'threads':
      return (
        <SocialIcon
          platform='threads'
          className={PUBLIC_SHARE_MENU_ICON_CLASS}
        />
      );
    default:
      return <Copy className={PUBLIC_SHARE_MENU_ICON_CLASS} />;
  }
}

interface PublicShareActionListProps {
  readonly context: ShareContext;
  readonly onActionComplete?: () => void;
}

export function PublicShareActionList({
  context,
  onActionComplete,
}: PublicShareActionListProps) {
  const [helperText, setHelperText] = useState<string | null>(null);

  const handleAction = useCallback(
    async (destination: PublicShareDestination) => {
      const result = await launchPublicShareDestination(
        destination.id,
        context
      );

      if (result.status === 'success') {
        setHelperText(null);
        if (destination.id === 'copy_link') {
          toast.success('Link copied');
        }
        onActionComplete?.();
        return;
      }

      if (result.status === 'cancelled') {
        return;
      }

      if (result.status === 'fallback') {
        setHelperText(result.helperText ?? null);
        toast.message(destination.label, {
          description: result.helperText,
        });
        return;
      }

      setHelperText(result.helperText ?? 'Share failed. Please try again.');
      toast.error('Share failed', {
        description: result.helperText,
      });
    },
    [context, onActionComplete]
  );

  return (
    <div className='space-y-3'>
      <div className='flex flex-col'>
        {PUBLIC_SHARE_DESTINATIONS.map(destination => (
          <PlainButton
            key={destination.id}
            type='button'
            className={PROFILE_DRAWER_MENU_ITEM_CLASS}
            onClick={() => {
              handleAction(destination);
            }}
          >
            {renderDestinationIcon(destination.icon)}
            {destination.label}
          </PlainButton>
        ))}
      </div>

      {helperText ? (
        <p className='text-xs leading-[1.45] text-on-media/45'>{helperText}</p>
      ) : null}
    </div>
  );
}

interface PublicShareMenuProps {
  readonly context: ShareContext;
  readonly trigger?: ReactNode;
  readonly triggerVariant?: 'pill' | 'text';
  readonly title?: string;
  readonly align?: 'start' | 'center' | 'end';
}

export function PublicShareMenu({
  context,
  trigger,
  triggerVariant = 'pill',
  title = 'Share',
  align = 'end',
}: PublicShareMenuProps) {
  const isMobile = useBreakpointDown('md');
  const [open, setOpen] = useState(false);
  const [helperText, setHelperText] = useState<string | null>(null);

  const handleDesktopAction = useCallback(
    async (destination: PublicShareDestination) => {
      const result = await launchPublicShareDestination(
        destination.id,
        context
      );

      if (result.status === 'success') {
        setHelperText(null);
        if (destination.id === 'copy_link') {
          toast.success('Link copied');
        }
        setOpen(false);
        return;
      }

      if (result.status === 'cancelled') {
        return;
      }

      setHelperText(result.helperText ?? null);
      if (result.status === 'fallback') {
        toast.message(destination.label, {
          description: result.helperText,
        });
        return;
      }

      toast.error('Share failed', {
        description: result.helperText,
      });
    },
    [context]
  );

  const desktopItems = useMemo<CommonDropdownItem[]>(
    () => [
      ...PUBLIC_SHARE_DESTINATIONS.map(
        (destination): CommonDropdownItem => ({
          type: 'action',
          id: `public-share-${destination.id}`,
          label: destination.label,
          icon: renderDestinationIcon(destination.icon),
          onClick: () => {
            handleDesktopAction(destination);
          },
        })
      ),
      ...(helperText
        ? [
            {
              type: 'separator' as const,
              id: 'public-share-separator',
            },
            {
              type: 'label' as const,
              id: 'public-share-helper',
              label: helperText,
            },
          ]
        : []),
    ],
    [handleDesktopAction, helperText]
  );

  const defaultTrigger =
    triggerVariant === 'text' ? (
      <PlainButton
        type='button'
        className='text-sm font-medium text-tertiary-token transition-colors duration-slow hover:text-primary-token'
      >
        {title}
      </PlainButton>
    ) : (
      <PlainButton
        type='button'
        className='inline-flex items-center gap-2 rounded-full border border-subtle bg-surface-0 px-3 py-1.5 text-app font-medium text-secondary-token transition-colors duration-subtle hover:text-primary-token'
      >
        {title}
      </PlainButton>
    );
  const resolvedTrigger = trigger ?? defaultTrigger;

  const mobileTrigger = useMemo(() => {
    if (!isValidElement(resolvedTrigger)) {
      return (
        <PlainButton
          type='button'
          onClick={() => setOpen(true)}
          aria-label={title}
        >
          {resolvedTrigger}
        </PlainButton>
      );
    }

    const element = resolvedTrigger as ReactElement<{
      readonly onClick?: MouseEventHandler<HTMLElement>;
      readonly 'aria-label'?: string;
    }>;

    return cloneElement(element, {
      onClick: (event: MouseEvent<HTMLElement>) => {
        element.props.onClick?.(event);
        if (!event.defaultPrevented) {
          setOpen(true);
        }
      },
      'aria-label': element.props['aria-label'] ?? title,
    });
  }, [resolvedTrigger, title]);

  if (isMobile) {
    return (
      <>
        {mobileTrigger}
        <ProfileDrawerShell
          open={open}
          onOpenChange={setOpen}
          title={title}
          subtitle='Share this page'
        >
          <PublicShareActionList
            context={context}
            onActionComplete={() => setOpen(false)}
          />
        </ProfileDrawerShell>
      </>
    );
  }

  return (
    <CommonDropdown
      variant='dropdown'
      items={desktopItems}
      trigger={resolvedTrigger}
      align={align}
      open={open}
      onOpenChange={setOpen}
    />
  );
}
