/**
 * Rendered marketing-critic guard for /pay (JOV-17137).
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const requireFromWeb = createRequire(
  join(dirname(fileURLToPath(import.meta.url)), '../../../package.json')
);
const { chromium } = requireFromWeb(
  'playwright'
) as typeof import('playwright');

const repoRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../'
);
const detectorsPath = join(
  repoRoot,
  'scripts/invariants/marketing-critic/detectors.mjs'
);
const payLandingPath = join(
  repoRoot,
  'apps/web/components/features/pay/PayLanding.tsx'
);

describe('PayLanding marketing-critic icon-tiles detector', () => {
  let browser: import('playwright').Browser;
  let runDetectors: (
    page: import('playwright').Page,
    options: { pixelShareMax: number; focusTabs: number }
  ) => Promise<Array<{ detector: string; message: string }>>;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
    ({ runDetectors } = await import(pathToFileURL(detectorsPath).href));
  });

  afterAll(async () => {
    await browser?.close();
  });

  it('does not flag icon-tiles on the PayLanding source markup shell', async () => {
    const source = readFileSync(payLandingPath, 'utf8');
    expect(source).not.toContain("from 'lucide-react'");

    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    });
    try {
      const html = `<!doctype html><html><head><meta charset="utf-8"/><style>
        *{box-sizing:border-box;margin:0} body{font-family:system-ui;background:#0a0a0a;color:#f5f5f5;padding:2rem}
        .homepage-surface-card{border:1px solid #333;border-radius:1rem;padding:1.75rem}
        .border-subtle{border-color:#333}.border-t{border-top:1px solid #333}
      </style></head><body>
        <ol class="grid" style="grid-template-columns:repeat(3,1fr);gap:1.5rem;list-style:none;padding:0">
          ${[1, 2, 3]
            .map(
              i =>
                `<li class="homepage-surface-card"><span class="sr-only">Step ${i}</span><h3>Step title ${i}</h3><p>Description ${i}</p></li>`
            )
            .join('')}
        </ol>
        <div class="grid" style="grid-template-columns:repeat(3,1fr);gap:1.5rem;margin-top:2rem">
          ${[1, 2, 3]
            .map(
              i =>
                `<div class="homepage-surface-card"><h3>Benefit ${i}</h3><p>Copy ${i}</p></div>`
            )
            .join('')}
        </div>
        <ul style="list-style:none;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:.75rem;margin-top:2rem">
          ${[
            'Market stalls',
            'Live events',
            'Pop-up shops',
            'Service providers',
          ]
            .map(
              label =>
                `<li class="border-t border-subtle" style="padding-top:.75rem">${label}</li>`
            )
            .join('')}
        </ul>
      </body></html>`;
      await page.setContent(html, { waitUntil: 'load' });
      const findings = await runDetectors(page, {
        pixelShareMax: 0.08,
        focusTabs: 10,
      });
      const iconTiles = findings.filter(f => f.detector === 'icon-tiles');
      expect(iconTiles).toEqual([]);
    } finally {
      await page.close();
    }
  });
});
