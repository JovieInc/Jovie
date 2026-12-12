const SHARED_VIEW_CAPTURE_ROUTE = '/v/screen-cert';
const SHARED_VIEW_CAPTURE_FILES = new Set([
  'apps/web/app/api/views/[token]/route.ts',
  'apps/web/app/v/[token]/page.tsx',
  'apps/web/components/features/views/SharedViewPage.stories.tsx',
  'apps/web/components/features/views/SharedViewPage.tsx',
  'apps/web/lib/views/service.server.ts',
  'apps/web/lib/views/viewer-state.ts',
]);

export function routeSharedViewCapture(file, routes) {
  if (!SHARED_VIEW_CAPTURE_FILES.has(file)) return false;
  routes.add(SHARED_VIEW_CAPTURE_ROUTE);
  return true;
}

export async function assertSharedViewCapture(page, route, timeout) {
  if (route !== SHARED_VIEW_CAPTURE_ROUTE) return;
  await page
    .getByRole('heading', { name: 'Weekly streaming snapshot' })
    .waitFor({ state: 'visible', timeout });
  await page
    .getByTestId('view-renderer')
    .getByText('12,240', { exact: true })
    .waitFor({ state: 'visible', timeout });
  await page
    .getByTestId('view-signup-card')
    .getByRole('link', { name: 'Sign up' })
    .waitFor({ state: 'visible', timeout });
}
