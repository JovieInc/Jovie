/** Prove the guided onboarding canvas inside the authenticated app shell. */
export const SETUP_CAPTURE_ROUTE = '/app/setup';

export const SETUP_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/setup/SetupShellCanvas.tsx',
  'apps/web/app/app/(shell)/setup/SetupShellCanvas.stories.tsx',
  'apps/web/app/app/(shell)/setup/page.tsx',
  'apps/web/app/app/(shell)/shell-route-matches.ts',
  'apps/web/lib/app-shell/setup-mode-registry.ts',
  'apps/web/lib/app-shell/setup-mode-registry.test.ts',
  'apps/web/hooks/useAuthRouteConfig.ts',
]);

export async function applySetupVisualCapture(
  route,
  page,
  observed,
  actions,
  result
) {
  if (route !== SETUP_CAPTURE_ROUTE) return false;
  observed.requiredState = 'setup-shell-placeholder';
  actions.push('await-setup-shell-canvas');
  Object.assign(observed, await prepareSetupCapture(page));
  result.assertion.expectedOutcome =
    'The authenticated setup canvas placeholder renders inside the app shell.';
  return true;
}

export async function prepareSetupCapture(page, { timeout = 30_000 } = {}) {
  const visible = locator => locator.filter({ visible: true }).first();
  const canvas = visible(page.getByTestId('setup-shell-canvas'));
  await canvas.waitFor({ state: 'visible', timeout });
  // Quiet EmptyState uses a paragraph, not a heading role.
  await visible(
    canvas.getByText('Set up your profile', { exact: true })
  ).waitFor({ state: 'visible', timeout });
  return {
    state: 'setup-shell-placeholder',
    presentationOnly: true,
  };
}
