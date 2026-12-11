'use client';

// @coverage-via apps/web/tests/unit/onboarding/OnboardingShell.sign-in-placement.test.tsx

import { Button } from '@jovie/ui';
import { type ReactNode, useId } from 'react';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import { ImageWithFallback } from '@/components/atoms/ImageWithFallback';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { JovieMarkElectric } from '@/components/molecules/JovieMarkSpark';
import {
  ONBOARDING_ENTRY_SUPPORT,
  ONBOARDING_ENTRY_TITLE,
  ONBOARDING_STARTER_SUGGESTIONS,
} from '@/lib/onboarding/empty-state';
import type { StartEntryProfile } from '@/lib/onboarding/start-entry-profile';
import { cn } from '@/lib/utils';

export type OnboardingEntryMode =
  | 'blank'
  | 'handle_entry'
  | 'prompt_handoff'
  | 'restoring_intent'
  | 'spotify_handoff';

interface OnboardingChatEmptyIntroProps {
  readonly mode: OnboardingEntryMode;
  readonly entryProfile?: StartEntryProfile | null;
  readonly composer?: ReactNode;
  /** Taken handle: focus the composer so the visitor can ask for another name. */
  readonly onTryAnotherName?: () => void;
  /**
   * Default (less-personalized) walkthrough for the blank entry — shown when
   * the visitor arrives with no homepage intent and no entry profile, so
   * /start never opens as a bare composer. Clicking a pill sends its prompt.
   */
  readonly onSuggestionSelect?: (prompt: string) => void;
}

const MAX_ENTRY_ICONS = 6;

function getHandleEntryCopy(entry: StartEntryProfile): {
  readonly title: string;
  readonly support: string;
} {
  switch (entry.status) {
    case 'claimable':
      return {
        title: 'Your page is ready',
        support: `We built jov.ie/${entry.handle} from your public links. Send the message below to claim it.`,
      };
    case 'claimed':
      return {
        title: 'This page is taken',
        support: `jov.ie/${entry.handle} is already claimed. If it's yours, sign in.`,
      };
    case 'available':
      return {
        title: `Claim jov.ie/${entry.handle}`,
        support: "Send the message below and I'll set up your page.",
      };
  }
}

/**
 * Compact identity row for `/start?handle=` (JOV-7753): the visitor's real
 * photo, name, and the links we found. For a prebuilt page, desktop shows the
 * full preview in the side rail instead, so the row is mobile-only there. A
 * taken handle has no rail preview, so its identity row shows everywhere.
 */
function EntryProfileCard({
  entry,
}: {
  readonly entry: Exclude<StartEntryProfile, { status: 'available' }>;
}) {
  const platforms =
    entry.status === 'claimable'
      ? entry.linkPlatforms.slice(0, MAX_ENTRY_ICONS)
      : [];

  return (
    <div
      className={cn(
        'mb-6 flex w-full max-w-88 items-center gap-3 rounded-2xl border border-subtle bg-surface-1 p-3 text-left',
        entry.status === 'claimable' && 'lg:hidden'
      )}
      data-testid='onboarding-entry-profile'
      data-entry-status={entry.status}
    >
      <ImageWithFallback
        src={entry.avatarUrl}
        alt=''
        width={56}
        height={56}
        fallbackVariant='avatar'
        className='h-14 w-14 shrink-0 rounded-full object-cover'
        fallbackClassName='h-14 w-14 shrink-0 rounded-full'
      />
      <div className='min-w-0 flex-1'>
        <p className='truncate text-mid font-semibold text-primary-token'>
          {entry.displayName}
        </p>
        <p className='truncate text-app text-secondary-token'>
          jov.ie/{entry.handle}
        </p>
        {entry.status === 'claimable' && entry.linkCount > 0 ? (
          <div className='mt-1.5 flex min-h-4 items-center gap-1.5 text-secondary-token'>
            {platforms.map(platform => (
              <SocialIcon
                key={platform}
                platform={platform}
                className='h-3.5 w-3.5'
                aria-hidden
              />
            ))}
            <span className='text-2xs'>
              {entry.linkCount === 1 ? '1 link' : `${entry.linkCount} links`}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function getEntryCopy(mode: Exclude<OnboardingEntryMode, 'blank'>): {
  readonly title: string;
  readonly support: string | null;
} {
  switch (mode) {
    case 'spotify_handoff':
    case 'prompt_handoff':
      return {
        title: 'Your first message',
        support: null,
      };
    case 'restoring_intent':
      return {
        title: 'Restoring your start',
        support: 'Checking the handoff from your last step.',
      };
    case 'handle_entry':
      return {
        title: ONBOARDING_ENTRY_TITLE,
        support: ONBOARDING_ENTRY_SUPPORT,
      };
  }
}

export function OnboardingChatEmptyIntro({
  mode,
  entryProfile,
  composer,
  onTryAnotherName,
  onSuggestionSelect,
}: OnboardingChatEmptyIntroProps) {
  const headingId = useId();

  if (mode === 'blank') {
    return (
      <section
        aria-labelledby={headingId}
        className='mx-auto my-auto flex w-full max-w-[45rem] flex-col gap-3 px-1'
        data-entry-mode={mode}
        data-testid='onboarding-empty-intro'
      >
        <h1
          id={headingId}
          className='text-balance text-lg font-medium text-primary-token'
        >
          {ONBOARDING_ENTRY_TITLE}
        </h1>
        {composer}
        {onSuggestionSelect ? (
          <div
            className='flex flex-wrap items-center gap-x-2 gap-y-4'
            data-testid='onboarding-starter-walkthrough'
          >
            {ONBOARDING_STARTER_SUGGESTIONS.map(suggestion => (
              <Button
                key={suggestion.label}
                type='button'
                variant='tertiary'
                size='sm'
                className='max-w-full whitespace-normal'
                data-testid='onboarding-starter-suggestion'
                data-suggestion-label={suggestion.label}
                onClick={() => onSuggestionSelect(suggestion.prompt)}
              >
                {suggestion.label}
              </Button>
            ))}
          </div>
        ) : null}
      </section>
    );
  }

  if (mode === 'handle_entry' && entryProfile) {
    const copy = getHandleEntryCopy(entryProfile);
    return (
      <div
        className='mx-auto flex w-full max-w-[45rem] flex-col items-center'
        data-entry-mode={mode}
        data-testid='onboarding-empty-intro'
      >
        {entryProfile.status === 'available' ? null : (
          <EntryProfileCard entry={entryProfile} />
        )}
        <div className='mb-6 text-center'>
          <h1 className='text-balance text-lg font-medium text-primary-token'>
            {copy.title}
          </h1>
          <p className='mx-auto mt-2 max-w-112 text-sm leading-6 text-secondary-token'>
            {copy.support}
          </p>
          {entryProfile.status === 'claimed' && onTryAnotherName ? (
            <Button
              type='button'
              variant='secondary'
              size='sm'
              className='mt-4'
              onClick={onTryAnotherName}
              data-testid='onboarding-entry-try-another-name'
            >
              Try Another Name
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const copy = getEntryCopy(mode);

  return (
    <div
      className='mx-auto flex w-full max-w-[45rem] flex-col items-center'
      data-entry-mode={mode}
      data-testid='onboarding-empty-intro'
    >
      {mode === 'restoring_intent' ? (
        <div
          aria-hidden='true'
          className='mb-4 text-primary-token opacity-[0.18]'
        >
          <BrandLogo size='splash' aria-hidden={true} />
        </div>
      ) : null}

      <div className='mb-6 text-center'>
        <h1 className='text-balance text-lg font-medium text-primary-token'>
          {copy.title}
        </h1>
        {copy.support ? (
          <p className='mt-2 text-sm leading-6 text-secondary-token'>
            {copy.support}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Start's blank composer gets its own ambient treatment rather than borrowing
 * the generic chat logo. It is absolutely positioned so the mark never takes
 * up layout space or shifts while the composer changes state.
 */
export function OnboardingComposerAmbientMark() {
  return (
    <div
      aria-hidden='true'
      className='pointer-events-none absolute inset-x-0 bottom-0 z-0 h-[20rem] overflow-hidden sm:h-[24rem]'
      data-testid='onboarding-start-ambient-mark'
    >
      <JovieMarkElectric
        size={560}
        idSeed='start-ambient-mark'
        settledSpark
        className='absolute left-1/2 top-[4.5rem] -translate-x-1/2 opacity-[0.22] [mask-image:linear-gradient(142deg,transparent_0%,black_28%,black_78%,transparent_100%)] sm:top-[3rem]'
      />
    </div>
  );
}
