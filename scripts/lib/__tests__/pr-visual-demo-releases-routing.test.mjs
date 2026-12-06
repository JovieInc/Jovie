import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('demo Work list surface route', () => {
  it.each([
    'apps/web/components/features/demo/DemoReleasesExperience.tsx',
    'apps/web/components/features/demo/mock-release-data.ts',
    'apps/web/components/features/release/ActionDial.tsx',
    'apps/web/lib/dial/dial-layout.ts',
    'apps/web/components/features/demo/DemoShowcaseSurface.tsx',
    'apps/web/lib/db/queries/analytics.ts',
    'apps/web/lib/discography/types.ts',
  ])('captures the releases showcase for %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toContain('/demo/showcase/releases');
    expect(result).not.toHaveProperty('missingCoverage');
  });
});

describe('dashboard nav surface route', () => {
  it.each([
    'apps/web/components/features/dashboard/dashboard-nav/config.ts',
    'apps/web/lib/app-shell/HeaderSearchFieldLazy.tsx',
    'apps/web/lib/app-shell/ConnectedTasksNavCount.tsx',
    'apps/web/lib/app-shell/withTasksCount.tsx',
    'apps/web/components/features/dashboard/dashboard-nav/NavSectionLabel.stories.tsx',
    'apps/web/components/features/dashboard/dashboard-nav/TasksNavCount.states.stories.tsx',
  ])('captures the loaded shell for %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toContain('/app/chat');
    expect(result).not.toHaveProperty('missingCoverage');
  });
});

describe('checkout success surface route', () => {
  it.each([
    'apps/web/app/billing/success/checkout-success-state.ts',
    'apps/web/app/billing/success/page.tsx',
    'apps/web/app/billing/success/use-checkout-confirmation.ts',
    'apps/web/app/api/billing/checkout-session/route.ts',
    'apps/web/lib/stripe/client.ts',
  ])('captures the billing receipt for %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toContain('/billing/success');
    expect(result).not.toHaveProperty('missingCoverage');
  });
});

describe('design studio, insights and decision card surface routes', () => {
  it.each([
    [
      'apps/web/app/app/(shell)/library/CreatorDocumentsWorkspace.tsx',
      '/renders/surfaces/document-editor',
    ],
    [
      'apps/web/app/app/(shell)/library/DocumentEditorHeader.stories.tsx',
      '/renders/surfaces/document-editor',
    ],
    [
      'apps/web/app/app/(shell)/library/DocumentVersionStrip.stories.tsx',
      '/renders/surfaces/document-editor',
    ],
    [
      'apps/web/app/api/library/documents/[id]/revisions/route.ts',
      '/renders/surfaces/document-editor',
    ],
    [
      'apps/web/lib/rich-text/release-mention.ts',
      '/renders/surfaces/document-editor',
    ],
    [
      'apps/web/lib/design-studio/library-preview.tsx',
      '/demo/showcase/shell-library',
    ],
    [
      'apps/web/components/features/dashboard/insights/InsightsPanel.tsx',
      '/demo/showcase/analytics',
    ],
    [
      'apps/web/components/features/admin/decision-card/DecisionCard.tsx',
      '/iframe.html?id=features-admin-hud-ovieinbox--full-queue&viewMode=story',
    ],
  ])('captures %s on %s', (file, route) => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toContain(route);
    expect(result).not.toHaveProperty('missingCoverage');
  });
});
