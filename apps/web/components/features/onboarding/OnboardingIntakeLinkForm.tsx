'use client';

// @coverage-via apps/web/components/features/onboarding/OnboardingIntakeLinkForm.test.tsx
import { Button, Input } from '@jovie/ui';
import { useState } from 'react';
import { useOnboardingClaimRetry } from '@/hooks/useOnboardingClaimHandoff';
import {
  socialPlatformForUrl,
  writePostKeepEnrichmentNotes,
} from '@/lib/onboarding/post-keep-enrichment-notes';
import { initialEnrichmentChipState } from './chatProposeNextStepCardModel';

/**
 * Signed-in waitlist requests need one public link before the claim can save
 * them (JOV-17919). The box sits under the line that asks for it, and saving
 * re-runs the claim with the link instead of leaving the card with no action.
 */
export function OnboardingIntakeLinkForm() {
  const retryClaim = useOnboardingClaimRetry();
  const [urlDraft, setUrlDraft] = useState(
    () => initialEnrichmentChipState().urlDraft
  );
  const [invalidHint, setInvalidHint] = useState<string | null>(null);

  const saveLink = () => {
    const trimmed = urlDraft.trim();
    const platform = trimmed ? socialPlatformForUrl(trimmed) : null;
    if (!platform) {
      setInvalidHint('Use an Instagram or TikTok profile link.');
      return;
    }
    writePostKeepEnrichmentNotes({ platform, socialUrl: trimmed });
    setInvalidHint(null);
    retryClaim();
  };

  return (
    <form
      className='mt-3 space-y-2'
      data-testid='onboarding-intake-link-form'
      onSubmit={event => {
        event.preventDefault();
        saveLink();
      }}
    >
      <Input
        inputSize='sm'
        type='url'
        inputMode='url'
        autoComplete='url'
        name='onboarding-intake-social-url'
        label='Profile Link'
        placeholder='https://www.instagram.com/you'
        value={urlDraft}
        {...(invalidHint
          ? { validationState: 'invalid' as const, helpText: invalidHint }
          : {})}
        data-testid='onboarding-intake-social-url'
        data-1p-ignore
        onChange={event => {
          setUrlDraft(event.target.value);
          if (invalidHint) setInvalidHint(null);
        }}
      />
      <Button
        type='submit'
        size='sm'
        data-testid='onboarding-intake-social-url-save'
      >
        Save Request
      </Button>
    </form>
  );
}
