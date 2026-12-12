import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { OVERLAY_PARITY_VIEWPORTS } from './marketing-optical-grid-overlay';
import {
  collectMarketingOpticalGrid,
  evaluateMarketingOpticalRoute,
  type OpticalViewport,
} from './route-dom-marketing-optical-grid';

export function registerMarketingOpticalGridFixtures() {
  test('certifies every marketing route optical-grid receipt on /smart-links at phone and desktop', async ({
    page,
  }) => {
    const receipts: NonNullable<OpticalViewport>[] = [];
    for (const viewport of OVERLAY_PARITY_VIEWPORTS) {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await page.goto('/smart-links');
      await expect(
        page.locator('[data-marketing-grid] > [data-marketing-grid-overlay]')
      ).toHaveCount(0);

      const receipt = await collectMarketingOpticalGrid(page);
      if (!receipt) throw new Error('/smart-links optical grid was not found');
      expect(receipt.sample.overlay).toHaveLength(viewport.columns);
      await expect(
        page.locator('[data-marketing-grid-test-overlay="true"]')
      ).toHaveCount(0);
      receipts.push(receipt);
    }

    const measured = evaluateMarketingOpticalRoute(
      '/smart-links',
      receipts,
      {}
    );
    expect(measured.status).toBe('measured');
    expect(measured.findings).toEqual([]);
    expect(measured.blocked).toEqual([]);

    const [phone, desktop] = receipts;
    if (!phone || !desktop)
      throw new Error('Phone and desktop optical-grid receipts are required');
    const missingOverlay = {
      ...desktop,
      sample: { ...desktop.sample, overlay: [] },
    };
    const incomplete = evaluateMarketingOpticalRoute(
      '/smart-links',
      [phone, missingOverlay],
      {}
    );
    expect(incomplete.status).toBe('incomplete');
    expect(incomplete.blocked).toContainEqual({
      rule: 'optical-grid-receipt-incomplete',
      detail: '/smart-links',
    });
  });

  test('deliberate-red: measures loaded ink and blocks new or transplanted route grid drift', async ({
    page,
  }) => {
    const font = readFileSync('public/fonts/Satoshi-Latin.woff2').toString(
      'base64'
    );
    await page.setContent(`<html class="dark" lang="en"><style>
      @font-face{font-family:Satoshi;src:url(data:font/woff2;base64,${font});font-weight:300 900}
      body{margin:0;color-scheme:dark}
      main{--ds-public-content-max:1200px;--marketing-grid-baseline:0.25rem;--marketing-grid-columns:2;position:relative;
        width:min(1200px,calc(100% - 32px));margin:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:16px}
      section,aside{display:grid;grid-column:1/-1;column-gap:inherit}
      section{grid-template-columns:subgrid}
      div{grid-column:1/2}
      aside{position:absolute;inset:0;pointer-events:none;grid-template-columns:repeat(2,minmax(0,1fr))}
      h1{margin:0;font:680 48px/48px Satoshi,serif} h1 span{display:block}
    </style>
    <main data-marketing-grid><section data-marketing-grid-band>
      <div data-marketing-grid-cell="intro"><h1 data-marketing-display><span>Find the beat</span></h1></div>
    </section><template data-marketing-grid-overlay-template><aside data-marketing-grid-overlay aria-hidden="true">
      <span data-marketing-grid-column></span><span data-marketing-grid-column></span>
    </aside></template></main></html>`);
    const ink = page.locator('h1 span');
    await ink.evaluate(async element => {
      await document.fonts.ready;
      const canvas = document.createElement('canvas').getContext('2d');
      if (!canvas) throw new Error('missing 2d canvas');
      canvas.font = '680 48px Satoshi';
      element.style.transform = `translateX(${canvas.measureText('F').actualBoundingBoxLeft}px)`;
      element.dataset.marketingDisplayMeasured = 'true';
    });

    await page.setViewportSize({ width: 390, height: 844 });
    const phone = await collectMarketingOpticalGrid(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const wide = await collectMarketingOpticalGrid(page);
    await expect(page.locator('[data-marketing-grid-overlay]')).toHaveCount(0);
    const route = '/synthetic-optical-grid';
    expect(evaluateMarketingOpticalRoute(route, [phone, wide])).toEqual({
      status: 'measured',
      findings: [],
      blocked: [],
    });
    expect(evaluateMarketingOpticalRoute(route, [phone, null]).status).toBe(
      'incomplete'
    );
    expect(evaluateMarketingOpticalRoute(route, [null, null]).status).toBe(
      'unmeasured'
    );
    expect(evaluateMarketingOpticalRoute(route, [null, null], {}).status).toBe(
      'incomplete'
    );

    await ink.evaluate(element => {
      element.style.transform += ' translateX(3px)';
    });
    const moved = await collectMarketingOpticalGrid(page);
    const measurements = [phone, moved];
    const report = evaluateMarketingOpticalRoute(route, measurements);
    expect(report.blocked.map(finding => finding.rule)).toEqual([
      'optical-grid-ink-left-drift',
    ]);
    const [finding] = report.blocked;
    if (!finding) throw new Error('missing deliberate red');
    const known = { [`dark|${finding.rule}|${finding.detail}`]: 1 };
    expect(
      evaluateMarketingOpticalRoute(route, measurements, known).blocked
    ).toEqual([]);
    expect(
      evaluateMarketingOpticalRoute(route, measurements, {
        'dark|optical-grid-ink-left-drift|1440w: other-cell:0': 1,
      }).blocked.map(finding => finding.rule)
    ).toEqual(['optical-grid-ink-left-drift', 'optical-grid-debt-must-shrink']);
    expect(
      evaluateMarketingOpticalRoute(route, [phone, wide], known).blocked.map(
        finding => finding.rule
      )
    ).toEqual(['optical-grid-debt-must-shrink']);

    await ink.evaluate(element => {
      delete element.dataset.marketingDisplayMeasured;
    });
    const unavailable = await collectMarketingOpticalGrid(page);
    const missing = evaluateMarketingOpticalRoute(route, [phone, unavailable], {
      'dark|optical-grid-ink-evidence-missing|1440w: intro:0': 1,
    });
    expect(missing.blocked.map(finding => finding.rule)).toContain(
      'optical-grid-ink-evidence-missing'
    );
  });
}
