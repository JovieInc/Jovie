import type { StorybookConfig } from '@storybook/nextjs-vite';
import base from '../../.storybook/main';

/**
 * The design canvas builds whole screens only, with the catalog's own mocks
 * and framework. Literal paths keep the build under a minute.
 */
const config: StorybookConfig = {
  ...base,
  stories: [
    // The workflow puts coming/AppScreens.stories.tsx.tmpl here once the
    // changes in coming/prs.json are merged into its checkout.
    './*.stories.tsx',
    '../../.storybook/stories/download-page.stories.tsx',
    '../../.storybook/stories/onboarding-checkout-surface.stories.tsx',
    '../../components/features/demo/DemoReleaseLandingSurface.stories.tsx',
    '../../components/features/demo/DemoReleasePresaveSurface.stories.tsx',
    '../../components/homepage/v3/HeroProduct.stories.tsx',
    '../../.storybook/stories/release-plan-page.stories.tsx',
    '../../components/homepage/HomepageEditorial.stories.tsx',
    '../../components/organisms/PricingRecipeBody.stories.tsx',
    '../../components/features/auth/AuthLayout.stories.tsx',
    '../../components/features/onboarding/OnboardingChat.stories.tsx',
    '../../components/features/dashboard/organisms/onboarding-v2/OnboardingV2Steps.stories.tsx',
    '../../components/features/profile/PublicProfileFixture.stories.tsx',
    '../../components/features/profile/templates/ProfileDesktopSurface.stories.tsx',
    '../../components/features/profile/templates/ProfileCompactTemplate.stories.tsx',
    '../../components/features/opportunity-inbox/OpportunityInboxPageClient.stories.tsx',
    '../../components/features/dashboard/tasks/TasksPageClient.stories.tsx',
    '../../components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleasesView.stories.tsx',
    '../../components/features/dashboard/organisms/DashboardAudienceWorkspace.stories.tsx',
    '../../components/features/library/LibraryPage.stories.tsx',
    '../../components/jovie/JovieChat.stories.tsx',
    '../../components/jovie/release-calendar/ReleaseCalendar.stories.tsx',
    '../../components/organisms/AppShellFrame.stories.tsx',
    '../../components/organisms/UnifiedSidebar.stories.tsx',
    '../../components/organisms/AccountDashboard.stories.tsx',
  ],
  addons: [],
  typescript: { check: false, reactDocgen: false },
};

export default config;
