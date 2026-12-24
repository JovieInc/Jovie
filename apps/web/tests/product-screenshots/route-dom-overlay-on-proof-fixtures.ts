import { expect, test } from '@playwright/test';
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
}
