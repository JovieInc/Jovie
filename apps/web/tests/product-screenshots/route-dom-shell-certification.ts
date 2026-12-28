// @queue-drift-baseline {"baseline":"apps/web/tests/product-screenshots/shell-material-baseline.json","semantic":"unreviewed"}
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { SCREENSHOT_VIEWPORTS } from '@/lib/screenshots/registry';
import { ROUTE_DOM_CERTIFICATION_SCHEMA } from '../e2e/utils/route-dom-detector';
import { inspectShellMaterial } from '../e2e/utils/shell-material-detector';
import { waitForHydration } from '../e2e/utils/smoke-test-utils';
import {
  certificationScope,
  deploymentId,
  exactBaseUrl,
  safeName,
  sourceGitSha,
  writeSnapshot,
} from './route-dom-certification-support';
import { certifyPaintedRules } from './route-dom-painted-ratchet';

// JOV-7710 / AM-017: the composed app shell's main plane (header + route
// content) is one material. Ratcheted per route like the marketing taste
// kinds; regenerate after fixes with UPDATE_SHELL_MATERIAL_BASELINE=1.
const shellMaterialRoutes = [
  '/demo',
  '/demo/audience',
  '/demo/showcase/analytics',
  '/demo/showcase/earnings',
  '/demo/showcase/links',
  '/demo/showcase/releases',
  '/demo/showcase/settings',
  '/demo/showcase/release-tracked-links',
] as const;
/** The same loaded screen at phone width, then back to desktop. */
const certifyPhone = async (page: Page, route: string) => {
  await page.setViewportSize(SCREENSHOT_VIEWPORTS.mobile);
  await page.waitForTimeout(500);
  const findings = await certifyPaintedRules(page, route, 'mobile', 'app');
  await page.setViewportSize(SCREENSHOT_VIEWPORTS.desktop);
  return findings;
};
const shellMaterialBaselinePath = path.resolve(
  'tests/product-screenshots/shell-material-baseline.json'
);

export function registerShellCertification(): void {
  // The profile-only scope has no shell screens to register.
  if (certificationScope === 'public-profile') return;
  test('certifies a single-material main plane on composed shell routes', async ({
    page,
  }, testInfo) => {
    test.setTimeout(10 * 60_000);
    const baseUrl = exactBaseUrl(testInfo);
    const baseline: Record<string, number> = JSON.parse(
      readFileSync(shellMaterialBaselinePath, 'utf8')
    );
    const update = process.env.UPDATE_SHELL_MATERIAL_BASELINE === '1';
    const next: Record<string, number> = {};
    const receipts: Array<Record<string, string | number>> = [];
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(SCREENSHOT_VIEWPORTS.desktop);
    for (const route of shellMaterialRoutes) {
      const response = await page.goto(route, {
        waitUntil: 'domcontentloaded',
        timeout: 90_000,
      });
      expect.soft(response?.status(), route).toBeLessThan(400);
      await expect(page.locator('main#main-content')).toBeVisible({
        timeout: 30_000,
      });
      await waitForHydration(page);
      await page.waitForTimeout(500);
      const report = await inspectShellMaterial(page);
      const paintedRules = {
        desktop: await certifyPaintedRules(page, route, 'desktop', 'app'),
        mobile: await certifyPhone(page, route),
      };
      expect.soft(report.plane, `${route} main plane`).not.toBeNull();
      const snapshotPath = `${safeName(route)}-desktop.json`;
      await writeSnapshot(path.join('shell', snapshotPath), {
        schemaVersion: ROUTE_DOM_CERTIFICATION_SCHEMA,
        sourceGitSha,
        deploymentUrl: baseUrl,
        route,
        viewport: 'desktop',
        state: 'default',
        plane: report.plane,
        findings: report.findings,
        paintedRules,
      });
      receipts.push({
        route,
        viewport: 'desktop',
        state: 'default',
        snapshotPath,
        findingCount: report.findings.length,
      });
      if (report.findings.length > 0) next[route] = report.findings.length;
      if (!update) {
        expect
          .soft(
            report.findings.length,
            `${route} nested surface materials: ${JSON.stringify(report.findings)}`
          )
          .toBeLessThanOrEqual(baseline[route] ?? 0);
      }
    }
    await writeSnapshot(path.join('shell', 'receipt.json'), {
      schemaVersion: ROUTE_DOM_CERTIFICATION_SCHEMA,
      capturedAt: new Date().toISOString(),
      certificationMode: 'local-production-build',
      deploymentUrl: baseUrl,
      deploymentId,
      sourceGitSha,
      routeCount: shellMaterialRoutes.length,
      receipts,
    });
    if (update) {
      await writeFile(
        shellMaterialBaselinePath,
        `${JSON.stringify(next, null, 2)}\n`
      );
    }
  });
}
