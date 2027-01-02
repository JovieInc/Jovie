'use client';

// @coverage-via apps/web/tests/components/release-provider-matrix/MobileReleaseList.test.tsx

import { PlainButton } from '@jovie/ui';
import { memo, useCallback, useMemo } from 'react';
import { Icon } from '@/components/atoms/Icon';
import {
  SwipeToReveal,
  SwipeToRevealGroup,
} from '@/components/atoms/SwipeToReveal';
import {
  ShellListRowButton,
  ShellListRowDisclosureIcon,
} from '@/components/organisms/table';
import { TypeBadge } from '@/components/shell/TypeBadge';
import { copyReleaseFromMenu } from '@/features/dashboard/organisms/releases/release-actions';
import { mobileReleaseTokens } from '@/features/dashboard/tokens/mobile-tokens';
import {
  formatCompactReleaseArtistLine,
  formatReleaseArtistLine,
} from '@/lib/discography/formatting';
import { getReleaseTypeStyle } from '@/lib/discography/release-type-styles';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { cn } from '@/lib/utils';
import { shellReleaseRowTypography } from './shell-releases/ShellReleaseRow';
import { SCHEDULED_SMART_LINK_LOCK_LABEL } from './smart-link-gating';

type SmartLinkLockReason = 'scheduled' | 'cap' | null;

interface MobileReleaseListProps {
  readonly releases: ReleaseViewModel[];
  readonly artistName?: string | null;
  readonly onEdit: (release: ReleaseViewModel) => void;
  readonly onCopy?: (
    path: string,
    label: string,
    testId: string
  ) => Promise<string>;
  readonly canGenerateAlbumArt?: boolean;
  readonly onGenerateAlbumArt?: (release: ReleaseViewModel) => void;
  readonly onGeneratePitch?: (release: ReleaseViewModel) => void;
  readonly isSmartLinkLocked?: (releaseId: string) => boolean;
  readonly getSmartLinkLockReason?: (releaseId: string) => SmartLinkLockReason;
  readonly groupByYear?: boolean;
}

interface YearGroup {
  year: string;
  releases: ReleaseViewModel[];
}

/** Width of the revealed swipe action buttons (px) */
const SWIPE_ACTIONS_WIDTH = 256;

function groupReleasesByYear(releases: ReleaseViewModel[]): YearGroup[] {
  const groups = new Map<string, ReleaseViewModel[]>();

  for (const release of releases) {
    const rawYear = release.releaseDate
      ? new Date(release.releaseDate).getUTCFullYear()
      : null;
    const year =
      rawYear !== null && !Number.isNaN(rawYear)
        ? rawYear.toString()
        : 'Unknown';
    const group = groups.get(year);
    if (group) {
      group.push(release);
    } else {
      groups.set(year, [release]);
    }
  }

  return Array.from(groups.entries()).map(([year, yearReleases]) => ({
    year,
    releases: yearReleases,
  }));
}

function getLockIconName(
  isLocked: boolean,
  lockReason?: SmartLinkLockReason
): string {
  if (!isLocked) return 'Link2';
  return lockReason === 'scheduled' ? 'Clock' : 'Lock';
}

/** Swipe action buttons revealed on left-swipe */
const SwipeActions = memo(function SwipeActions({
  release,
  onEdit,
  onCopy,
  canGenerateAlbumArt,
  onGenerateAlbumArt,
  onGeneratePitch,
  isLocked,
  lockReason,
}: {
  readonly release: ReleaseViewModel;
  readonly onEdit: (release: ReleaseViewModel) => void;
  readonly onCopy?: (
    path: string,
    label: string,
    testId: string
  ) => Promise<string>;
  readonly canGenerateAlbumArt?: boolean;
  readonly onGenerateAlbumArt?: (release: ReleaseViewModel) => void;
  readonly onGeneratePitch?: (release: ReleaseViewModel) => void;
  readonly isLocked: boolean;
  readonly lockReason?: SmartLinkLockReason;
}) {
  const handleCopy = useCallback(() => {
    if (onCopy && !isLocked) {
      void copyReleaseFromMenu(release);
    }
  }, [onCopy, isLocked, release]);

  const lockedLabel = lockReason === 'scheduled' ? 'Not public' : 'Pro';
  const lockedAriaLabel =
    lockReason === 'scheduled'
      ? SCHEDULED_SMART_LINK_LOCK_LABEL
      : 'Smart link locked (Pro)';

  return (
    <div className='flex h-full items-stretch'>
      <PlainButton
        type='button'
        onClick={() => onEdit(release)}
        className={cn(
          mobileReleaseTokens.swipeActions.button,
          mobileReleaseTokens.swipeActions.edit
        )}
        aria-label={`Edit ${release.title}`}
      >
        <Icon name='PencilLine' className='h-4 w-4' aria-hidden='true' />
        <span className={mobileReleaseTokens.swipeActions.label}>Edit</span>
      </PlainButton>
      {canGenerateAlbumArt && onGenerateAlbumArt ? (
        <PlainButton
          type='button'
          onClick={() => onGenerateAlbumArt(release)}
          className={cn(
            mobileReleaseTokens.swipeActions.button,
            mobileReleaseTokens.swipeActions.edit
          )}
          aria-label={`Generate Album Art For ${release.title}`}
        >
          <Icon name='Sparkles' className='h-4 w-4' aria-hidden='true' />
          <span className={mobileReleaseTokens.swipeActions.label}>Art</span>
        </PlainButton>
      ) : null}
      {onGeneratePitch ? (
        <PlainButton
          type='button'
          onClick={() => onGeneratePitch(release)}
          className={cn(
            mobileReleaseTokens.swipeActions.button,
            mobileReleaseTokens.swipeActions.edit
          )}
          aria-label={`Generate pitch for ${release.title}`}
        >
          <Icon name='Sparkles' className='h-4 w-4' aria-hidden='true' />
          <span className={mobileReleaseTokens.swipeActions.label}>Pitch</span>
        </PlainButton>
      ) : null}
      <PlainButton
        type='button'
        onClick={handleCopy}
        disabled={isLocked || !onCopy}
        className={cn(
          mobileReleaseTokens.swipeActions.button,
          isLocked
            ? mobileReleaseTokens.swipeActions.locked
            : mobileReleaseTokens.swipeActions.link
        )}
        aria-label={
          isLocked ? lockedAriaLabel : `Copy smart link for ${release.title}`
        }
      >
        <Icon
          name={getLockIconName(isLocked, lockReason)}
          className='h-4 w-4'
          aria-hidden='true'
        />
        <span className={mobileReleaseTokens.swipeActions.label}>
          {isLocked ? lockedLabel : 'Link'}
        </span>
      </PlainButton>
    </div>
  );
});

function getReleaseYear(release: ReleaseViewModel): number | null {
  if (!release.releaseDate) return null;
  const year = new Date(release.releaseDate).getUTCFullYear();
  return Number.isNaN(year) ? null : year;
}

/** Single release row in the mobile list — Apple Music layout, Linear tokens */
const MobileReleaseRow = memo(function MobileReleaseRow({
  release,
  isFirst,
  artistName,
  onEdit,
  onCopy,
  canGenerateAlbumArt,
  onGenerateAlbumArt,
  onGeneratePitch,
  isSmartLinkLocked,
  getSmartLinkLockReason,
}: {
  readonly release: ReleaseViewModel;
  readonly isFirst: boolean;
  readonly artistName?: string | null;
  readonly onEdit: (release: ReleaseViewModel) => void;
  readonly onCopy?: (
    path: string,
    label: string,
    testId: string
  ) => Promise<string>;
  readonly canGenerateAlbumArt?: boolean;
  readonly onGenerateAlbumArt?: (release: ReleaseViewModel) => void;
  readonly onGeneratePitch?: (release: ReleaseViewModel) => void;
  readonly isSmartLinkLocked?: (releaseId: string) => boolean;
  readonly getSmartLinkLockReason?: (releaseId: string) => SmartLinkLockReason;
}) {
  const year = getReleaseYear(release);
  const artistLine = formatCompactReleaseArtistLine(
    release.artistNames,
    artistName,
    1
  );
  // ds-cert:credit-format - expose the full credit list when the row line
  // truncates to A and N more.
  const fullArtistLine = formatReleaseArtistLine(
    release.artistNames,
    artistName
  );
  const artistLineTitle =
    artistLine && fullArtistLine && artistLine !== fullArtistLine
      ? fullArtistLine
      : undefined;

  const typeStyle = getReleaseTypeStyle(release.releaseType);
  const isLocked = isSmartLinkLocked?.(release.id) ?? false;
  const lockReason = getSmartLinkLockReason?.(release.id) ?? null;

  return (
    <SwipeToReveal
      itemId={release.id}
      actionsWidth={SWIPE_ACTIONS_WIDTH}
      actions={
        <SwipeActions
          release={release}
          onEdit={onEdit}
          onCopy={onCopy}
          canGenerateAlbumArt={canGenerateAlbumArt}
          onGenerateAlbumArt={onGenerateAlbumArt}
          onGeneratePitch={onGeneratePitch}
          isLocked={isLocked}
          lockReason={lockReason}
        />
      }
      contentClassName='bg-transparent'
    >
      <ShellListRowButton
        type='button'
        onClick={() => onEdit(release)}
        density='spacious'
        className='flex w-full items-center gap-3 px-4 text-left'
        data-testid={`mobile-release-row-${release.id}`}
      >
        {/* Title + subtitle stacked — artwork hidden on mobile for density */}
        <div
          className='min-w-0 flex-1'
          data-testid={isFirst ? 'release-row' : undefined}
        >
          <div className='flex items-center gap-1.5'>
            {/* Keep the click target mounted when a long title truncates. */}
            <span
              title={release.title}
              className={cn(
                'min-w-0 truncate',
                shellReleaseRowTypography.titleClassName
              )}
            >
              {release.title}
            </span>
            {/* Release type badge */}
            <TypeBadge
              label={typeStyle.label}
              className={mobileReleaseTokens.row.typeBadge}
            />
          </div>
          <div className={shellReleaseRowTypography.subtitleClassName}>
            {artistLine && (
              <span title={artistLineTitle ?? undefined}>{artistLine}</span>
            )}
            {artistLine && year && (
              <span className={mobileReleaseTokens.row.dot}>{' \u00B7 '}</span>
            )}
            {year && <span className='tabular-nums'>{year}</span>}
          </div>
        </div>

        {/* Chevron indicator */}
        <ShellListRowDisclosureIcon
          className={mobileReleaseTokens.row.chevron}
        />
      </ShellListRowButton>
    </SwipeToReveal>
  );
});

/** Year group header */
function YearGroupHeader({
  year,
  count,
}: Readonly<{ year: string; count: number }>) {
  return (
    <div
      className={mobileReleaseTokens.groupHeader}
      data-testid={`mobile-release-group-${year}`}
    >
      <span className={mobileReleaseTokens.groupHeaderTitle}>{year}</span>
      <span className={mobileReleaseTokens.groupHeaderCount}>{count}</span>
    </div>
  );
}

/**
 * MobileReleaseList - Compact list view inspired by Apple Music layout
 * with Linear design tokens.
 *
 * Features:
 * - Full-width tap targets
 * - Artwork hidden for density; title + artist + year inline
 * - Release type shown as a colored pill badge
 * - Optional year grouping with sticky headers
 * - iOS-style swipe-to-reveal actions (Edit, Copy smart link)
 * - No horizontal scrolling
 */
export const MobileReleaseList = memo(function MobileReleaseList({
  releases,
  artistName,
  onEdit,
  onCopy,
  canGenerateAlbumArt,
  onGenerateAlbumArt,
  onGeneratePitch,
  isSmartLinkLocked,
  getSmartLinkLockReason,
  groupByYear = false,
}: MobileReleaseListProps) {
  const yearGroups = useMemo(
    () => (groupByYear ? groupReleasesByYear(releases) : null),
    [groupByYear, releases]
  );

  if (yearGroups) {
    return (
      <SwipeToRevealGroup>
        <div
          className={mobileReleaseTokens.list}
          data-testid='mobile-release-list'
        >
          {yearGroups.map((group, groupIndex) => (
            <div key={group.year}>
              <YearGroupHeader
                year={group.year}
                count={group.releases.length}
              />
              {group.releases.map((release, index) => (
                <MobileReleaseRow
                  key={release.id}
                  release={release}
                  isFirst={groupIndex === 0 && index === 0}
                  artistName={artistName}
                  onEdit={onEdit}
                  onCopy={onCopy}
                  canGenerateAlbumArt={canGenerateAlbumArt}
                  onGenerateAlbumArt={onGenerateAlbumArt}
                  onGeneratePitch={onGeneratePitch}
                  isSmartLinkLocked={isSmartLinkLocked}
                  getSmartLinkLockReason={getSmartLinkLockReason}
                />
              ))}
            </div>
          ))}
        </div>
      </SwipeToRevealGroup>
    );
  }

  return (
    <SwipeToRevealGroup>
      <div
        className={mobileReleaseTokens.list}
        data-testid='mobile-release-list'
      >
        {releases.map((release, index) => (
          <MobileReleaseRow
            key={release.id}
            release={release}
            isFirst={index === 0}
            artistName={artistName}
            onEdit={onEdit}
            onCopy={onCopy}
            canGenerateAlbumArt={canGenerateAlbumArt}
            onGenerateAlbumArt={onGenerateAlbumArt}
            onGeneratePitch={onGeneratePitch}
            isSmartLinkLocked={isSmartLinkLocked}
            getSmartLinkLockReason={getSmartLinkLockReason}
          />
        ))}
      </div>
    </SwipeToRevealGroup>
  );
});
