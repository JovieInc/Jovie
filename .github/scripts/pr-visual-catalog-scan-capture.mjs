const ROUTE = '/app/dashboard/catalog-scan';
const SOURCE = 'apps/web/app/app/(shell)/dashboard/catalog-scan/';
const CAPTURE_FILES = new Set(
  ['CatalogScanForm.tsx', 'actions.ts', 'page.tsx'].map(file => SOURCE + file)
);

export function catalogScanCaptureRoute(file) {
  return CAPTURE_FILES.has(file) ? ROUTE : undefined;
}

export async function assertCatalogScanCapture(page, route) {
  if (route !== ROUTE) return;
  await page
    .getByRole('region', { name: 'Catalog Scan' })
    .getByRole('button', { name: 'Scan Catalog' })
    .waitFor({ state: 'visible', timeout: 30_000 });
}
