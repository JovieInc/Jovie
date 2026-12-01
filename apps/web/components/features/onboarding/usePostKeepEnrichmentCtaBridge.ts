'use client';

import { useEffect } from 'react';
import type { EnrichmentStepCtaIntent } from '@/lib/chat/onboarding-script/enrichment-cta-intent';
import { subscribeOnboardingEnrichmentCta } from '@/lib/onboarding/onboarding-enrichment-cta-bridge';
import {
  isAllowedEnrichmentSocialUrl,
  type PostKeepSocialPlatform,
  writePostKeepEnrichmentNotes,
} from '@/lib/onboarding/post-keep-enrichment-notes';

type EnrichmentChipState = {
  readonly savedPlatform: PostKeepSocialPlatform | null;
  readonly savedSocialUrl: string | null;
};

type EnrichmentChipSetters = {
  readonly setSavedPlatform: (platform: PostKeepSocialPlatform) => void;
  readonly setSavedSocialUrl: (url: string | null) => void;
  readonly setUrlDraft: (draft: string) => void;
  readonly setUrlInvalidHint: (hint: string | null) => void;
  readonly setOpenPanel: (panel: 'social' | null) => void;
};

/**
 * ONB-78: chat free-text → optional Instagram / TikTok expand.
 * Subscribes while enrichment chips are mounted; reversible with the bridge.
 */
export function usePostKeepEnrichmentCtaBridge(
  state: EnrichmentChipState,
  setters: EnrichmentChipSetters
): void {
  const {
    setSavedPlatform,
    setSavedSocialUrl,
    setUrlDraft,
    setUrlInvalidHint,
    setOpenPanel,
  } = setters;

  useEffect(() => {
    return subscribeOnboardingEnrichmentCta(
      (intent: EnrichmentStepCtaIntent) => {
        if (intent.kind === 'open-social') {
          setOpenPanel('social');
          setUrlInvalidHint(null);
          return true;
        }
        if (intent.kind === 'platform') {
          const platform = intent.platform;
          const platformChanged =
            state.savedPlatform !== null && state.savedPlatform !== platform;
          setSavedPlatform(platform);
          const keepUrl =
            state.savedSocialUrl &&
            isAllowedEnrichmentSocialUrl(state.savedSocialUrl, platform)
              ? state.savedSocialUrl
              : null;
          if (!keepUrl && state.savedSocialUrl) {
            setSavedSocialUrl(null);
          }
          if (!keepUrl && (state.savedSocialUrl || platformChanged)) {
            setUrlDraft('');
          }
          writePostKeepEnrichmentNotes(
            keepUrl
              ? { platform, socialUrl: keepUrl }
              : state.savedSocialUrl
                ? { platform, socialUrl: null }
                : { platform }
          );
          setUrlInvalidHint(null);
          setOpenPanel('social');
          return true;
        }
        if (intent.kind === 'social-url') {
          setSavedPlatform(intent.platform);
          setSavedSocialUrl(intent.url);
          setUrlDraft(intent.url);
          writePostKeepEnrichmentNotes({
            platform: intent.platform,
            socialUrl: intent.url,
          });
          setUrlInvalidHint(null);
          setOpenPanel('social');
          return true;
        }
        return false;
      }
    );
  }, [
    setOpenPanel,
    setSavedPlatform,
    setSavedSocialUrl,
    setUrlDraft,
    setUrlInvalidHint,
    state.savedPlatform,
    state.savedSocialUrl,
  ]);
}
