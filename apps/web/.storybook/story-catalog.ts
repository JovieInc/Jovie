// Literal paths so the live-cert build stays bounded and statically analyzable.
export const LIVE_CERT_STORIES = [
  '../../../packages/ui/atoms/badge.stories.tsx',
  '../../../packages/ui/atoms/button.stories.tsx',
  '../../../packages/ui/atoms/Card.stories.tsx',
  '../../../packages/ui/atoms/switch.stories.tsx',
] as const;

export const FULL_CATALOG_STORIES = [
  // Local story matrices not tied to one component directory (JOV-2156).
  './stories/**/*.stories.@(js|jsx|ts|tsx|mdx)',
  // Forwarding modules have no local CSF metadata. Index the release route's
  // source stories in place of the component barrel.
  '../components/**/!(ReleaseLandingPage).stories.@(js|jsx|ts|tsx|mdx)',
  {
    directory: '../app/r',
    files: '[[]slug[]]/ReleaseLandingPage{,.states}.stories.tsx',
  },
  '../app/billing/cancel/CheckoutExitView.stories.tsx',
  '../app/billing/success/CheckoutSuccessClient.stories.tsx',
  '../app/billing/youtube-thumbnails/YoutubeThumbnailCheckoutClient.stories.tsx',
  '../app/claim/ClaimArtistSearch.stories.tsx',
  '../app/claim/page.stories.tsx',
  '../lib/playlist-drafts/document.stories.tsx',
  '../lib/playlist-drafts/drawer.stories.tsx',
  {
    directory: '../app/app',
    files: '[(]shell[)]/admin/playlist-drafts/page.states.stories.tsx',
  },
  '../app/claim/status/ClaimStatusScreen.stories.tsx',
  '../app/claim/status/CopyProofText.stories.tsx',
  '../app/claim/status/GetCodeForm.stories.tsx',
  '../app/claim/status/ProofForm.stories.tsx',
  '../app/onboarding/checkout/OnboardingCheckoutClient.stories.tsx',
  '../app/waitlist/ReturningAdmissionCheck.stories.tsx',
  '../app/desktop-auth/DesktopAuthPhoneStep.stories.tsx',
  {
    directory: '../app/drop',
    files: '[[]token[]]/not-found.stories.tsx',
  },
  {
    directory: '../app/app',
    files: '[(]shell[)]/DashboardLoadTracker.stories.tsx',
  },
  {
    directory: '../app/app',
    files: '[(]shell[)]/admin/investors/page.states.stories.tsx',
  },
  {
    directory: '../app/app',
    files: '[(]shell[)]/admin/investors/TokenCopyButton.stories.tsx',
  },
  {
    directory: '../app/app',
    files:
      '[(]shell[)]/admin/platform-connections/PlatformConnectionsClient.stories.tsx',
  },
  {
    directory: '../app/app',
    files: '[(]shell[)]/chat/ChatEntityRightPanelHost.stories.tsx',
  },
  {
    directory: '../app/app',
    files: '[(]shell[)]/library/kit-artboard/KitArtboard.stories.tsx',
  },
  // packages/ui atoms — highest-reuse surface; must enter Storybook
  // (Phase 2 visual-testing coverage; see docs/VISUAL_TESTING_POLICY.md).
  '../../../packages/ui/**/*.stories.@(js|jsx|ts|tsx|mdx)',
] as const;
