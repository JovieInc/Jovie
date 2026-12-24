import { expect, test } from '@playwright/test';
import { waitForCookieCard } from '../e2e/utils/route-dom-cookie-card';
import { busyImg, markupKinds } from './route-dom-certification-support';

// Registered by the certification spec so the canonical screenshot runner
// exercises the complete overlay-on-proof contract without growing that spec.
export function registerOverlayOnProofFixtures(): void {
  test('overlay-on-proof: flags a consent banner over section media, not one clear of it', async ({
    page,
  }) => {
    const media = `<section data-pen-section="proof"><h2>Proof</h2><img src="${busyImg}" width="600" height="400" alt="Product" style="display:block"></section>`;
    const banner = (pos: string) =>
      `<aside style="position:fixed;${pos};width:500px;height:220px;background:#222">Cookies</aside>`;
    await page.setViewportSize({ width: 1000, height: 600 });
    expect(
      await markupKinds(
        page,
        `<main>${media}</main>${banner('left:0;bottom:0')}`
      )
    ).toContain('overlay-on-proof');
    expect(
      await markupKinds(
        page,
        `<main>${media}</main>${banner('left:0;bottom:0').replace('bottom:0', 'top:2000px')}`
      )
    ).not.toContain('overlay-on-proof');
  });

  // A 600x400 picture under a 300px bottom banner in a 600px viewport. The
  // frame shows its top 200px, which end above the banner.
  const framedProof = (frame: string, img = '') =>
    `<main style="margin:0"><section data-pen-section="proof" style="position:relative"><div style="${frame}"><img src="${busyImg}" width="600" height="400" alt="Product" style="display:block;${img}"></div></section></main>` +
    '<aside style="position:fixed;left:0;bottom:0;width:1000px;height:300px;background:#222">Cookies</aside>';

  test('overlay-on-proof: passes a picture its frame crops above the banner', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    expect(
      await markupKinds(page, framedProof('height:200px;overflow:hidden'))
    ).not.toContain('overlay-on-proof');
  });

  test('overlay-on-proof: flags a cropped picture whose visible part is covered', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    expect(
      await markupKinds(page, framedProof('height:380px;overflow:hidden'))
    ).toContain('overlay-on-proof');
  });

  test('overlay-on-proof: flags a covered absolute picture its unpositioned parent does not crop', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    expect(
      await markupKinds(
        page,
        framedProof(
          'height:200px;overflow:hidden',
          'position:absolute;top:0;left:0'
        )
      )
    ).toContain('overlay-on-proof');
  });

  // A small lead picture, then a later one, under a 150px bottom card in a
  // 1000x600 viewport. `room` is the page left below the later picture.
  const pageWithLater = (later: string, room: number) =>
    '<style>body,main,section,h1{margin:0}img{display:block}</style>' +
    `<main><section data-pen-section="hero"><h1 style="height:40px">Product</h1><img src="${busyImg}" width="200" height="100" alt="Lead"></section>` +
    `<section data-pen-section="later"><img src="${busyImg}" width="600" alt="Later" style="${later}"></section><div style="height:${room}px"></div></main>` +
    '<aside style="position:fixed;left:0;bottom:0;width:1000px;height:150px;background:#222">Cookies</aside>';

  test('overlay-on-proof: passes a later picture that scrolls clear, and puts the page back', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    expect(
      await markupKinds(page, pageWithLater('height:400px', 900))
    ).not.toContain('overlay-on-proof');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('overlay-on-proof: flags a later picture trapped at the bottom of the page', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    expect(
      await markupKinds(page, pageWithLater('height:400px', 100))
    ).toContain('overlay-on-proof');
  });

  test('overlay-on-proof: flags a later picture too tall for the free space', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    expect(
      await markupKinds(page, pageWithLater('height:480px', 900))
    ).toContain('overlay-on-proof');
  });

  test('overlay-on-proof: flags a covered lead picture even when it scrolls clear', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    const covered = `<img src="${busyImg}" width="600" height="400" alt="Lead">`;
    const card =
      '<div style="height:900px"></div></main><aside style="position:fixed;left:0;bottom:0;width:1000px;height:150px;background:#222">Cookies</aside>';
    const heading = '<h1 style="height:140px;margin:0">Product</h1>';
    // In the h1's section, after a clear picture.
    expect(
      await markupKinds(
        page,
        `<main><section data-pen-section="hero"><h1 style="margin:0">Product</h1><img src="${busyImg}" width="200" height="100" alt="Small" style="display:block">${covered}</section>${card}`
      )
    ).toContain('overlay-on-proof');
    // The first proof on the page, outside the h1's section.
    expect(
      await markupKinds(
        page,
        `<main><section data-pen-section="hero">${heading}</section><section data-pen-section="proof">${covered}</section>${card}`
      )
    ).toContain('overlay-on-proof');
  });

  test('overlay-on-proof: only warns about a covered picture that opted out', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    const warnings: string[] = [];
    const warn = console.warn;
    console.warn = message => warnings.push(String(message));
    try {
      expect(
        await markupKinds(
          page,
          framedProof('height:400px').replace(
            'style="height:400px"',
            'data-dom-certification="ignore" style="height:400px"'
          )
        )
      ).not.toContain('overlay-on-proof');
    } finally {
      console.warn = warn;
    }
    expect(warnings).toEqual([
      '[overlay-on-proof] warning only, opted out: blank has fixed chrome over Product in proof (27%)',
    ]);
  });

  test('cookie card: waits for a late card and fails a page where it never appears', async ({
    page,
  }) => {
    const open = async (script: string) => {
      await page.unrouteAll();
      await page.route('https://cookie-card.fixture.test/**', route =>
        route.fulfill({
          contentType: 'text/html',
          body: `<main><h1>Product</h1></main><script>${script}</script>`,
        })
      );
      await page.goto('https://cookie-card.fixture.test/pricing');
    };
    await open(
      `setTimeout(() => document.body.insertAdjacentHTML('beforeend', '<aside data-testid="cookie-banner">Cookies</aside>'), 800)`
    );
    await waitForCookieCard(page);
    await expect(page.getByTestId('cookie-banner')).toBeVisible();

    await open('');
    await expect(waitForCookieCard(page, 500)).rejects.toThrow(
      '/pricing should show the cookie card, but it did not appear within 0.5s'
    );

    await open(`document.cookie = 'jv_cc_required=0'`);
    await waitForCookieCard(page, 1000);
  });
}
