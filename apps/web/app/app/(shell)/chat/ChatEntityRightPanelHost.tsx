'use client';

import { PlainButton } from '@jovie/ui';
import { QueryClientContext } from '@tanstack/react-query';
import {
  Calendar,
  CheckSquare,
  Copy,
  ExternalLink,
  Layers,
  Link as LinkIcon,
  Music2,
  UserRound,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { usePreviewPanelState } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { ProviderIcon } from '@/components/atoms/ProviderIcon';
import { ReleaseTaskChecklist } from '@/components/features/dashboard/release-tasks/ReleaseTaskChecklist';
import { CompactReleasePlanUpgradeCard } from '@/components/features/dashboard/tasks/TasksUpgradeInterstitial';
import { formatLongDate as formatLongReleaseDate } from '@/components/jovie/components/entity-mappers';
import {
  DrawerSection,
  EntityHeader,
  EntityHeaderThumbnail,
  EntitySidebarShell,
} from '@/components/molecules/drawer';
import { DrawerHeaderActions } from '@/components/molecules/drawer-header/DrawerHeaderActions';
import { VisitorNotice } from '@/components/molecules/VisitorNotice';
import type { EntityCardModel } from '@/components/organisms/entity-card';
import {
  chatReleaseContextToEntityCard,
  chatTourDateContextToEntityCard,
  EntityCard,
} from '@/components/organisms/entity-card';
import {
  type ContextMenuItemType,
  convertToCommonDropdownItems,
  TableContextMenu,
} from '@/components/organisms/table';
import { ErrorBoundary } from '@/components/providers/ErrorBoundary';
import { buildReleaseTasksRoute } from '@/constants/routes';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import {
  type ProfileContextFacts,
  profileContextMeta,
  resolveChatRailContextLabel,
} from '@/lib/chat/context-label';
import type { ProviderKey, ReleaseViewModel } from '@/lib/discography/types';
import { visitorReleasePath } from '@/lib/profile/visitor-link';
import { usePlanGate } from '@/lib/queries';
import { prefetchChatEntityPanelData } from '@/lib/queries/prefetch-dashboard';
import { useContactsQuery } from '@/lib/queries/useContactsQuery';
import { type EventRecord, useEventsQuery } from '@/lib/queries/useEventsQuery';
import { useReleaseEntityQuery } from '@/lib/queries/useReleaseEntityQuery';
import { cn } from '@/lib/utils';
import { capitalizeFirst } from '@/lib/utils/string-utils';
import type { DashboardContact } from '@/types/contacts';
import {
  type ChatEntityTarget,
  type ChatRailContextKind,
  type ChatRailContextTarget,
  useChatEntityPanel,
} from './ChatEntityPanelContext';

const ProfileContactSidebar = dynamic(
  () =>
    import('@/features/dashboard/organisms/profile-contact-sidebar').then(
      mod => ({ default: mod.ProfileContactSidebar })
    ),
  { ssr: false }
);

interface ChatEntityRightPanelHostProps {
  readonly enablePreviewPanel: boolean;
  readonly enableChatEntityPanels?: boolean;
  readonly profileId?: string | null;
  readonly profileSpotifyArtistId?: string | null;
  readonly profileContext?: ChatProfileContextSummary | null;
  readonly threadTitle?: string | null;
}

export interface ChatProfileContextSummary extends ProfileContextFacts {
  readonly id: string;
  readonly displayName?: string | null;
  readonly username?: string | null;
  readonly avatarUrl?: string | null;
  readonly hasMusicLinks?: boolean | null;
  readonly hasSocialLinks?: boolean | null;
}

const CHAT_ENTITY_RIGHT_PANEL_SHELL_CLASSNAME =
  'system-b-chat-entity-right-panel-shell';

function formatReleaseDate(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function releaseTypeLabel(type: ReleaseViewModel['releaseType']): string {
  if (type === 'ep') return 'EP';
  if (type === 'music_video') return 'Music Video';
  return type
    .replaceAll('_', ' ')
    .replaceAll(/\b\w/g, letter => letter.toUpperCase());
}

function contextKindLabel(kind: ChatRailContextKind): string {
  if (kind === 'tour-date') return 'Tour Date';
  return kind
    .replaceAll('-', ' ')
    .replaceAll(/\b\w/g, letter => letter.toUpperCase());
}

function ChatRailContextIcon({
  kind,
}: Readonly<{ kind: ChatRailContextKind }>) {
  if (kind === 'profile') return <UserRound className='h-3.5 w-3.5' />;
  if (kind === 'release') return <Layers className='h-3.5 w-3.5' />;
  if (kind === 'event' || kind === 'tour-date') {
    return <Calendar className='h-3.5 w-3.5' />;
  }
  return <Music2 className='h-3.5 w-3.5' />;
}

// Keep title and metadata on separate lines within the editorial card.
function ChatContextCardCopy({
  title,
  meta,
}: Readonly<{ title: string; meta: string }>) {
  return (
    <div className='system-b-chat-entity-context-copy'>
      <span className='system-b-chat-entity-context-title block'>{title}</span>
      <span className='system-b-chat-entity-context-meta block'>{meta}</span>
    </div>
  );
}

function ChatContextControl({
  children,
  className,
  label,
  onClick,
}: Readonly<{
  children: ReactNode;
  className: string;
  label?: string;
  onClick: () => void;
}>) {
  return (
    <PlainButton className={className} aria-label={label} onClick={onClick}>
      {children}
    </PlainButton>
  );
}

function ChatContextDismissControl({
  label,
  focusKey,
  onDismiss,
  className,
}: Readonly<{
  label: string;
  focusKey: string;
  onDismiss: (focusKey: string) => void;
  className?: string;
}>) {
  return (
    <ChatContextControl
      label={label}
      onClick={() => onDismiss(focusKey)}
      className={cn(
        'system-b-chat-entity-context-dismiss relative inline-flex size-9 items-center justify-center rounded-full text-tertiary-token hover:bg-interactive-hover hover:text-primary-token before:absolute before:-inset-1',
        className
      )}
    >
      <X aria-hidden='true' className='h-3.5 w-3.5' />
    </ChatContextControl>
  );
}

function ChatProfileContextCard({
  profile,
  target,
  onDismiss,
  onOpenProfilePreview,
}: Readonly<{
  profile: ChatProfileContextSummary | null | undefined;
  target: ChatRailContextTarget;
  onDismiss: (focusKey: string) => void;
  onOpenProfilePreview: () => void;
}>) {
  const title =
    profile?.displayName?.trim() ||
    profile?.username?.trim() ||
    resolveChatRailContextLabel('profile', target.label);
  const meta = profileContextMeta(
    profile,
    profile?.hasMusicLinks ? 'Music Connected' : 'Profile Context'
  );

  return (
    <div
      data-testid='chat-rail-context-card'
      data-context-kind='profile'
      className='system-b-chat-entity-context-card group flex w-full items-stretch'
    >
      <ChatContextControl
        className='flex min-w-0 flex-1 items-center text-left'
        onClick={onOpenProfilePreview}
      >
        <EntityHeaderThumbnail
          variant='person'
          name={title}
          src={profile?.avatarUrl}
          size={36}
          alt=''
        />
        <ChatContextCardCopy title={title} meta={meta} />
      </ChatContextControl>
      <ChatContextDismissControl
        label='Dismiss Profile Context'
        focusKey={target.focusKey}
        onDismiss={onDismiss}
      />
    </div>
  );
}

function ChatRailEntityCard({
  model,
  contextKind,
  focusKey,
  onDismiss,
  contextMenuItems,
  dismissLabel,
}: Readonly<{
  model: EntityCardModel;
  contextKind: ChatRailContextKind;
  focusKey: string;
  onDismiss: (focusKey: string) => void;
  contextMenuItems?: ContextMenuItemType[];
  dismissLabel: string;
}>) {
  const card = (
    <div
      className='group relative'
      data-testid='chat-rail-context-card'
      data-context-kind={contextKind}
    >
      <EntityCard
        model={model}
        treatment='compact'
        className='w-full'
        dataTestId={`chat-rail-entity-card-${contextKind}`}
      />
      <ChatContextDismissControl
        label={dismissLabel}
        focusKey={focusKey}
        onDismiss={onDismiss}
        className='absolute right-2 top-2 z-10'
      />
    </div>
  );

  if (contextMenuItems && contextMenuItems.length > 0) {
    return <TableContextMenu items={contextMenuItems}>{card}</TableContextMenu>;
  }

  return card;
}

function ChatEntityContextCard({
  target,
  onDismiss,
  onOpenProfilePreview,
  profileSpotifyArtistId,
}: Readonly<{
  target: ChatRailContextTarget;
  onDismiss: (focusKey: string) => void;
  onOpenProfilePreview: () => void;
  profileSpotifyArtistId?: string | null;
}>) {
  const title = resolveChatRailContextLabel(target.kind, target.label);
  const opensProfilePreview =
    target.kind === 'artist' &&
    Boolean(profileSpotifyArtistId) &&
    target.id === profileSpotifyArtistId;

  const dismissLabel = `Dismiss ${contextKindLabel(target.kind)} context`;

  const content = (
    <>
      <div className='system-b-chat-entity-context-icon'>
        <ChatRailContextIcon kind={target.kind} />
      </div>
      <ChatContextCardCopy
        title={title}
        meta={`${contextKindLabel(target.kind)} Context`}
      />
    </>
  );

  return (
    <div
      data-testid='chat-rail-context-card'
      data-context-kind={target.kind}
      className={cn(
        'system-b-chat-entity-context-card group',
        opensProfilePreview && 'flex w-full items-stretch'
      )}
    >
      {opensProfilePreview ? (
        <ChatContextControl
          className='flex min-w-0 flex-1 items-center text-left'
          onClick={onOpenProfilePreview}
        >
          {content}
        </ChatContextControl>
      ) : (
        content
      )}
      <ChatContextDismissControl
        label={dismissLabel}
        focusKey={target.focusKey}
        onDismiss={onDismiss}
      />
    </div>
  );
}

function buildChatContextMenuItems({
  title,
  href,
  onDismiss,
}: Readonly<{
  title: string;
  href?: string | null;
  onDismiss?: () => void;
}>): ContextMenuItemType[] {
  const items: ContextMenuItemType[] = [];

  if (href) {
    items.push({
      id: 'open-smart-link',
      label: 'Open Smart Link',
      icon: <ExternalLink className='h-3.5 w-3.5' />,
      onClick: () => {
        globalThis.open(href, '_blank', 'noopener,noreferrer');
      },
    });
  }

  items.push({
    id: 'copy-title',
    label: 'Copy Title',
    icon: <Copy className='h-3.5 w-3.5' />,
    onClick: () => {
      void globalThis.navigator?.clipboard?.writeText(title);
    },
  });

  if (onDismiss) {
    items.push(
      { type: 'separator' },
      {
        id: 'dismiss',
        label: 'Dismiss Context',
        icon: <X className='h-3.5 w-3.5' />,
        onClick: onDismiss,
      }
    );
  }

  return items;
}

function ChatReleaseContextCard({
  target,
  profileId,
  onDismiss,
}: Readonly<{
  target: ChatRailContextTarget;
  profileId: string;
  onDismiss: (focusKey: string) => void;
}>) {
  const { data: release = null, isLoading } = useReleaseEntityQuery(
    profileId,
    target.id
  );
  const title =
    release?.title ?? resolveChatRailContextLabel('release', target.label);
  const model = chatReleaseContextToEntityCard(
    release
      ? {
          id: release.id,
          title: release.title,
          artworkUrl: release.artworkUrl,
          releaseType: release.releaseType,
        }
      : null,
    { fallbackTitle: title, loading: isLoading }
  );

  return (
    <ChatRailEntityCard
      model={model}
      contextKind='release'
      focusKey={target.focusKey}
      onDismiss={onDismiss}
      dismissLabel='Dismiss Release Context'
      contextMenuItems={buildChatContextMenuItems({
        title,
        href: visitorReleasePath(release),
        onDismiss: () => onDismiss(target.focusKey),
      })}
    />
  );
}

function ChatTourDateContextCard({
  target,
  profileId,
  onDismiss,
}: Readonly<{
  target: ChatRailContextTarget;
  profileId: string;
  onDismiss: (focusKey: string) => void;
}>) {
  const { data, isLoading } = useEventsQuery(profileId);
  const event: EventRecord | null =
    (data ?? []).find(entry => entry.id === target.id) ?? null;
  const title =
    event?.title ?? resolveChatRailContextLabel('tour-date', target.label);
  const model = chatTourDateContextToEntityCard(
    event
      ? {
          id: event.id,
          title: event.title,
          venueName: event.venue,
          city: event.city,
          startDate: event.eventDate,
        }
      : null,
    { fallbackTitle: title, loading: isLoading }
  );

  return (
    <ChatRailEntityCard
      model={model}
      contextKind='tour-date'
      focusKey={target.focusKey}
      onDismiss={onDismiss}
      dismissLabel='Dismiss Tour Date Context'
    />
  );
}

function ChatRailContextCards({
  targets,
  profileContext,
  profileId,
  profileSpotifyArtistId,
  onDismiss,
  onOpenProfilePreview,
}: Readonly<{
  targets: readonly ChatRailContextTarget[];
  profileContext?: ChatProfileContextSummary | null;
  profileId?: string | null;
  profileSpotifyArtistId?: string | null;
  onDismiss: (focusKey: string) => void;
  onOpenProfilePreview: () => void;
}>) {
  if (targets.length === 0) {
    return null;
  }

  return (
    <div className='shrink-0 px-2 py-2' data-testid='chat-rail-context-cards'>
      <div className='space-y-1' data-rail-context-occupied='true'>
        {targets.map(target =>
          target.kind === 'profile' ? (
            <ChatProfileContextCard
              key={target.focusKey}
              profile={profileContext}
              target={target}
              onDismiss={onDismiss}
              onOpenProfilePreview={onOpenProfilePreview}
            />
          ) : target.kind === 'release' && profileId ? (
            <ChatReleaseContextCard
              key={target.focusKey}
              target={target}
              profileId={profileId}
              onDismiss={onDismiss}
            />
          ) : (target.kind === 'tour-date' || target.kind === 'event') &&
            profileId ? (
            <ChatTourDateContextCard
              key={target.focusKey}
              target={target}
              profileId={profileId}
              onDismiss={onDismiss}
            />
          ) : (
            <ChatEntityContextCard
              key={target.focusKey}
              target={target}
              onDismiss={onDismiss}
              onOpenProfilePreview={onOpenProfilePreview}
              profileSpotifyArtistId={profileSpotifyArtistId}
            />
          )
        )}
      </div>
    </div>
  );
}

function ChatEntityLoading({ message }: Readonly<{ message: string }>) {
  return (
    <DrawerSection
      sectionKind='facts'
      title='Details'
      collapsible={false}
      surface='plain'
    >
      <div role='status'>
        <span className='sr-only'>{message}</span>
        <div
          className='h-4 w-28 rounded skeleton motion-reduce:animate-none'
          aria-hidden='true'
        />
      </div>
    </DrawerSection>
  );
}

function ChatEntityUnavailable({
  entity,
  isError,
  isOffline,
}: Readonly<{
  entity: string;
  isError: boolean;
  isOffline: boolean;
}>) {
  return (
    <DrawerSection
      sectionKind='details'
      title='Details'
      collapsible={false}
      surface='plain'
    >
      <div role='status'>
        {isOffline
          ? 'You’re offline. Details will load when you reconnect.'
          : isError
            ? `Couldn’t load this ${entity}.`
            : `No ${entity} found for this profile.`}
      </div>
    </DrawerSection>
  );
}

function ChatReleaseEntityPanel({
  release,
  label,
  loading,
  isError,
  isOffline,
  threadTitle,
  onClose,
}: Readonly<{
  release: ReleaseViewModel | null;
  label?: string | null;
  loading: boolean;
  isError: boolean;
  isOffline: boolean;
  threadTitle?: string | null;
  onClose: () => void;
}>) {
  const router = useRouter();
  const { canAccessTasksWorkspace, isLoading: isTasksWorkspaceGateLoading } =
    usePlanGate();
  const [showTasksUpgrade, setShowTasksUpgrade] = useState(true);
  const releaseDate = formatLongReleaseDate(release?.releaseDate);
  const visibleProviders = release?.providers.filter(provider => provider.url);
  const hasMedia =
    Boolean(release?.previewUrl) || Boolean(visibleProviders?.length);
  const shouldShowReleaseTasksSection =
    isTasksWorkspaceGateLoading || canAccessTasksWorkspace || showTasksUpgrade;
  const panelTitle = release?.title ?? label ?? 'Release';
  const smartLinkPath = visitorReleasePath(release);
  const contextMenuItems = useMemo<ContextMenuItemType[]>(
    () => buildChatContextMenuItems({ title: panelTitle, href: smartLinkPath }),
    [panelTitle, smartLinkPath]
  );
  const railActionItems = useMemo(
    () => convertToCommonDropdownItems(contextMenuItems),
    [contextMenuItems]
  );

  useEffect(() => {
    setShowTasksUpgrade(true);
  }, [release?.id]);

  return (
    <TableContextMenu items={contextMenuItems}>
      <EntitySidebarShell
        isOpen
        ariaLabel='Release details'
        scrollStrategy='shell'
        workspaceSurface='raised'
        contextMenuItems={railActionItems}
        headerMode='minimal'
        hideMinimalHeaderBar
        data-testid='chat-release-entity-panel'
        onKeyDown={event => {
          if (event.key === 'Escape') onClose();
        }}
        entityHeader={
          <EntityHeader
            thumbnail={
              <EntityHeaderThumbnail
                variant='artwork'
                src={release?.artworkUrl}
                name={panelTitle}
                size={40}
              />
            }
            eyebrow='Release'
            title={panelTitle}
            meta={
              <>
                {release ? (
                  <span className='system-b-chat-entity-meta-pill'>
                    {releaseTypeLabel(release.releaseType)}
                  </span>
                ) : null}
                {releaseDate ? (
                  <span className='system-b-chat-entity-meta-pill'>
                    {releaseDate}
                  </span>
                ) : null}
                {release ? (
                  <span className='system-b-chat-entity-meta-pill'>
                    {capitalizeFirst(release.status)}
                  </span>
                ) : null}
              </>
            }
            stableLayout
            titleLineClamp={1}
            reserveMetaSlot
            actions={
              <DrawerHeaderActions
                primaryActions={[]}
                menuItems={railActionItems}
                onClose={onClose}
              />
            }
            bodyClassName='pr-8'
          />
        }
      >
        {loading ? (
          <ChatEntityLoading message='Loading release…' />
        ) : release ? (
          <>
            <DrawerSection
              sectionKind='facts'
              title='Details'
              collapsible={false}
              surface='plain'
            >
              <div className='flex flex-wrap gap-1'>
                <Link
                  href={buildReleaseTasksRoute(release.id)}
                  className='system-b-chat-entity-action-link'
                >
                  <CheckSquare className='h-3.5 w-3.5 text-tertiary-token' />{' '}
                  Tasks
                </Link>
                {release.visitorBlocker ? (
                  <VisitorNotice blocker={release.visitorBlocker} />
                ) : smartLinkPath ? (
                  <Link
                    href={smartLinkPath}
                    className='system-b-chat-entity-action-link'
                  >
                    <ExternalLink className='h-3.5 w-3.5 text-tertiary-token' />{' '}
                    Open
                  </Link>
                ) : null}
              </div>
            </DrawerSection>
            {hasMedia ? (
              <DrawerSection
                sectionKind='links'
                title='Links & media'
                collapsible={false}
                surface='plain'
              >
                <div className='space-y-3'>
                  {release.previewUrl ? (
                    <div className='system-b-chat-entity-audio-card'>
                      <div className='system-b-chat-entity-audio-label'>
                        <Music2 className='h-3.5 w-3.5 text-tertiary-token' />{' '}
                        Preview
                      </div>
                      <audio
                        aria-label={`Preview of ${panelTitle}`}
                        controls
                        src={release.previewUrl}
                        className='h-8 w-full'
                      >
                        <track kind='captions' />
                      </audio>
                    </div>
                  ) : null}
                  {visibleProviders?.length ? (
                    <div className='space-y-1'>
                      {visibleProviders.slice(0, 6).map(provider => (
                        <a
                          key={`${provider.key}:${provider.url}`}
                          href={provider.url}
                          target='_blank'
                          rel='noreferrer'
                          className='system-b-chat-entity-provider-link'
                        >
                          <ProviderIcon
                            provider={provider.key as ProviderKey}
                            className='h-3.5 w-3.5 shrink-0'
                            aria-hidden='true'
                          />
                          <span className='min-w-0 flex-1 truncate'>
                            {provider.label}
                          </span>
                          <span
                            className='system-b-chat-entity-provider-dot'
                            data-primary={provider.isPrimary ? 'true' : 'false'}
                          />
                        </a>
                      ))}
                    </div>
                  ) : null}
                </div>
              </DrawerSection>
            ) : null}
            {shouldShowReleaseTasksSection ? (
              <DrawerSection
                sectionKind='status'
                title='Tasks'
                collapsible={false}
                surface='plain'
              >
                {isTasksWorkspaceGateLoading ? (
                  <div
                    className='space-y-3'
                    data-testid='chat-release-tasks-loading-state'
                  >
                    <div
                      className='h-4 w-28 rounded skeleton motion-reduce:animate-none'
                      aria-hidden='true'
                    />
                    <div
                      className='h-20 rounded-md skeleton motion-reduce:animate-none'
                      aria-hidden='true'
                    />
                  </div>
                ) : canAccessTasksWorkspace ? (
                  <ReleaseTaskChecklist
                    releaseId={release.id}
                    variant='compact'
                    releaseDate={release.releaseDate}
                    onNavigateToFullPage={() =>
                      router.push(buildReleaseTasksRoute(release.id))
                    }
                  />
                ) : showTasksUpgrade ? (
                  <CompactReleasePlanUpgradeCard
                    onDismiss={() => setShowTasksUpgrade(false)}
                  />
                ) : null}
              </DrawerSection>
            ) : null}
            {threadTitle ? (
              <DrawerSection
                sectionKind='details'
                title='Chat context'
                collapsible={false}
                surface='plain'
              >
                <div className='system-b-chat-entity-note-card'>
                  <span className='block truncate font-semibold text-primary-token'>
                    {threadTitle}
                  </span>
                  <p className='mt-1 text-tertiary-token'>
                    This release was referenced in the current chat.
                  </p>
                </div>
              </DrawerSection>
            ) : null}
          </>
        ) : (
          <ChatEntityUnavailable
            entity='release'
            isError={isError}
            isOffline={isOffline}
          />
        )}
      </EntitySidebarShell>
    </TableContextMenu>
  );
}

function ChatReleaseEntityPanelLoader({
  target,
  profileId,
  threadTitle,
  onClose,
}: Readonly<{
  target: ChatEntityTarget;
  profileId: string;
  threadTitle?: string | null;
  onClose: () => void;
}>) {
  const {
    data: release = null,
    isLoading,
    isError,
    fetchStatus,
  } = useReleaseEntityQuery(profileId, target.id);

  return (
    <ChatReleaseEntityPanel
      release={release}
      label={target.label}
      loading={isLoading}
      isError={isError}
      isOffline={fetchStatus === 'paused'}
      threadTitle={threadTitle}
      onClose={onClose}
    />
  );
}

function ChatContactEntityPanelLoader({
  target,
  profileId,
  onClose,
}: Readonly<{
  target: ChatEntityTarget;
  profileId: string;
  onClose: () => void;
}>) {
  const { data, isLoading, isError, fetchStatus } = useContactsQuery(profileId);
  const contact: DashboardContact | null =
    (data ?? []).find(c => c.id === target.id) ?? null;
  const title =
    contact?.personName?.trim() ||
    contact?.companyName?.trim() ||
    target.label ||
    'Contact';
  return (
    <EntitySidebarShell
      isOpen
      ariaLabel='Contact details'
      scrollStrategy='shell'
      workspaceSurface='raised'
      headerMode='minimal'
      hideMinimalHeaderBar
      data-testid='chat-contact-entity-panel'
      onKeyDown={event => {
        if (event.key === 'Escape') onClose();
      }}
      entityHeader={
        <EntityHeader
          thumbnail={
            <EntityHeaderThumbnail variant='person' name={title} size={40} />
          }
          eyebrow='Contact'
          title={title}
          subtitle={contact?.companyName ?? contact?.role}
          stableLayout
          titleLineClamp={1}
          reserveSubtitleSlot
          actions={
            <DrawerHeaderActions
              primaryActions={[]}
              overflowActions={[]}
              onClose={onClose}
            />
          }
          bodyClassName='pr-8'
        />
      }
    >
      {isLoading ? (
        <ChatEntityLoading message='Loading contact…' />
      ) : contact ? (
        <>
          <DrawerSection
            sectionKind='links'
            title='Contact'
            collapsible={false}
            surface='plain'
          >
            <div className='system-b-chat-contact-details'>
              {!contact.email && !contact.phone ? (
                <span className='text-tertiary-token'>
                  No contact methods available.
                </span>
              ) : null}
              {contact.email ? (
                <a
                  href={`mailto:${contact.email}`}
                  className='system-b-chat-entity-provider-link'
                >
                  <LinkIcon className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
                  <span className='truncate'>{contact.email}</span>
                </a>
              ) : null}
              {contact.phone ? (
                <a
                  href={`tel:${contact.phone}`}
                  className='system-b-chat-entity-provider-link'
                >
                  <LinkIcon className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
                  <span className='truncate'>{contact.phone}</span>
                </a>
              ) : null}
            </div>
          </DrawerSection>
          {contact.territories.length > 0 ? (
            <DrawerSection
              sectionKind='details'
              title='Details'
              collapsible={false}
              surface='plain'
            >
              <span className='system-b-chat-contact-copy block'>
                {contact.territories.join(', ')}
              </span>
            </DrawerSection>
          ) : null}
        </>
      ) : (
        <ChatEntityUnavailable
          entity='contact'
          isError={isError}
          isOffline={fetchStatus === 'paused'}
        />
      )}
    </EntitySidebarShell>
  );
}

function ChatTourDateEntityPanelLoader({
  target,
  profileId,
  onClose,
}: Readonly<{
  target: ChatEntityTarget;
  profileId: string;
  onClose: () => void;
}>) {
  const { data, isLoading, isError, fetchStatus } = useEventsQuery(profileId);
  const event: EventRecord | null =
    (data ?? []).find(e => e.id === target.id) ?? null;
  const eventDate = formatReleaseDate(event?.eventDate);
  const title = event?.title ?? target.label ?? 'Tour date';
  return (
    <EntitySidebarShell
      isOpen
      ariaLabel='Tour date details'
      scrollStrategy='shell'
      workspaceSurface='raised'
      headerMode='minimal'
      hideMinimalHeaderBar
      data-testid='chat-tour-date-entity-panel'
      onKeyDown={keyboardEvent => {
        if (keyboardEvent.key === 'Escape') onClose();
      }}
      entityHeader={
        <EntityHeader
          thumbnail={
            <EntityHeaderThumbnail
              variant='event'
              name={title}
              eventDate={event?.eventDate}
              size={40}
            />
          }
          eyebrow='Tour date'
          title={title}
          subtitle={event?.subtitle}
          meta={
            <>
              {eventDate ? (
                <span className='system-b-chat-entity-meta-pill'>
                  {eventDate}
                </span>
              ) : null}
              {event?.status ? (
                <span className='system-b-chat-entity-meta-pill'>
                  {event.status}
                </span>
              ) : null}
            </>
          }
          stableLayout
          titleLineClamp={1}
          reserveSubtitleSlot
          reserveMetaSlot
          actions={
            <DrawerHeaderActions
              primaryActions={[]}
              overflowActions={[]}
              onClose={onClose}
            />
          }
          bodyClassName='pr-8'
        />
      }
    >
      {isLoading ? (
        <ChatEntityLoading message='Loading tour date…' />
      ) : event ? (
        <>
          <DrawerSection
            sectionKind='links'
            title='Tickets'
            collapsible={false}
            surface='plain'
          >
            {event.ticketUrl ? (
              <a
                href={event.ticketUrl}
                target='_blank'
                rel='noreferrer'
                className='system-b-chat-entity-provider-link'
              >
                <ExternalLink className='h-3.5 w-3.5 shrink-0 text-tertiary-token' />
                <span className='truncate'>Open tickets</span>
              </a>
            ) : (
              <span className='text-tertiary-token'>
                No ticket link available.
              </span>
            )}
          </DrawerSection>
          <DrawerSection
            sectionKind='details'
            title='Details'
            collapsible={false}
            surface='plain'
          >
            <div className='space-y-1 text-secondary-token'>
              {event.venue && event.venue !== title ? (
                <span className='block'>{event.venue}</span>
              ) : null}
              {event.city ? <span className='block'>{event.city}</span> : null}
              {event.provider ? (
                <span className='block'>{event.provider}</span>
              ) : null}
            </div>
          </DrawerSection>
        </>
      ) : (
        <ChatEntityUnavailable
          entity='tour date'
          isError={isError}
          isOffline={fetchStatus === 'paused'}
        />
      )}
    </EntitySidebarShell>
  );
}

export function ChatEntityRightPanelHost({
  enablePreviewPanel,
  enableChatEntityPanels = false,
  profileId,
  profileSpotifyArtistId,
  profileContext,
  threadTitle,
}: Readonly<ChatEntityRightPanelHostProps>) {
  const { open: openPreviewPanel } = usePreviewPanelState();
  const { target, contextTargets, close, dismissContext } =
    useChatEntityPanel();
  // Nullable so the host also renders outside a QueryClientProvider (tests).
  const queryClient = useContext(QueryClientContext);

  // Prefetch panel data when the profile is known (JOV-3800).
  useEffect(() => {
    if (!enableChatEntityPanels || !profileId || !queryClient) return;
    prefetchChatEntityPanelData(queryClient, profileId);
  }, [enableChatEntityPanels, profileId, queryClient]);

  const handleOpenProfilePreview = useCallback(() => {
    close();
    openPreviewPanel();
  }, [close, openPreviewPanel]);

  const panel = useMemo(() => {
    // The preview is this artist; a card for them would keep the column open.
    const cardTargets = contextTargets.filter(
      card => !enablePreviewPanel || card.kind !== 'profile'
    );
    const contextCards =
      enableChatEntityPanels && profileId && cardTargets.length > 0 ? (
        <ChatRailContextCards
          targets={cardTargets}
          profileContext={profileContext}
          profileId={profileId}
          profileSpotifyArtistId={profileSpotifyArtistId}
          onDismiss={dismissContext}
          onOpenProfilePreview={handleOpenProfilePreview}
        />
      ) : null;
    let entityPanel: ReactNode = null;

    if (enableChatEntityPanels && profileId && target) {
      if (target.kind === 'release') {
        entityPanel = (
          <ChatReleaseEntityPanelLoader
            target={target}
            profileId={profileId}
            threadTitle={threadTitle}
            onClose={close}
          />
        );
      }
      if (target.kind === 'contact') {
        entityPanel = (
          <ChatContactEntityPanelLoader
            target={target}
            profileId={profileId}
            onClose={close}
          />
        );
      }
      if (target.kind === 'tour-date') {
        entityPanel = (
          <ChatTourDateEntityPanelLoader
            target={target}
            profileId={profileId}
            onClose={close}
          />
        );
      }
    }

    // Keep the preview mounted so it retains focus and scroll during rail transitions.
    const liveProfilePreview = enablePreviewPanel ? (
      <ErrorBoundary fallback={null}>
        <div
          className='system-b-chat-profile-preview-card'
          data-testid='chat-profile-preview-rail'
          data-shell-profile-only={contextCards ? undefined : 'true'}
        >
          <ProfileContactSidebar contextOccupied={Boolean(contextCards)} />
        </div>
      </ErrorBoundary>
    ) : null;

    if (contextCards && entityPanel) {
      return (
        <aside
          aria-label='Chat Context'
          className={cn(CHAT_ENTITY_RIGHT_PANEL_SHELL_CLASSNAME, 'flex-col')}
          data-testid='chat-rail-context-and-entity-panel'
        >
          <div className='system-b-chat-entity-panel-context-divider shrink-0'>
            {contextCards}
          </div>
          <div className='min-h-0 flex-1'>{entityPanel}</div>
        </aside>
      );
    }

    if (entityPanel) {
      return (
        <div
          className={CHAT_ENTITY_RIGHT_PANEL_SHELL_CLASSNAME}
          data-testid='chat-entity-panel-shell'
        >
          {entityPanel}
        </div>
      );
    }

    if (contextCards && liveProfilePreview) {
      return (
        <aside
          aria-label='Chat Context'
          className={cn(CHAT_ENTITY_RIGHT_PANEL_SHELL_CLASSNAME, 'flex-col')}
          data-testid='chat-rail-context-and-profile-preview'
        >
          <div className='system-b-chat-entity-panel-context-divider shrink-0'>
            {contextCards}
          </div>
          <div className='min-h-0 flex-1'>{liveProfilePreview}</div>
        </aside>
      );
    }

    if (liveProfilePreview) {
      return liveProfilePreview;
    }

    if (contextCards) {
      return (
        <aside
          aria-label='Chat Context'
          className={cn(CHAT_ENTITY_RIGHT_PANEL_SHELL_CLASSNAME, 'flex-col')}
          data-testid='chat-rail-context-only-panel'
        >
          {contextCards}
        </aside>
      );
    }

    return null;
  }, [
    close,
    contextTargets,
    dismissContext,
    enableChatEntityPanels,
    enablePreviewPanel,
    handleOpenProfilePreview,
    profileId,
    profileSpotifyArtistId,
    profileContext,
    target,
    threadTitle,
  ]);

  useRegisterRightPanel(panel);

  return null;
}
