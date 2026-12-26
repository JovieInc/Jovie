'use client';

import { Button, type CommonDropdownItem } from '@jovie/ui';
import {
  type UseQueryResult,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  CircleCheck,
  CircleX,
  ExternalLink,
  Plus,
  RefreshCw,
  UserRound,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ProfileSuggestion } from '@/app/api/suggestions/route';
import {
  getPlatformIconMetadata,
  SocialIcon,
} from '@/components/atoms/SocialIcon';
import { TableActionMenu } from '@/components/atoms/table-action-menu/TableActionMenu';
import {
  PRESENCE_BUTTON_DESKTOP_DENSITY,
  PresenceSignalList,
  PresenceStatusBadge,
} from '@/components/features/presence/PresenceStatusParts';
import styles from '@/components/features/presence/presence-workspace.module.css';
import type { PresenceRemovalPrincipal } from '@/components/features/presence/types';
import { CREATOR_PRESENCE_ADAPTER } from '@/components/features/presence/workspace-adapters';
import {
  PresenceWorkspaceBoundary,
  type PresenceWorkspaceScope,
  presenceWorkspaceScopeKey,
  usePresenceWorkspaceController,
} from '@/components/features/presence/workspace-controller';
import { toast } from '@/components/feedback';
import {
  DrawerAnalyticsSummaryCard,
  DrawerPropertyRow,
  DrawerSection,
  EntityHeader,
  EntityHeaderThumbnail,
  EntitySidebarShell,
  ShareableLinkRow,
} from '@/components/molecules/drawer';
import { DrawerHeaderActions } from '@/components/molecules/drawer-header/DrawerHeaderActions';
import { EmptyState } from '@/components/molecules/EmptyState';
import { PageShell } from '@/components/organisms/PageShell';
import {
  type ContextMenuItemType,
  convertContextMenuItems,
  convertToCommonDropdownItems,
  PageToolbar,
  PageToolbarActionButton,
  TableEmptyState,
  TableRowOverflowTrigger,
  UnifiedTable,
} from '@/components/organisms/table';
import { APP_ROUTES } from '@/constants/routes';
import { useFounderDoor } from '@/contexts/FounderDoorContext';
import { SettingsProfileSection } from '@/features/dashboard/organisms/settings-profile-section';
import { useBreakpointDown } from '@/hooks/useBreakpoint';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import { openChatWithDraft } from '@/lib/chat/open-chat-with-prompt';
import { fixForRow } from '@/lib/presence-loop/adapter';
import type { SourceIdentity } from '@/lib/profile-surfaces/presence-identity';
import {
  getPresenceEntityName,
  getPresenceHandle,
  getPresenceIdentityPhoto,
  getPresencePlatformLabel,
  identityPhotoAlt,
  identityPhotoSourceLabel,
} from '@/lib/profile-surfaces/presence-identity';
import { derivePresenceInspector } from '@/lib/profile-surfaces/presence-inspector';
import {
  formatProfileRankChange,
  getConnectionPrimaryAction,
  getConnectionStatus,
  selectPresenceReviewRows,
} from '@/lib/profile-surfaces/workspace';
import {
  FetchError,
  fetchWithTimeout,
  queryKeys,
  STANDARD_CACHE,
} from '@/lib/queries';
import { getCacheScope } from '@/lib/queries/cache-isolation';
import { type ColumnDef, createColumnHelper } from '@/lib/tanstack-table';
import { cn } from '@/lib/utils';
import type { Artist } from '@/types/db';
import type { ConnectionIntakeCandidate } from './AddConnectionRail';
import {
  ConnectionBrandIcon,
  ConnectionTypeGlyph,
} from './ConnectionBrandIcon';
import { buildConnectionActions, kindLabel } from './connection-actions';
import { connectionChatDraft } from './connection-chat-context';
import {
  type ConnectionSuggestion,
  findNextSuggestionFocusTarget,
  groupConnectionSuggestions,
  type IdentityDecision,
  type IdentityDecisionResponse,
  SUGGESTED_QUEUE_FOCUS_TARGET,
  type SuggestedConnectionGroup,
  type SuggestionAction,
  type SuggestionActionError,
  type SuggestionMutationResponse,
  type SuggestionsApiResponse,
  suggestionActionEndpoint,
  suggestionContext,
  suggestionFocusKey,
  suggestionIdentity,
  suggestionToAcceptedRow,
} from './connection-suggestion-helpers';
import type {
  PresenceSignal,
  ProfilesWorkspaceData,
  ProfileWorkspaceRow,
  ProfileWorkspaceSurfaceRow,
} from './data';
import { IdentityConfirmationSection } from './IdentityConfirmationSection';
import { PresenceIdentityPhoto } from './PresenceIdentityPhoto';
import { PresencePhotoSyncRail } from './PresencePhotoSyncRail';
import {
  formatChecked,
  observedHandle,
  PROFILE_LABELS,
  ProfileEditorial,
} from './ProfileEditorial';
import { usePresenceRemoval } from './usePresenceRemoval';

const AddConnectionRail = dynamic(() =>
  import('./AddConnectionRail').then(module => module.AddConnectionRail)
);

function combineSourceIdentityQueries(
  results: readonly UseQueryResult<SourceIdentity>[]
) {
  return results.map(({ data, isFetching, refetch }) => ({
    data,
    isFetching,
    refetch,
  }));
}

const columnHelper = createColumnHelper<ProfileWorkspaceRow>();

const SUGGESTED_CONNECTION_SKELETON_IDS = [
  'suggested-connection-loading-1',
  'suggested-connection-loading-2',
  'suggested-connection-loading-3',
] as const;

export function connectionSuggestionsQueryKey(
  profileId: string,
  scope: PresenceWorkspaceScope
) {
  return [
    ...queryKeys.suggestions.list(profileId),
    'connections-review',
    presenceWorkspaceScopeKey(scope),
  ];
}

async function fetchConnectionSuggestions(
  profileId: string,
  signal?: AbortSignal
): Promise<ConnectionSuggestion[]> {
  const data = await fetchWithTimeout<SuggestionsApiResponse>(
    `/api/suggestions?profileId=${encodeURIComponent(profileId)}`,
    { signal }
  );

  if (!data.success) {
    throw new Error(data.error ?? 'Failed to load suggestions');
  }

  return (data.suggestions ?? []).filter(isConnectionSuggestion);
}

function isConnectionSuggestion(
  suggestion: ProfileSuggestion
): suggestion is ConnectionSuggestion {
  return (
    (suggestion.type === 'dsp_match' || suggestion.type === 'social_link') &&
    typeof suggestion.externalUrl === 'string' &&
    suggestion.externalUrl.trim().length > 0
  );
}

function StatusCell({
  row,
  providerAvailable,
}: Readonly<{ row: ProfileWorkspaceRow; providerAvailable: boolean }>) {
  if (row.id.startsWith('preview:'))
    return <span>Preview only · not saved</span>;
  return (
    <PresenceStatusBadge status={getConnectionStatus(row, providerAvailable)} />
  );
}

const MONITORING_LABELS = {
  active: 'Active',
  paused: 'Paused',
  locked: 'Restricted',
  unavailable: 'Unavailable',
} as const;

type ObservedIdentityField = 'display name' | 'profile photo';

function ConnectionRail({
  data,
  row,
  onClose,
  onIdentityDecision,
  sourceIdentity,
  sourceLoading = false,
  onRetrySource,
  contextMenuItems,
  editableArtist,
  onFix,
  onProfileRefresh,
}: Readonly<{
  data: ProfilesWorkspaceData;
  row: ProfileWorkspaceRow | null;
  onClose: () => void;
  onIdentityDecision: (
    surfaceId: string,
    decision: IdentityDecision
  ) => Promise<void>;
  sourceIdentity?: SourceIdentity;
  sourceLoading?: boolean;
  onRetrySource?: () => void;
  contextMenuItems: CommonDropdownItem[];
  editableArtist?: Artist;
  onFix?: (field?: ObservedIdentityField) => void;
  onProfileRefresh: () => void;
}>) {
  const inspector = row
    ? derivePresenceInspector(row, data.providerAvailable)
    : null;
  const primaryAction = inspector?.primaryAction ?? null;
  const status = inspector?.status ?? null;
  const entityName = row ? getPresenceEntityName(row, data.artist.name) : '';
  const platformLabel = row ? getPresencePlatformLabel(row) : '';
  const identityPhoto =
    row?.rowType === 'surface' ? getPresenceIdentityPhoto(row) : null;
  const monitoringFact = row ? (
    <DrawerPropertyRow
      label='Monitoring'
      value={MONITORING_LABELS[row.monitoringState]}
    />
  ) : null;
  const rankChange =
    row?.rowType === 'surface'
      ? formatProfileRankChange(row.rank, row.previousRank)
      : '—';
  return (
    <EntitySidebarShell
      isOpen={row !== null}
      ariaLabel='Presence details'
      onClose={onClose}
      contextMenuItems={contextMenuItems}
      scrollStrategy='shell'
      workspaceSurface='flat'
      entityHeaderSurface='flat'
      headerMode='minimal'
      hideMinimalHeaderBar
      isEmpty={!row}
      emptyMessage='Select a profile or page to view details.'
      entityHeader={
        row ? (
          <EntityHeader
            layout='grid'
            thumbnail={
              row.rowType === 'connector' || !identityPhoto?.url ? (
                <EntityHeaderThumbnail
                  variant='connection'
                  name={entityName}
                  icon={
                    <ConnectionBrandIcon
                      row={row}
                      className='h-6 w-6'
                      emphasized
                    />
                  }
                  data-testid='profiles-rail-identity-thumbnail'
                />
              ) : (
                <>
                  <EntityHeaderThumbnail
                    variant={
                      identityPhoto?.kind === 'generic' ? 'artwork' : 'person'
                    }
                    src={identityPhoto?.url}
                    name={entityName}
                    alt={
                      identityPhoto
                        ? identityPhotoAlt(
                            entityName,
                            platformLabel,
                            identityPhoto
                          )
                        : undefined
                    }
                    data-testid='profiles-rail-identity-thumbnail'
                  />
                  {identityPhoto ? (
                    <span className='sr-only'>
                      {identityPhotoSourceLabel(identityPhoto)}
                      {identityPhoto.observedAt
                        ? ` · Observed ${identityPhoto.observedAt}`
                        : ''}
                    </span>
                  ) : null}
                </>
              )
            }
            title={entityName}
            subtitle={[platformLabel, getPresenceHandle(row)]
              .filter(Boolean)
              .join(' · ')}
            meta={
              <ShareableLinkRow
                url={
                  row.rowType === 'surface' && row.kind === 'social'
                    ? (row.trackedUrl ?? row.url)
                    : row.url
                }
                density='rail'
                surface='flat'
                className='w-full min-w-0'
                testId='profiles-rail-shareable-link'
              />
            }
            stableLayout
            titleLineClamp={1}
            subtitleLineClamp={1}
            reserveSubtitleSlot
            reserveMetaSlot
            metaOverflow='wrap'
            actions={
              <DrawerHeaderActions
                primaryActions={[]}
                overflowActions={[]}
                menuItems={contextMenuItems}
                onClose={onClose}
              />
            }
            className='pt-3'
            data-testid='profiles-rail-entity-header'
          />
        ) : undefined
      }
    >
      {row && inspector ? (
        <div className='space-y-3 py-3' data-testid='profiles-rail-content'>
          {editableArtist ? (
            <SettingsProfileSection
              key={editableArtist.id}
              artist={editableArtist}
              presentation='drawer'
              onRefresh={onProfileRefresh}
            />
          ) : null}
          {onFix ? (
            <Button
              variant={
                inspector.sections.some(
                  section => section.key === 'identity_check'
                )
                  ? 'secondary'
                  : 'primary'
              }
              className='w-full'
              size='sm'
              onClick={() => onFix()}
            >
              {PROFILE_LABELS.fix}
            </Button>
          ) : null}
          {inspector.sections.map(section => {
            switch (section.key) {
              case 'observation_summary':
                // Status already leads the Signals section and the table, so
                // the card only earns its place with a measured rank; a
                // "Limit Reached / — / No change yet" tile said nothing.
                if (
                  row.rowType !== 'surface' ||
                  row.monitoringState === 'locked' ||
                  row.rank === null
                ) {
                  return null;
                }
                return (
                  <DrawerAnalyticsSummaryCard
                    key={section.key}
                    state='ready'
                    metrics={[
                      {
                        id: 'rank',
                        label: 'Search Rank',
                        value: String(row.rank),
                        hint: rankChange === '—' ? 'No change yet' : rankChange,
                      },
                    ]}
                    footer={null}
                    stableLayout
                    reserveFooterSlot={false}
                    testId='profiles-rail-summary'
                  />
                );
              case 'object_facts':
                return (
                  <DrawerSection
                    key={section.key}
                    title='Profile / Page'
                    sectionKind='facts'
                  >
                    <div className='space-y-2'>
                      <DrawerPropertyRow label='Type' value={kindLabel(row)} />
                      {monitoringFact}
                    </div>
                  </DrawerSection>
                );
              case 'source_identity':
                return (
                  <DrawerSection
                    key={section.key}
                    title='Source Identity'
                    sectionKind='facts'
                  >
                    <p className='text-xs text-secondary-token'>
                      {sourceLoading
                        ? 'Checking Public Profile…'
                        : sourceIdentity?.status === 'unsupported'
                          ? 'Jovie does not inspect this source automatically. Open the profile to compare.'
                          : sourceIdentity?.status === 'available'
                            ? sourceIdentity.photo.kind === 'profile'
                              ? 'Profile photo observed at this source. Ownership is reviewed separately.'
                              : 'Public page metadata is available; no profile portrait was identified.'
                            : "Couldn't read this source. Open the profile to compare; your profile link and identity decisions are unchanged."}
                    </p>
                    {onFix && sourceIdentity?.status === 'available' ? (
                      <div className='space-y-2'>
                        {sourceIdentity.displayName ? (
                          <div>
                            <DrawerPropertyRow
                              label='Observed Display Name'
                              value={sourceIdentity.displayName}
                            />
                            <Button
                              variant='ghost'
                              size='sm'
                              aria-label='Fix Display Name With Jovie'
                              onClick={() => onFix('display name')}
                            >
                              {PROFILE_LABELS.fix}
                            </Button>
                          </div>
                        ) : null}
                        {sourceIdentity.photo.kind === 'profile' &&
                        sourceIdentity.photo.url ? (
                          <div>
                            <p className='text-xs text-secondary-token'>
                              Observed Profile Photo
                            </p>
                            <Button
                              variant='ghost'
                              size='sm'
                              aria-label='Fix Profile Photo With Jovie'
                              onClick={() => onFix('profile photo')}
                            >
                              {PROFILE_LABELS.fix}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {sourceIdentity?.pageTitle ? (
                      <p className='truncate text-xs text-secondary-token'>
                        {sourceIdentity.pageTitle}
                      </p>
                    ) : null}
                    {onRetrySource &&
                    sourceIdentity?.status !== 'unsupported' ? (
                      <Button
                        variant='ghost'
                        size='sm'
                        disabled={sourceLoading}
                        onClick={onRetrySource}
                      >
                        Retry Source
                      </Button>
                    ) : null}
                  </DrawerSection>
                );
              case 'signals':
                return (
                  <PresenceSignalSection
                    key={section.key}
                    signals={inspector.signals}
                  />
                );
              case 'identity_check':
                return row.rowType === 'surface' ? (
                  <IdentityConfirmationSection
                    key={section.key}
                    row={row}
                    onDecision={onIdentityDecision}
                  />
                ) : null;
              case 'actions':
                return (
                  <DrawerSection key={section.key} sectionKind='details'>
                    <div
                      className={cn(
                        'grid gap-2 px-1',
                        primaryAction === 'open' ||
                          (primaryAction === 'review' &&
                            row.rowType === 'surface')
                          ? 'grid-cols-1'
                          : 'grid-cols-2'
                      )}
                    >
                      <Button
                        asChild
                        variant='secondary'
                        size='sm'
                        className={PRESENCE_BUTTON_DESKTOP_DENSITY}
                      >
                        <Link
                          href={row.url}
                          target={
                            row.url.startsWith('http') ? '_blank' : undefined
                          }
                          rel={
                            row.url.startsWith('http')
                              ? 'noreferrer'
                              : undefined
                          }
                        >
                          <ExternalLink className='h-3.5 w-3.5' />{' '}
                          {primaryAction === 'review' &&
                          row.rowType === 'surface'
                            ? 'Inspect Source'
                            : 'Open'}
                        </Link>
                      </Button>
                      {primaryAction !== 'open' &&
                      !(
                        primaryAction === 'review' && row.rowType === 'surface'
                      ) ? (
                        <Button
                          asChild
                          variant={onFix ? 'secondary' : 'primary'}
                          size='sm'
                          className={PRESENCE_BUTTON_DESKTOP_DENSITY}
                        >
                          <Link
                            href={
                              primaryAction === 'upgrade'
                                ? APP_ROUTES.SETTINGS_BILLING
                                : row.rowType === 'connector'
                                  ? APP_ROUTES.SETTINGS_CONNECTORS
                                  : APP_ROUTES.SETTINGS_PROFILE
                            }
                          >
                            {primaryAction === 'upgrade'
                              ? 'Upgrade'
                              : primaryAction === 'connect'
                                ? 'Connect'
                                : primaryAction === 'reconnect'
                                  ? 'Reconnect'
                                  : 'Review'}
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </DrawerSection>
                );
              case 'monitoring_details':
                return status ? (
                  <DrawerSection
                    key={section.key}
                    title='Monitoring Details'
                    sectionKind='status'
                    testId='profiles-monitoring-details'
                  >
                    <div className='space-y-2 text-xs text-secondary-token'>
                      <p>
                        {status.label}. {status.nextAction}
                      </p>
                      {monitoringFact}
                      <DrawerPropertyRow label='Search Rank' value='—' />
                    </div>
                  </DrawerSection>
                ) : null;
              default:
                return null;
            }
          })}
        </div>
      ) : null}
    </EntitySidebarShell>
  );
}

/**
 * JOV-6170: one opportunity = one identity. Canonical directory sources
 * (Genius / Last.fm / MusicBrainz) are quiet drill-in links so the artist
 * can complete the canonical profile from the same review, without Jovie
 * fabricating matches it has not detected.
 */
const CANONICAL_SOURCE_DRILLS: ReadonlyArray<{
  readonly label: string;
  readonly searchPath: string;
}> = [
  { label: 'Genius', searchPath: 'https://genius.com/search?q=' },
  // ui-casing-allow: canonical directory brand lockup
  { label: 'Last.fm', searchPath: 'https://www.last.fm/search?q=' },
  {
    // ui-casing-allow: canonical directory brand lockup
    label: 'MusicBrainz',
    searchPath: 'https://musicbrainz.org/search?type=artist&query=',
  },
];

function CanonicalSourceDrills({ identity }: Readonly<{ identity: string }>) {
  const query = encodeURIComponent(identity);
  return (
    <div className='flex items-center gap-3 border-b border-subtle px-3 py-1.5'>
      <span className='text-2xs text-tertiary-token'>Find on</span>
      {CANONICAL_SOURCE_DRILLS.map(source => (
        <a
          key={source.label}
          href={`${source.searchPath}${query}`}
          target='_blank'
          rel='noreferrer'
          data-testid='canonical-source-drill'
          className='inline-flex items-center gap-0.5 text-2xs text-secondary-token underline-offset-2 transition-colors duration-fast hover:text-primary-token hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus/50'
        >
          {source.label}
          <ExternalLink className='h-2.5 w-2.5' aria-hidden />
        </a>
      ))}
    </div>
  );
}

function PresenceSignalSection({
  signals,
}: Readonly<{ signals: readonly PresenceSignal[] }>) {
  return <PresenceSignalList signals={signals} />;
}

function SuggestedConnectionsLoading() {
  return (
    <div aria-busy='true' aria-live='polite' className='min-h-55'>
      <span className='sr-only'>Loading Suggested Connections</span>
      <div className='overflow-hidden rounded-lg border border-subtle bg-surface-1'>
        {SUGGESTED_CONNECTION_SKELETON_IDS.map(id => (
          <div
            key={id}
            className='flex min-h-16 items-center gap-3 border-b border-subtle px-3 py-2.5 last:border-b-0'
          >
            <div className='h-8 w-8 shrink-0 rounded-md bg-surface-2' />
            <div className='min-w-0 flex-1 space-y-2'>
              <div className='h-3 w-28 rounded-full bg-surface-2' />
              <div className='h-3 w-44 max-w-full rounded-full bg-surface-2' />
            </div>
            <div className='hidden h-7 w-32 rounded-full bg-surface-2 sm:block' />
          </div>
        ))}
      </div>
      <span className='sr-only'>Loading suggested connections.</span>
    </div>
  );
}

function SuggestedConnectionsState({
  heading,
  description,
  onRetry,
  testId,
}: Readonly<{
  heading: string;
  description: string;
  onRetry?: () => void;
  testId: string;
}>) {
  return (
    <div className='min-h-55'>
      <TableEmptyState
        heading={heading}
        description={description}
        testId={testId}
        actionSlot={
          onRetry ? (
            <Button
              type='button'
              variant='secondary'
              size='sm'
              className={PRESENCE_BUTTON_DESKTOP_DENSITY}
              onClick={onRetry}
            >
              <RefreshCw className='h-3.5 w-3.5' aria-hidden /> Try Again
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}

function SuggestedConnectionRow({
  suggestion,
  actionError,
  onAction,
  registerActionRef,
}: Readonly<{
  suggestion: ConnectionSuggestion;
  actionError: SuggestionActionError | null;
  onAction: (
    suggestion: ConnectionSuggestion,
    action: SuggestionAction
  ) => void;
  registerActionRef: (
    suggestionId: string,
    action: SuggestionAction
  ) => (node: HTMLButtonElement | null) => void;
}>) {
  const hasError = actionError?.suggestionId === suggestion.id;
  const identity = suggestionIdentity(suggestion);
  const context = hasError
    ? actionError.message
    : suggestionContext(suggestion);

  return (
    <li
      data-testid='suggested-connection-row'
      className='flex min-h-16 min-w-0 items-center justify-between gap-2 px-3 py-2.5'
    >
      <div className='flex min-w-0 items-center gap-2.5'>
        <span className='flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-subtle bg-surface-0 text-secondary-token'>
          <SocialIcon
            platform={suggestion.platform}
            className='h-4 w-4'
            aria-hidden
          />
        </span>
        <span className='min-w-0 flex-1'>
          <span className='flex min-w-0 items-center gap-2'>
            <span className='truncate text-sm font-medium text-primary-token'>
              {suggestion.platformLabel}
            </span>
            <span className='truncate text-xs text-secondary-token'>
              {identity}
            </span>
          </span>
          <span
            className={cn(
              'mt-0.5 block min-h-4 truncate text-xs',
              hasError ? 'text-error' : 'text-tertiary-token'
            )}
            role={hasError ? 'alert' : undefined}
          >
            {context}
          </span>
        </span>
      </div>
      <div className='grid grid-cols-2 gap-1.5 sm:flex sm:items-center sm:justify-end'>
        <Button
          ref={registerActionRef(suggestion.id, 'accept')}
          type='button'
          size='sm'
          className={cn(
            PRESENCE_BUTTON_DESKTOP_DENSITY,
            'w-full whitespace-nowrap sm:w-auto'
          )}
          onClick={() => onAction(suggestion, 'accept')}
        >
          <CircleCheck className='h-3.5 w-3.5' aria-hidden /> Add
        </Button>
        <Button
          ref={registerActionRef(suggestion.id, 'reject')}
          type='button'
          variant='secondary'
          size='sm'
          className={cn(
            PRESENCE_BUTTON_DESKTOP_DENSITY,
            'w-full whitespace-nowrap sm:w-auto'
          )}
          onClick={() => onAction(suggestion, 'reject')}
        >
          {/* ui-casing-allow: canonical sentence-case identity-rejection label, pinned by ProfilesWorkspace.test */}
          <CircleX className='h-3.5 w-3.5' aria-hidden /> Not me
        </Button>
      </div>
    </li>
  );
}

function SuggestedConnectionsReview({
  groups,
  isLoading,
  isError,
  actionError,
  onAction,
  onRetry,
  registerActionRef,
  regionRef,
}: Readonly<{
  groups: readonly SuggestedConnectionGroup[];
  isLoading: boolean;
  isError: boolean;
  actionError: SuggestionActionError | null;
  onAction: (
    suggestion: ConnectionSuggestion,
    action: SuggestionAction
  ) => void;
  onRetry: () => void;
  registerActionRef: (
    suggestionId: string,
    action: SuggestionAction
  ) => (node: HTMLButtonElement | null) => void;
  regionRef: RefObject<HTMLDivElement | null>;
}>) {
  return (
    <section
      ref={regionRef}
      tabIndex={-1}
      aria-label='Suggested Connections'
      className='min-h-55 min-w-0 px-3 py-3 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-focus/50'
      data-testid='suggested-connections-review'
    >
      {isLoading ? <SuggestedConnectionsLoading /> : null}
      {isError && groups.length === 0 ? (
        <SuggestedConnectionsState
          heading="Couldn't Load Suggestions"
          description='Suggestions could not be retrieved. Try again.'
          onRetry={onRetry}
          testId='suggested-connections-error-state'
        />
      ) : null}
      {!isLoading && groups.length > 0 ? (
        <ul
          aria-label='Suggested Connection Review Queue'
          className='min-w-0 overflow-hidden rounded-lg border border-subtle bg-surface-1'
        >
          {groups.map(group => (
            <li
              key={group.id}
              data-testid='suggested-connection-group'
              data-suggestion-identity={group.id}
              className='min-w-0 border-b border-subtle last:border-b-0'
            >
              <div className='flex min-h-8 items-center justify-between gap-2 border-b border-subtle bg-surface-2 px-3'>
                <span className='truncate text-2xs font-medium text-secondary-token'>
                  Add canonical {group.identity} profile
                </span>
                <span
                  className='shrink-0 text-2xs text-tertiary-token'
                  data-testid='suggested-connection-group-count'
                >
                  Review {group.suggestions.length}
                </span>
              </div>
              <CanonicalSourceDrills identity={group.identity} />
              <ul
                aria-label={`${group.identity} suggestions`}
                className='min-w-0 divide-y divide-subtle'
              >
                {group.suggestions.map(suggestion => (
                  <SuggestedConnectionRow
                    key={suggestion.id}
                    suggestion={suggestion}
                    actionError={actionError}
                    onAction={onAction}
                    registerActionRef={registerActionRef}
                  />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function ProfilesWorkspace({
  data,
  scope,
  removalPrincipal,
  editableArtist,
}: Readonly<{
  data: ProfilesWorkspaceData | null;
  scope: PresenceWorkspaceScope;
  removalPrincipal?: PresenceRemovalPrincipal | null;
  editableArtist?: Artist;
}>) {
  return (
    <PresenceWorkspaceBoundary scope={scope}>
      <ProfilesWorkspaceContent
        key={JSON.stringify(removalPrincipal ?? null)}
        data={data}
        scope={scope}
        removalPrincipal={removalPrincipal}
        editableArtist={editableArtist}
      />
    </PresenceWorkspaceBoundary>
  );
}

function ProfilesWorkspaceContent({
  data,
  scope,
  removalPrincipal,
  editableArtist,
}: Readonly<{
  data: ProfilesWorkspaceData | null;
  scope: PresenceWorkspaceScope;
  removalPrincipal?: PresenceRemovalPrincipal | null;
  editableArtist?: Artist;
}>) {
  const sourceIdentityQueries = useQueries({
    combine: combineSourceIdentityQueries,
    queries: (data?.rows ?? []).map(row => ({
      queryKey: [
        'profile-source-identity',
        presenceWorkspaceScopeKey(scope),
        row.id,
        row.url,
      ],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchWithTimeout<SourceIdentity>(
          `/api/profile-surfaces/${row.id}/source`,
          { signal }
        ),
      enabled:
        row.rowType === 'surface' &&
        row.kind !== 'jovie' &&
        /^[0-9a-f-]{36}$/i.test(row.id),
      staleTime: 10 * 60 * 1000,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });
  const observedRows = useMemo(
    () =>
      (data?.rows ?? []).map((row, index) => {
        const source = sourceIdentityQueries[index]?.data;
        if (row.rowType !== 'surface' || source?.status !== 'available')
          return row;
        return {
          ...row,
          observedDisplayName:
            source.displayName?.trim() || row.observedDisplayName,
          label: source.displayName || row.label,
          identityPhoto:
            source.photo.kind === 'profile' ||
            row.identityPhoto?.kind !== 'profile'
              ? source.photo
              : row.identityPhoto,
        };
      }),
    [data?.rows, sourceIdentityQueries]
  );
  const [isAddConnectionOpen, setIsAddConnectionOpen] = useState(false);
  const [photoSyncRowId, setPhotoSyncRowId] = useState<string | null>(null);

  const [pendingCandidate, setPendingCandidate] =
    useState<ConnectionIntakeCandidate | null>(null);
  const [suggestionActionError, setSuggestionActionError] =
    useState<SuggestionActionError | null>(null);
  const [acceptedSuggestionRows, setAcceptedSuggestionRows] = useState<
    ProfileWorkspaceSurfaceRow[]
  >([]);
  const persistedAcceptedRows = useMemo(() => {
    const currentSurfaceKeys = new Set(
      (data?.rows ?? [])
        .filter(row => row.rowType === 'surface')
        .map(row => `${row.platform}:${row.url}`)
    );

    return acceptedSuggestionRows.filter(
      row => !currentSurfaceKeys.has(`${row.platform}:${row.url}`)
    );
  }, [acceptedSuggestionRows, data?.rows]);
  const pendingRow = useMemo<ProfileWorkspaceRow | null>(() => {
    if (!pendingCandidate) return null;
    return {
      id: `preview:${pendingCandidate.id}`,
      rowType: 'surface',
      kind:
        pendingCandidate.category === 'website'
          ? 'website'
          : pendingCandidate.category,
      platform: pendingCandidate.platformId,
      label: pendingCandidate.title,
      handle: null,
      url: pendingCandidate.url,
      trackedUrl: null,
      qualificationStatus: 'suggested',
      isOfficial: false,
      monitoringState: 'unavailable',
      rank: null,
      previousRank: null,
      lastObservedAt: null,
    };
  }, [pendingCandidate]);
  const sourceRows = useMemo(
    () =>
      (pendingRow
        ? [pendingRow, ...persistedAcceptedRows, ...observedRows]
        : [...persistedAcceptedRows, ...observedRows]
      ).filter(row => row.rowType === 'surface'),
    [pendingRow, persistedAcceptedRows, observedRows]
  );
  const { selected, setSelected, rows } = usePresenceWorkspaceController({
    sourceRows,
    adapter: CREATOR_PRESENCE_ADAPTER,
    initialFilter: 'all',
  });
  const identityReviewRows = useMemo(
    () => selectPresenceReviewRows(rows).filter(row => row.kind !== 'jovie'),
    [rows]
  );
  const connectedRows = useMemo(
    () => rows.filter(row => row.kind !== 'jovie'),
    [rows]
  );
  const savedProfileCount = connectedRows.filter(
    row => !row.id.startsWith('preview:')
  ).length;
  const [suggestionsRequested, setShowSuggestions] = useState(false);
  const handleReviewIdentities = useCallback(() => {
    const reviewRow =
      identityReviewRows.find(row => row.id === selected?.id) ??
      identityReviewRows[0];
    if (!reviewRow) return;
    setPendingCandidate(null);
    setIsAddConnectionOpen(false);
    setPhotoSyncRowId(null);
    setShowSuggestions(false);
    setSelected(reviewRow);
  }, [identityReviewRows, selected?.id, setSelected]);
  const suggestionActionRefs = useRef(new Map<string, HTMLButtonElement>());
  const inventoryTitleRef = useRef<HTMLHeadingElement>(null);
  const suggestedRegionRef = useRef<HTMLDivElement>(null);
  const pendingSuggestionFocusTargetRef = useRef<string | null>(null);
  const openSuggestedReview = useCallback(() => {
    if (suggestedRegionRef.current) {
      suggestedRegionRef.current.focus();
    } else {
      pendingSuggestionFocusTargetRef.current = SUGGESTED_QUEUE_FOCUS_TARGET;
    }
    setShowSuggestions(true);
    setSelected(null);
    setPendingCandidate(null);
    setIsAddConnectionOpen(false);
    setPhotoSyncRowId(null);
  }, [setSelected]);
  const {
    request: requestRemoval,
    registerTrigger: registerRemovalTrigger,
    hasIntent: hasRemovalIntent,
    dialog: removalDialog,
  } = usePresenceRemoval(
    data,
    scope,
    selected?.id ?? null,
    setSelected,
    removalPrincipal
  );
  const router = useRouter();
  const { chatMode: founderChatMode, toggle: toggleFounderDoor } =
    useFounderDoor();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const profileId = data?.profileId ?? null;
  const connectionSuggestionKey = useMemo(
    () => connectionSuggestionsQueryKey(profileId ?? '', scope),
    [profileId, scope]
  );
  const connectionSuggestionsQuery = useQuery({
    ...STANDARD_CACHE,
    queryKey: connectionSuggestionKey,
    queryFn: ({ signal }) =>
      fetchConnectionSuggestions(profileId ?? '', signal),
    enabled: Boolean(profileId),
    retry: (failureCount, error) =>
      failureCount < 2 &&
      (!(error instanceof FetchError) || error.isRetryable()),
  });
  const suggestedCount = connectionSuggestionsQuery.data?.length ?? null;
  const canReviewSuggestions = Boolean(
    suggestedCount || connectionSuggestionsQuery.isError
  );

  const showSuggestions =
    suggestionsRequested &&
    (canReviewSuggestions || connectionSuggestionsQuery.isLoading);
  const connectionSuggestions = useMemo(
    () => connectionSuggestionsQuery.data ?? [],
    [connectionSuggestionsQuery.data]
  );
  const suggestedGroups = useMemo(
    () => groupConnectionSuggestions(connectionSuggestions),
    [connectionSuggestions]
  );
  const visibleSuggestionFocusTargets = useMemo(
    () =>
      suggestedGroups
        .flatMap(group =>
          group.suggestions.flatMap(suggestion => [
            suggestionFocusKey(suggestion.id, 'accept'),
            suggestionFocusKey(suggestion.id, 'reject'),
          ])
        )
        .join('|'),
    [suggestedGroups]
  );
  useEffect(() => {
    if (searchParams.get('add') !== 'service') return;

    openSuggestedReview();
    router.replace(APP_ROUTES.PRESENCE);
  }, [openSuggestedReview, router, searchParams]);
  useEffect(() => {
    const target = pendingSuggestionFocusTargetRef.current;
    if (!target || !suggestionsRequested) return;

    const element =
      target === SUGGESTED_QUEUE_FOCUS_TARGET
        ? (suggestedRegionRef.current ?? inventoryTitleRef.current)
        : suggestionActionRefs.current.get(target);
    if (!element) return;

    element.focus();
    pendingSuggestionFocusTargetRef.current = null;
  }, [suggestionsRequested, showSuggestions, visibleSuggestionFocusTargets]);
  const registerSuggestionActionRef = useCallback(
    (suggestionId: string, action: SuggestionAction) =>
      (node: HTMLButtonElement | null) => {
        const key = suggestionFocusKey(suggestionId, action);
        if (node) {
          suggestionActionRefs.current.set(key, node);
          return;
        }
        suggestionActionRefs.current.delete(key);
      },
    []
  );
  const handleSuggestionAction = useCallback(
    async (suggestion: ConnectionSuggestion, action: SuggestionAction) => {
      if (!profileId) return;

      setSuggestionActionError(null);
      await queryClient.cancelQueries({ queryKey: connectionSuggestionKey });
      const previousSuggestions = queryClient.getQueryData<
        ConnectionSuggestion[]
      >(connectionSuggestionKey);
      pendingSuggestionFocusTargetRef.current = findNextSuggestionFocusTarget(
        connectionSuggestions,
        suggestion.id
      );
      queryClient.setQueryData<ConnectionSuggestion[]>(
        connectionSuggestionKey,
        old => (old ?? []).filter(item => item.id !== suggestion.id)
      );

      try {
        const response = await fetchWithTimeout<SuggestionMutationResponse>(
          suggestionActionEndpoint(suggestion, action),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ profileId }),
          }
        );
        if (response.success === false) {
          throw new Error(response.error ?? 'Failed to update suggestion');
        }

        if (action === 'accept') {
          const acceptedRow = suggestionToAcceptedRow(suggestion);
          setAcceptedSuggestionRows(rows => [
            acceptedRow,
            ...rows.filter(row => row.id !== acceptedRow.id),
          ]);
          router.refresh();
        }
        await queryClient.invalidateQueries({
          queryKey: queryKeys.suggestions.all,
        });
      } catch {
        if (previousSuggestions) {
          queryClient.setQueryData(
            connectionSuggestionKey,
            previousSuggestions
          );
        } else {
          await queryClient.invalidateQueries({
            queryKey: connectionSuggestionKey,
          });
        }
        pendingSuggestionFocusTargetRef.current = suggestionFocusKey(
          suggestion.id,
          action
        );
        setSuggestionActionError({
          suggestionId: suggestion.id,
          message:
            action === 'accept'
              ? 'Could not add. Try again.'
              : 'Could not dismiss. Try again.',
        });
      }
    },
    [
      connectionSuggestionKey,
      connectionSuggestions,
      profileId,
      queryClient,
      router,
    ]
  );
  const handleIdentityDecision = useCallback(
    async (surfaceId: string, decision: IdentityDecision) => {
      const response = await fetchWithTimeout<IdentityDecisionResponse>(
        `/api/profile-surfaces/${encodeURIComponent(surfaceId)}/qualification`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision }),
        }
      );
      if (!response.ok) {
        throw new Error(response.error ?? 'Unable to save identity decision');
      }
      setSelected(null);
      router.refresh();
    },
    [router, setSelected]
  );
  const handleAddConnection = useCallback(() => {
    setSelected(null);
    setPendingCandidate(null);
    setPhotoSyncRowId(null);
    setIsAddConnectionOpen(true);
  }, [setSelected]);
  const editJovieProfile = useCallback(
    (row: ProfileWorkspaceRow) => {
      if (editableArtist?.id === data?.profileId && editableArtist) {
        setIsAddConnectionOpen(false);
        setPhotoSyncRowId(null);
        setPendingCandidate(null);
        setSelected(row);
      } else {
        router.push(APP_ROUTES.SETTINGS_PROFILE);
      }
    },
    [data?.profileId, editableArtist, router, setSelected]
  );
  const fixExternalProfile = useCallback(
    (row: ProfileWorkspaceRow, field?: ObservedIdentityField) => {
      const task = field
        ? `Review the observed ${field}. Draft a fix for my approval without publishing any changes.`
        : (fixForRow(row, 'personal')?.agentTask ??
          'Check what can be corrected on this public profile and draft the changes for my approval.');
      if (
        !data ||
        getCacheScope().profileId !== data.profileId ||
        !openChatWithDraft(`${connectionChatDraft(row, data)} ${task}`, router)
      ) {
        toast.error('Could not open Jovie. Reopen the profile and try again.');
        return;
      }
      if (founderChatMode === 'ov') toggleFounderDoor();
    },
    [data, founderChatMode, router, toggleFounderDoor]
  );
  const openFixPhoto = useCallback(
    (row: ProfileWorkspaceRow) => {
      if (row.rowType !== 'surface') return;
      setIsAddConnectionOpen(false);
      setPendingCandidate(null);
      setShowSuggestions(false);
      setPhotoSyncRowId(row.id);
      setSelected(row);
    },
    [setSelected]
  );
  const getContextMenuItems = useCallback(
    (row: ProfileWorkspaceRow): ContextMenuItemType[] => {
      if (row.id.startsWith('preview:')) return [];
      const primaryAction = getConnectionPrimaryAction(row);
      return buildConnectionActions(row, primaryAction, {
        onRemoveLink: connection => {
          requestRemoval(connection);
        },
        onEditProfile: connection => {
          if (connection.kind === 'jovie') editJovieProfile(connection);
          else router.push('/app/profile');
        },
        onAskJovie: connection => {
          if (founderChatMode === 'ov') {
            toast.error('Switch to Jovie, then ask about this item again.');
            return;
          }
          if (
            !data ||
            getCacheScope().profileId !== data.profileId ||
            !openChatWithDraft(connectionChatDraft(connection, data), router)
          ) {
            toast.error(
              'Chat is unavailable. Reopen the selected profile and try again.'
            );
          }
        },
        onViewDetails: connection => {
          setPhotoSyncRowId(null);
          setSelected(connection);
        },
        onOpen: connection => {
          if (connection.url.startsWith('http')) {
            globalThis.open(connection.url, '_blank', 'noopener,noreferrer');
            return;
          }
          router.push(connection.url);
        },
        onFix:
          row.rowType === 'surface' && row.kind !== 'jovie'
            ? fixExternalProfile
            : undefined,
        onFixPhoto: openFixPhoto,
        onPrimaryAction: connection => {
          const action = getConnectionPrimaryAction(connection);
          if (action === 'review' && connection.rowType === 'surface') {
            setPhotoSyncRowId(null);
            setSelected(connection);
            return;
          }
          router.push(
            action === 'upgrade'
              ? APP_ROUTES.SETTINGS_BILLING
              : connection.rowType === 'connector'
                ? APP_ROUTES.SETTINGS_CONNECTORS
                : APP_ROUTES.SETTINGS_PROFILE
          );
        },
      });
    },
    [
      data,
      editJovieProfile,
      fixExternalProfile,
      openFixPhoto,
      router,
      setSelected,
      founderChatMode,
      requestRemoval,
    ]
  );
  const modalInspector = useBreakpointDown('lg');
  const ownRow = rows.find(row => row.kind === 'jovie');
  const artistName = data?.artist.name;
  const providerAvailable = data?.providerAvailable ?? false;
  const columns = useMemo(
    () => [
      columnHelper.display({
        id: 'photo',
        header: 'Photo',
        size: 72,
        meta: { className: styles.identityPhotoColumn },
        cell: ({ row: { original: row } }) =>
          row.rowType === 'surface' ? (
            <PresenceIdentityPhoto
              size='sm'
              className={styles.profilePhoto}
              subject={row}
              artistName={artistName ?? row.label}
            />
          ) : null,
      }),
      columnHelper.accessor(row => getPresencePlatformLabel(row), {
        id: 'service',
        header: 'Service',
        size: 196,
        meta: { className: styles.identityNameColumn },
        cell: ({ row: { original: row } }) => (
          <div className='flex min-w-0 items-center gap-2'>
            {getPlatformIconMetadata(row.platform) ? (
              <SocialIcon
                platform={row.platform}
                className='size-4 shrink-0'
                aria-hidden
              />
            ) : (
              <ConnectionTypeGlyph row={row} className='shrink-0' />
            )}
            <span className='truncate'>{getPresencePlatformLabel(row)}</span>
          </div>
        ),
      }),
      columnHelper.accessor(observedHandle, {
        id: 'handle',
        header: 'Handle',
        size: 150, // UnifiedTable leaves its default width flexible.
        meta: { className: styles.identityDetailColumn },
        cell: context => (
          <span className='truncate text-secondary-token'>
            {context.getValue()}
          </span>
        ),
      }),
      columnHelper.accessor(
        row => getConnectionStatus(row, providerAvailable).label,
        {
          id: 'status',
          header: 'Status',
          size: 168,
          meta: {
            className: cn('px-3', styles.identityStatusColumn),
            cellContentClassName: '[&>span]:min-h-0 [&>span>span]:truncate',
          },
          cell: context => (
            <StatusCell
              row={context.row.original}
              providerAvailable={providerAvailable}
            />
          ),
        }
      ),
      columnHelper.accessor(
        row => (row.rowType === 'surface' ? row.lastObservedAt : null),
        {
          id: 'checked',
          header: 'Checked',
          size: 132,
          meta: { className: styles.identityDetailColumn },
          cell: context => (
            <span className='text-secondary-token'>
              {formatChecked(context.getValue())}
            </span>
          ),
        }
      ),
      columnHelper.display({
        id: 'actions',
        header: 'Actions',
        size: 56,
        meta: {
          className: cn('px-3', styles.identityActionsColumn),
          cellContentClassName:
            'flex items-center justify-end overflow-visible',
          headerVisibility: 'sr-only',
        },
        cell: context => {
          const row = context.row.original;
          if (row.id.startsWith('preview:')) return null;
          const actionItems = convertContextMenuItems(getContextMenuItems(row));
          return (
            <div className='flex items-center justify-end'>
              <TableActionMenu items={actionItems} align='end' trigger='custom'>
                <TableRowOverflowTrigger
                  className={styles.rowActions}
                  ref={node => registerRemovalTrigger(row.id, node)}
                  ariaLabel={`Actions for ${row.label}`}
                />
              </TableActionMenu>
            </div>
          );
        },
      }),
    ],
    [artistName, providerAvailable, getContextMenuItems, registerRemovalTrigger]
  );

  // Memoized: built inline, this panel was a new element on every render of
  // the workspace, which re-rendered the shell frame and header each time.
  const selectedId = selected?.id ?? null;
  const selectedSourceQuery =
    data && selectedId
      ? sourceIdentityQueries[
          (data.rows ?? []).findIndex(row => row.id === selectedId)
        ]
      : undefined;
  const selectedSourceIdentity = selectedSourceQuery?.data;
  const selectedSourceLoading = selectedSourceQuery?.isFetching ?? false;
  const refetchSelectedSource = selectedSourceQuery?.refetch;

  const suggestionsLoading = connectionSuggestionsQuery.isLoading;
  const photoSyncRow = useMemo(() => {
    if (!photoSyncRowId) return null;
    const candidate =
      selected?.id === photoSyncRowId
        ? selected
        : rows.find(row => row.id === photoSyncRowId);
    return candidate?.rowType === 'surface' ? candidate : null;
  }, [photoSyncRowId, rows, selected]);
  const rightPanel = useMemo(() => {
    if (!data) return null;
    if (isAddConnectionOpen) {
      return (
        <AddConnectionRail
          data={data}
          suggestedCount={suggestedCount}
          suggestionsLoading={suggestionsLoading}
          onClose={() => {
            setPendingCandidate(null);
            setIsAddConnectionOpen(false);
          }}
          onCandidatePreview={candidate => {
            setPendingCandidate(candidate);
            if (!candidate) return;
            setShowSuggestions(false);
          }}
          onReviewCandidate={candidate => {
            setPendingCandidate(candidate);
            setShowSuggestions(false);
            setIsAddConnectionOpen(false);
          }}
          onReviewSuggestions={openSuggestedReview}
        />
      );
    }
    if (photoSyncRow) {
      return (
        <PresencePhotoSyncRail
          data={data}
          row={photoSyncRow}
          platformPhoto={
            selectedSourceIdentity?.status === 'available'
              ? selectedSourceIdentity.photo
              : (photoSyncRow.identityPhoto ?? null)
          }
          refreshingObservation={selectedSourceLoading}
          onRefreshObservation={async () => {
            await refetchSelectedSource?.();
          }}
          onClose={() => {
            setPhotoSyncRowId(null);
            setSelected(null);
          }}
        />
      );
    }
    if (!selected) return null;
    return (
      <ConnectionRail
        data={data}
        row={selected}
        onClose={() => setSelected(null)}
        onIdentityDecision={handleIdentityDecision}
        sourceIdentity={selectedSourceIdentity}
        sourceLoading={selectedSourceLoading}
        editableArtist={
          selected.kind === 'jovie' && editableArtist?.id === data.profileId
            ? editableArtist
            : undefined
        }
        onFix={
          selected.rowType === 'surface' && selected.kind !== 'jovie'
            ? field => fixExternalProfile(selected, field)
            : undefined
        }
        onProfileRefresh={router.refresh}
        onRetrySource={() => {
          void refetchSelectedSource?.();
        }}
        contextMenuItems={convertToCommonDropdownItems(
          getContextMenuItems(selected)
        )}
      />
    );
  }, [
    data,
    editableArtist,
    fixExternalProfile,
    getContextMenuItems,
    handleIdentityDecision,
    isAddConnectionOpen,
    openSuggestedReview,
    photoSyncRow,
    refetchSelectedSource,
    router.refresh,
    selected,
    selectedSourceIdentity,
    selectedSourceLoading,
    setSelected,
    suggestedCount,
    suggestionsLoading,
  ]);
  useRegisterRightPanel(rightPanel);

  if (!data) {
    return (
      <PageShell
        frame='none'
        contentPadding='none'
        data-testid='profiles-workspace'
      >
        <EmptyState
          icon={<UserRound className='h-5 w-5' aria-hidden />}
          heading='No Identity Selected'
          description='Set up an identity to manage its presence.'
          presentation='workspace'
          action={{
            label: 'Set Up Identity',
            href: APP_ROUTES.SETTINGS_PROFILE,
          }}
          testId='profiles-workspace-empty-state'
          className='min-h-75'
        />
      </PageShell>
    );
  }

  return (
    <PageShell
      frame='none'
      contentPadding='none'
      data-testid='profiles-workspace'
      surfaceMode='table'
      toolbar={
        <>
          <ProfileEditorial
            data={data}
            rows={connectedRows}
            artist={
              editableArtist?.id === data.profileId ? editableArtist : undefined
            }
            onEdit={
              ownRow && editableArtist
                ? () => editJovieProfile(ownRow)
                : undefined
            }
          />
          <PageToolbar
            data-testid='connections-workspace-toolbar'
            className='max-sm:flex-wrap'
            startClassName='flex-none'
            endClassName='max-sm:ml-auto'
            start={
              <h2
                tabIndex={-1}
                ref={inventoryTitleRef}
                className='line-clamp-2 text-balance text-app font-semibold'
              >
                {PROFILE_LABELS.connected}
                {savedProfileCount ? (
                  <span className='ml-1 tabular-nums text-secondary-token'>
                    {savedProfileCount}
                  </span>
                ) : null}
              </h2>
            }
            end={
              <div className='flex min-w-0 flex-wrap items-center justify-end gap-1'>
                {identityReviewRows.length > 0 ? (
                  <PageToolbarActionButton
                    label={`Review identities (${identityReviewRows.length})`}
                    onClick={handleReviewIdentities}
                  />
                ) : null}
                {canReviewSuggestions ? (
                  <PageToolbarActionButton
                    label={
                      showSuggestions
                        ? 'Close suggestions'
                        : !suggestedCount
                          ? 'Review suggestions'
                          : `Review suggestions (${suggestedCount})`
                    }
                    active={showSuggestions}
                    aria-expanded={showSuggestions}
                    aria-controls='profile-suggestions'
                    onClick={() => setShowSuggestions(value => !value)}
                    className='max-sm:min-w-0'
                  />
                ) : null}
                {/* JOV-8964: moved out of the floating shell-header slot into
                  the page toolbar where the table it targets lives. */}
                <PageToolbarActionButton
                  ariaLabel={PROFILE_LABELS.add}
                  label={PROFILE_LABELS.add}
                  icon={<Plus className='h-3.5 w-3.5' />}
                  onClick={handleAddConnection}
                />
              </div>
            }
          />
        </>
      }
    >
      {removalDialog}
      <div
        id='profile-suggestions'
        hidden={!showSuggestions}
        className='max-h-1/2 shrink-0 overflow-y-auto overscroll-contain'
      >
        {showSuggestions ? (
          <SuggestedConnectionsReview
            groups={suggestedGroups}
            isLoading={connectionSuggestionsQuery.isLoading}
            isError={connectionSuggestionsQuery.isError}
            actionError={suggestionActionError}
            onAction={handleSuggestionAction}
            onRetry={() => {
              void connectionSuggestionsQuery.refetch();
            }}
            registerActionRef={registerSuggestionActionRef}
            regionRef={suggestedRegionRef}
          />
        ) : null}
      </div>
      <UnifiedTable
        data={connectedRows}
        columns={columns as ColumnDef<ProfileWorkspaceRow, unknown>[]}
        getRowId={row => row.id}
        onRowClick={row => {
          // A menu's closing click must not open an inspector above confirmation.
          if (row.id.startsWith('preview:') || hasRemovalIntent()) return;
          setPhotoSyncRowId(null);
          setSelected(row);
        }}
        onRowContextMenu={(row, event) => {
          // The table selects on right-click. A modal inspector would trap
          // focus underneath the context menu on narrow screens.
          if (modalInspector) setSelected(null);
          if (row.id.startsWith('preview:')) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        getContextMenuItems={getContextMenuItems}
        rowMode='compact'
        containerClassName={cn('min-h-0 flex-1', styles.identityContainer)}
        minWidth='0'
        className={styles.table}
        isRowSelected={row =>
          !row.id.startsWith('preview:') && selected?.id === row.id
        }
        getRowClassName={row =>
          cn(
            'group/connection-row',
            row.id.startsWith('preview:') && 'cursor-default'
          )
        }
        emptyState={
          <TableEmptyState
            heading='No Profiles Yet'
            description='Add a profile or website to get started.'
          />
        }
      />
    </PageShell>
  );
}
