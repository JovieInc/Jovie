import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  designStudioItems,
  designStudioScreenshotScenarios,
} from '@/lib/design-studio/registry';
import { SCREENSHOT_SCENARIO_IDS } from '@/lib/screenshots/registry';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(TEST_DIR, '../../../../..');

function resolveComponentPath(componentPath: string): string {
  if (componentPath.startsWith('apps/web/')) {
    return resolve(REPO_ROOT, componentPath);
  }

  return resolve(REPO_ROOT, 'apps/web', componentPath);
}

describe('Design Studio registry', () => {
  it('uses unique item ids', () => {
    const ids = designStudioItems.map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('references existing screenshot scenarios', () => {
    for (const item of designStudioItems) {
      for (const scenarioId of item.screenshotScenarioIds) {
        expect(
          SCREENSHOT_SCENARIO_IDS.has(scenarioId),
          `${item.id} references missing screenshot scenario ${scenarioId}`
        ).toBe(true);
      }
    }
  });

  it('references existing component paths', () => {
    for (const item of designStudioItems) {
      expect(item.componentPaths.length).toBeGreaterThan(0);
      for (const componentPath of item.componentPaths) {
        expect(
          existsSync(resolveComponentPath(componentPath)),
          `${item.id} references missing component path ${componentPath}`
        ).toBe(true);
      }
    }
  });

  it('keeps curated screenshots tagged for marketing export', () => {
    expect(designStudioScreenshotScenarios.length).toBeGreaterThan(0);
    for (const scenario of designStudioScreenshotScenarios) {
      expect(scenario.consumers).toContain('marketing-export');
      expect(scenario.publicExportPath).toBeTruthy();
    }
  });
});
