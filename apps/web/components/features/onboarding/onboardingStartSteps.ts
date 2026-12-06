import type { OnboardingProfileBuilderState } from './onboardingProfileRailState';

/**
 * Presentation-only /start journey steps (JOV-14243).
 * Mapped from existing profile-builder receipts. Does not change JOV-8051
 * interview order or adaptive question logic.
 */

/** Chat state wins once it knows anything; otherwise keep the entry preview. */
export function resolveOnboardingJourneyState(
  profileBuilderState: OnboardingProfileBuilderState,
  entryBuilderState: OnboardingProfileBuilderState
): OnboardingProfileBuilderState {
  const hasChatBuilderProgress =
    profileBuilderState.artist !== null ||
    profileBuilderState.artistConfirmed ||
    profileBuilderState.handle !== null ||
    profileBuilderState.handleConfirmed ||
    profileBuilderState.profileDraft != null;
  return hasChatBuilderProgress ? profileBuilderState : entryBuilderState;
}
export const ONBOARDING_START_STEPS = [
  {
    id: 'find',
    label: 'Find You',
    hint: 'Find your work by name, or paste a link.',
  },
  {
    id: 'claim',
    label: 'Choose Handle',
    hint: 'Choose the address people will use to find you.',
  },
  {
    id: 'live',
    label: 'Next Step',
    hint: 'Review your profile and confirm your access.',
  },
] as const;

export type OnboardingStartStepId =
  (typeof ONBOARDING_START_STEPS)[number]['id'];

export function hasOnboardingIdentity(
  state: OnboardingProfileBuilderState
): boolean {
  if (state.artistConfirmed || state.artist) return true;
  const draft = state.profileDraft;
  return Boolean(
    draft?.activeRole &&
      draft.activeRole !== 'artist' &&
      draft.selectedSource?.url
  );
}

/**
 * Derive the quiet step index from builder state already owned by the chat.
 * Find You → Choose Handle → Next Step.
 */
export function resolveOnboardingStartStepIndex(
  state: OnboardingProfileBuilderState
): number {
  if (state.handleConfirmed || state.profileDraft?.awaiting === 'review') {
    return 2;
  }
  if (hasOnboardingIdentity(state) || state.handle) {
    return 1;
  }
  return 0;
}
