import { expect, test } from '@playwright/test';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { inspectRouteDom } from '../e2e/utils/route-dom-detector';
import { expectDeliberateRed } from './route-dom-certification-support';

export function registerClassificationFixtures(): void {
  const decoratedPhone = `<figure class="official-iphone-frame" data-device="official-iphone" style="margin:0;width:240px;height:480px;box-shadow:0 0 4px #000;border-radius:24px">
    <div class="official-iphone-frame__screen" style="width:220px;height:440px;border:1px solid;border-radius:20px"></div>
  </figure>`;

  test('treats only the direct canonical phone screen as composed anatomy', async ({
    page,
  }) => {
    await page.setContent(`<main>${decoratedPhone}</main>`);
    const snapshot = await inspectRouteDom(page, { surface: 'marketing' });
    expect(snapshot.findings.map(finding => finding.kind)).not.toContain(
      'nested-decorative-surface'
    );
    await page.locator('.official-iphone-frame__screen').evaluate(screen => {
      const wrapper = document.createElement('div');
      screen.before(wrapper);
      wrapper.append(screen);
    });
    await expectDeliberateRed(page, 'marketing', 'nested-decorative-surface');
  });

  test('treats the MarketingDevice screen inside its body as device anatomy', async ({
    page,
  }) => {
    const marketingDevice = `<figure class="marketing-device" aria-label="Device" style="margin:0"><div class="marketing-device__body" style="width:240px;height:504px;box-shadow:0 40px 120px #000;border-radius:38px"><div class="marketing-device__screen" style="width:226px;height:490px;border:1px solid;border-radius:32px"></div></div></figure>`;
    await page.setContent(`<main>${marketingDevice}</main>`);
    const snapshot = await inspectRouteDom(page, { surface: 'marketing' });
    expect(snapshot.findings.map(finding => finding.kind)).not.toContain(
      'nested-decorative-surface'
    );
    // Only the direct screen is anatomy: a card slipped between them is not.
    await page.locator('.marketing-device__screen').evaluate(screen => {
      const wrapper = document.createElement('div');
      screen.before(wrapper);
      wrapper.append(screen);
    });
    await expectDeliberateRed(page, 'marketing', 'nested-decorative-surface');
  });

  test('rejects an extra decorative card around the canonical phone', async ({
    page,
  }) => {
    await page.setContent(
      `<main><div id="outer-card" style="border:1px solid;border-radius:28px;width:260px;height:500px">${decoratedPhone}</div></main>`
    );
    const snapshot = await inspectRouteDom(page, { surface: 'marketing' });
    expect(
      snapshot.findings
        .filter(finding => finding.kind === 'nested-decorative-surface')
        .map(finding => finding.elements)
    ).toEqual([['div#outer-card', 'figure']]);
  });

  test('uses the route recipe for a sanctioned closing display heading', async ({
    page,
  }) => {
    await page.setContent(
      `<main><section><h1 style="font-size:38.4px">Hero</h1></section><section data-pen-contract="${MARKETING_PEN_CONTRACT_IDS.shell.footerCta}" data-marketing-variant="final-single-claim"><h2 style="font-size:40px">Claim your profile</h2></section></main>`
    );
    const snapshot = await inspectRouteDom(page, {
      surface: 'marketing',
      routePath: '/artist-profiles',
    });
    expect(snapshot.findings.map(finding => finding.kind)).not.toContain(
      'heading-hierarchy-inversion'
    );
    await expectDeliberateRed(page, 'marketing', 'heading-hierarchy-inversion');
  });

  test('reports a clamp-hidden final word only as clipping', async ({
    page,
  }) => {
    await page.setContent(
      '<main><section><h2 style="font:20px/1.2 monospace;width:6ch;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden">aa bb cc dd ee</h2></section></main>'
    );
    const snapshot = await inspectRouteDom(page, { surface: 'marketing' });
    const kinds = snapshot.findings.map(finding => finding.kind);
    expect(kinds).toContain('clipped-heading');
    expect(kinds).not.toContain('orphaned-line');
  });

  test('excludes a final word outside an ancestor clipping box', async ({
    page,
  }) => {
    await page.setContent(
      '<main><section style="height:48px;overflow:clip"><h2 style="margin:0;font:20px/1.2 monospace;width:6ch">aa bb cc dd ee</h2></section></main>'
    );
    const snapshot = await inspectRouteDom(page, { surface: 'marketing' });
    expect(snapshot.findings.map(finding => finding.kind)).not.toContain(
      'orphaned-line'
    );
  });
}
