// Onboarding and sign-in logic behind captured screens.
export const ONBOARDING_FILES = [
  // JOV-16685: alert growth validation hook wires ids/focus only; AlertGrowthLanding story captures pixels.
  'apps/web/components/features/alerts/useAlertGrowthValidation.ts',
  // Welcome chat returns the owned thread as JSON. Its route and onboarding
  // journey check the return, while the chat components remain capture inputs.
  'apps/web/app/api/onboarding/welcome-chat/route.ts',
  // JOV-17837: the presence-build tick returns JSON. The chat page that polls it
  // stays a capture input; presence-build.test.ts covers the route.
  'apps/web/app/api/onboarding/presence-build/route.ts',
  // Cron validates promotion evidence and writes aggregation results.
  'apps/web/lib/onboarding/promotion-gate.ts',
  'apps/web/lib/onboarding/script-aggregation.ts',
  // Post-auth navigation bookkeeping (window.location); no markup. Its
  // callers in components/features/auth/ are captured on /signin.
  'apps/web/lib/auth/same-document-redirect.ts',
  'apps/web/lib/mobile/session-auth.ts',
  // ONB-74/76: chat→AuthShell CTA bridge (subscribe/dispatch only). Compact
  // AuthShell + EmailCodeAuthForm callers are captured on /signin and /start.
  'apps/web/lib/auth/onboarding-auth-cta-bridge.ts',
  'apps/web/lib/auth/auth-shell-callbacks.ts',
  'apps/web/components/features/auth/useCompactOnboardingAuthNavCta.ts',
  'apps/web/components/features/auth/useCompactOnboardingAuthOauthCta.ts',
  // ONB-78: chat→optional Instagram/TikTok enrichment bridge + hook. No
  // markup; PostKeepEnrichmentChips / OnboardingChat callers paint on /start.
  'apps/web/lib/onboarding/onboarding-enrichment-cta-bridge.ts',
  'apps/web/components/features/onboarding/usePostKeepEnrichmentCtaBridge.ts',
  // Signup keeps going when Spotify search fails (degrade, not die). The /start
  // onboarding chat has no capture route yet. engine, the skip turn and the
  // search route are server logic; widget-events and the artifact helper carry
  // two copy strings, pinned by the OnboardingSpotifyArtistPickerCard and
  // OnboardingToolArtifacts unit tests.
  'apps/web/app/api/spotify/search/route.ts',
  'apps/web/components/features/onboarding/onboardingToolArtifactHelpers.ts',
  'apps/web/lib/chat/onboarding-script/engine.ts',
  'apps/web/lib/chat/onboarding-script/spotify-skip-turn.ts',
  'apps/web/lib/chat/onboarding-script/widget-events.ts',
  // ONB-74/76: auth-step free-text CTA parser (email / oauth / send / sign-in /
  // trouble). No markup; OnboardingChat + AuthShell unit tests pin behaviour.
  'apps/web/lib/chat/onboarding-script/auth-cta-intent.ts',
  // ONB-78: auth-step Instagram/TikTok expand free-text parser. No markup;
  // enrichment bridge + ChatProposeNextStepCard unit tests pin behaviour.
  'apps/web/lib/chat/onboarding-script/enrichment-cta-intent.ts',
  // JOV-17962: deleted with the step rail, so there is no story left to open.
  // The rail's own files still photograph the onboarding screens.
  'apps/web/components/features/onboarding/OnboardingStartStepRail.states.stories.tsx',
];
