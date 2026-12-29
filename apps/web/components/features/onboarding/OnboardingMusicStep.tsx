'use client';

import { Button } from '@jovie/ui';
import Image from 'next/image';
import NextLink from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { trackSetupOnce } from '@/lib/analytics/signup-funnel-client';
import type { OnboardingCatalogPreview } from '@/lib/onboarding/catalog-preview';
import { fetchWithTimeoutResponse } from '@/lib/queries/fetch';
import { OnboardingStepHeading } from './OnboardingStepFrame';
import type { MusicStepView } from './onboardingMusicStepTurn';

export const MUSIC_STEP_TITLE = 'Is this you?';
const MUSIC_STEP_CONFIRM_LABEL = 'That’s Me';
/** Quiet way out, worded and cased as in the approved picture. */
const MUSIC_STEP_REJECT_LABEL = 'Not me';
/** A lookup still running after this long says so. */
export const MUSIC_STEP_SLOW_AFTER_MS = 4000;
const CONFIRM_DEADLINE_MS = 3000;

type Cover = {
  readonly id: string;
  readonly title: string;
  readonly artworkUrl: string;
};

/** Odd rows keep one cover in the middle; two sit side by side. */
const ROW_SIZES = [5, 3, 2, 1] as const;
const LOADING_SLOTS = ['far-left', 'left', 'middle', 'right', 'far-right'];

/** The newest cover sits in the middle and older ones step outward. */
export function arrangeCovers(
  catalog: OnboardingCatalogPreview | null | undefined
): readonly Cover[] {
  if (!catalog?.releases) return [];
  const covers = catalog.releases.flatMap(release =>
    release.artworkUrl
      ? [
          {
            id: release.id,
            title: release.title,
            artworkUrl: release.artworkUrl,
          },
        ]
      : []
  );
  const size = ROW_SIZES.find(count => covers.length >= count) ?? 0;
  const row: Cover[] = [];
  covers.slice(0, size).forEach((cover, index) => {
    if (index % 2 === 0 || size === 2) row.push(cover);
    else row.unshift(cover);
  });
  return row;
}

function describeCatalog(
  catalog: OnboardingCatalogPreview | null | undefined
): string | null {
  if (!catalog || catalog.total < 1) return null;
  const count = catalog.total.toLocaleString('en-US');
  const releases = `${count} ${catalog.total === 1 ? 'release' : 'releases'}`;
  if (!catalog.firstReleaseYear) return releases;
  return `${releases} ${catalog.total === 1 ? 'in' : 'since'} ${catalog.firstReleaseYear}`;
}

export interface OnboardingMusicStepProps extends MusicStepView {
  /** The reply is still arriving, so an answer has to wait. */
  readonly disabled?: boolean;
  /** Where the profile's owner signs in. Null when already signed in. */
  readonly signInHref: string | null;
  readonly onConfirm: () => void;
  readonly onReject: () => void;
}

/**
 * Step 2 of /start (JOV-17962): the artist's own covers and one question. It
 * carries JOV-9758, so real music is on screen before any price is.
 */
export function OnboardingMusicStep({
  artist,
  loading,
  conflict,
  unclaimed,
  disabled = false,
  signInHref,
  onConfirm,
  onReject,
}: OnboardingMusicStepProps) {
  const headingId = useId();
  const detailId = useId();
  const stepRef = useRef<HTMLElement>(null);
  const [slow, setSlow] = useState(false);

  // Step 1's field is gone, so the question itself takes focus.
  useEffect(() => {
    trackSetupOnce({ step: 'catalog_preview' });
    stepRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!loading) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), MUSIC_STEP_SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = disabled || loading || pending;

  useEffect(() => {
    if (!pending || !conflict) return;
    const timer = setTimeout(() => {
      setFailed(true);
      setPending(false);
    }, CONFIRM_DEADLINE_MS);
    return () => clearTimeout(timer);
  }, [pending, conflict]);

  async function proceed() {
    if (!artist || busy) return;
    if (!conflict && !unclaimed) return onConfirm();
    setPending(true);
    setFailed(false);
    try {
      if (conflict) {
        const { signOut } = await import('@/hooks/useJovieAuth');
        const url =
          'https://open.spotify.com/artist/' + encodeURIComponent(artist.id);
        const search = new URLSearchParams({
          starter_prompt: url,
          spotify_url: url,
        });
        const back = APP_ROUTES.START + '?' + search.toString();
        await signOut({
          redirectUrl:
            APP_ROUTES.SIGNIN + '?redirect_url=' + encodeURIComponent(back),
        });
        return;
      }
      const response = await fetchWithTimeoutResponse(
        APP_ROUTES.CLAIM_START + '?spotify=' + encodeURIComponent(artist.id),
        {
          headers: { 'X-Jovie-Onboarding': 'music' },
          redirect: 'error',
          timeout: CONFIRM_DEADLINE_MS,
        }
      );
      if (response.status !== 204) throw new Error('Claim unavailable');
      onConfirm();
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  const covers = arrangeCovers(artist?.catalog);
  const middle = covers[Math.floor(covers.length / 2)];
  const light = middle?.artworkUrl ?? artist?.imageUrl ?? null;
  const facts = describeCatalog(artist?.catalog);
  const waiting = slow ? 'Still looking on Spotify' : 'Finding your music';

  return (
    <section
      ref={stepRef}
      tabIndex={-1}
      aria-labelledby={headingId}
      aria-describedby={detailId}
      aria-busy={loading || undefined}
      className='relative flex w-full flex-col items-center px-4 pb-8 text-center outline-none focus-visible:shadow-none'
      data-testid='onboarding-music-step'
      data-onboarding-step='music'
      data-music-state={conflict ? 'conflict' : loading ? 'loading' : 'ready'}
      data-catalog-releases={artist?.catalog?.releases.length}
    >
      {light && !loading ? (
        <div aria-hidden='true' className='system-b-onboarding-music-light'>
          <Image src={light} alt='' fill sizes='20rem' unoptimized />
        </div>
      ) : null}
      <OnboardingStepHeading
        id={headingId}
        detailId={detailId}
        title={MUSIC_STEP_TITLE}
        detail={
          <span
            role='status'
            className='mx-auto line-clamp-2 max-w-xl text-balance tabular-nums'
          >
            {artist ? <bdi>{artist.name}</bdi> : null}
            {loading ? (
              <span className={artist && !slow ? 'sr-only' : undefined}>
                {artist ? `. ${waiting}` : waiting}
              </span>
            ) : conflict ? (
              ' is already on Jovie'
            ) : facts ? (
              `, ${facts}`
            ) : null}
          </span>
        }
      />

      <div className='system-b-onboarding-step-stage'>
        {loading ? (
          <div
            aria-hidden='true'
            className='system-b-onboarding-music-row'
            data-count={LOADING_SLOTS.length}
          >
            {LOADING_SLOTS.map(slot => (
              <span
                key={slot}
                className='skeleton motion-reduce:animate-none'
              />
            ))}
          </div>
        ) : covers.length > 0 ? (
          <ul
            aria-label='Releases'
            className='system-b-onboarding-music-row'
            data-count={covers.length}
          >
            {covers.map(cover => (
              <li key={cover.id} className='bg-surface-1'>
                <Image
                  src={cover.artworkUrl}
                  alt={cover.title}
                  fill
                  sizes='15rem'
                  unoptimized
                />
              </li>
            ))}
          </ul>
        ) : (
          <div className='system-b-onboarding-music-photo bg-surface-1 text-secondary-token'>
            {artist?.imageUrl ? (
              <Image
                src={artist.imageUrl}
                alt=''
                fill
                sizes='15rem'
                unoptimized
              />
            ) : (
              <span aria-hidden='true'>
                {artist?.name.trim().charAt(0).toUpperCase()}
              </span>
            )}
          </div>
        )}
      </div>

      {conflict && signInHref ? (
        <Button asChild className='min-w-32'>
          <NextLink href={signInHref}>Sign In</NextLink>
        </Button>
      ) : (
        <Button
          type='button'
          className='min-w-32'
          disabled={busy}
          onClick={proceed}
          data-testid='onboarding-music-confirm'
        >
          {failed
            ? 'Try Again'
            : conflict
              ? 'Switch Account'
              : MUSIC_STEP_CONFIRM_LABEL}
        </Button>
      )}
      <Button
        type='button'
        variant='ghost'
        size='sm'
        className='mt-3.5'
        disabled={busy}
        onClick={() => {
          trackSetupOnce({ step: 'catalog_preview', reason: 'not_me' });
          onReject();
        }}
        data-testid='onboarding-music-reject'
      >
        {MUSIC_STEP_REJECT_LABEL}
      </Button>
    </section>
  );
}
