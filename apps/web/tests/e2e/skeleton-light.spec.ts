import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';

// Exercise the production CSS without waiting for an actual request to stay pending.
const globals = readFileSync(join(__dirname, '../../app/globals.css'), 'utf8');
const tokens = readFileSync(
  join(__dirname, '../../styles/design-system.css'),
  'utf8'
);

for (const width of [390, 1440]) {
  for (const theme of ['light', 'dark']) {
    test(`one skeleton light at ${width} in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.setContent(`<!doctype html><html class="${theme}"><style>${tokens}
      ${globals}
      body {margin:0;background:var(--noir-ion-canvas)}
      main {display:grid;grid-template-columns:repeat(5,1fr);gap:10px}
      .skeleton {height:32px;border-radius:8px}
      </style><body><main>${'<div class="skeleton"></div>'.repeat(60)}</main>
      <section style="transform:translateZ(0)"><div class="skeleton"></div></section>
      <aside style="overflow:auto;height:32px"><div style="height:64px"></div><div class="skeleton"></div></aside>
      </body></html>`);
      await page.locator('aside').evaluate(el => {
        el.scrollTop = 64;
      });
      const blocks = page.locator('.skeleton');
      const geometry = () =>
        blocks.evaluateAll(nodes =>
          nodes.map(n => n.getBoundingClientRect().toJSON())
        );
      const initial = await geometry();
      const sample = async () => {
        const data = await sharp(await page.screenshot({ scale: 'css' }))
          .removeAlpha()
          .raw()
          .toBuffer();
        return initial.map(
          ({ x, y, width: w, height: h }) =>
            data[3 * (width * Math.floor(y + h / 2) + Math.floor(x + w / 2))]
        );
      };
      const phase = async (time: number) =>
        page.evaluate(t => {
          for (const a of document.getAnimations()) {
            a.pause();
            a.currentTime = t;
          }
        }, time);
      await phase(0);
      const base = await sample();
      const ios = await page.evaluate(() =>
        CSS.supports('-webkit-touch-callout', 'none')
      );
      await phase(1000);
      const middle = await sample();
      if (ios) expect(middle).toEqual(base);
      else {
        // Middle row, left / center / right, then transformed and scrolled shapes.
        expect(middle[27] - base[27]).toBeGreaterThan(2);
        for (const i of [25, 29, 60]) expect(middle[i]).toBe(base[i]);
        expect(middle[61]).toBeGreaterThan(base[61]);
        await phase(600);
        const early = await sample();
        expect(early[26]).toBeGreaterThan(early[28]);
        await phase(1400);
        const late = await sample();
        expect(late[28]).toBeGreaterThan(late[26]);
      }
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(
        ios ? 0 : 1
      );
      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await sample()).toEqual(base);
      expect(await geometry()).toEqual(initial);
      expect(await page.evaluate(() => document.getAnimations().length)).toBe(
        0
      );
    });
  }
}
