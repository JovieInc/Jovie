// @queue-drift-baseline {"baseline":"apps/web/tests/product-screenshots/route-dom-painted-baseline.json","semantic":"unreviewed"}
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { SCREENSHOT_VIEWPORTS } from '@/lib/screenshots/registry';
import {
  inspectPaintedRules,
  type PaintedRuleFinding,
  type PaintedSurface,
} from '../e2e/utils/route-dom-painted-rules';

/**
 * Painted design rules start as a ratchet: a page may not exceed the count it
 * had on the day the rule began, and a new page starts at zero.
 *
 * `shared` lists breaks that live in one shared primitive. They are recorded on
 * every page but never charged to it, because a page author cannot fix them.
 * Fix the primitive, delete its entry, and every page is held to the rule.
 *
 * Regenerate after a fix with UPDATE_ROUTE_DOM_PAINTED_BASELINE=1.
 */
interface PaintedBaseline {
  readonly shared: Readonly<Record<string, string>>;
  readonly routes: Readonly<Record<string, number>>;
}

const baselinePath = path.resolve(
  'tests/product-screenshots/route-dom-painted-baseline.json'
);
const update = process.env.UPDATE_ROUTE_DOM_PAINTED_BASELINE === '1';
const read = (): PaintedBaseline =>
  JSON.parse(readFileSync(baselinePath, 'utf8'));

export function overPaintedBaseline(
  prefix: string,
  findings: readonly PaintedRuleFinding[],
  baseline: PaintedBaseline
): { counts: Record<string, number>; over: string[] } {
  const counts: Record<string, number> = {};
  const example: Record<string, string> = {};
  for (const finding of findings) {
    if (`${finding.kind}:${finding.signature}` in baseline.shared) continue;
    const key = `${prefix}|${finding.kind}`;
    counts[key] = (counts[key] ?? 0) + 1;
    example[key] ??= `${finding.message} ${finding.elements[0] ?? ''}`;
  }
  const over = Object.entries(counts)
    .filter(([key, count]) => count > (baseline.routes[key] ?? 0))
    .map(
      ([key, count]) =>
        `${key}: ${count} > ${baseline.routes[key] ?? 0}. ${example[key]}`
    );
  return { counts, over };
}

/** Measure one painted page, hold it to the ratchet and return the findings. */
export async function certifyPaintedRules(
  page: Page,
  route: string,
  viewport: string,
  surface: PaintedSurface
): Promise<readonly PaintedRuleFinding[]> {
  const findings = await inspectPaintedRules(page, surface);
  const baseline = read();
  const prefix = `${route}|${viewport}`;
  const { counts, over } = overPaintedBaseline(prefix, findings, baseline);
  if (!update) {
    expect.soft(over, `${route} ${viewport} painted design rules`).toEqual([]);
    return findings;
  }
  const routes = Object.fromEntries(
    Object.entries({
      ...Object.fromEntries(
        Object.entries(baseline.routes).filter(
          ([key]) => !key.startsWith(`${prefix}|`)
        )
      ),
      ...counts,
    }).sort(([a], [b]) => a.localeCompare(b))
  );
  await writeFile(
    baselinePath,
    `${JSON.stringify({ shared: baseline.shared, routes }, null, 2)}\n`
  );
  return findings;
}

/** One loaded app screen at desktop, then phone width, then back to desktop. */
export async function certifyPaintedScreen(page: Page, route: string) {
  const desktop = await certifyPaintedRules(page, route, 'desktop', 'app');
  await page.setViewportSize(SCREENSHOT_VIEWPORTS.mobile);
  await page.waitForTimeout(500);
  const mobile = await certifyPaintedRules(page, route, 'mobile', 'app');
  await page.setViewportSize(SCREENSHOT_VIEWPORTS.desktop);
  return { desktop, mobile };
}
