import { expect, type Page, test } from '@playwright/test';
import { inspectRouteDom } from '../e2e/utils/route-dom-detector';

const field = (height: number) =>
  `<input id="handle" name="handle" placeholder="yourname" style="box-sizing:border-box;width:100%;height:${height}px;padding:0 12px;border:1px solid #2f2f35;border-radius:999px;background:#0b0b0d;color:#fff">`;
const submit =
  '<button type="submit" style="flex-shrink:0;min-height:28px;padding:0 10px;border:0;border-radius:999px;background:#eee;font-size:12px">Claim your profile</button>';
const hiddenLabel =
  '<label for="handle" style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">Your handle</label>';
// The homepage close (.hv3-claim): a framed flex row whose `> div` children grow.
const claimBar = (inner: string, width = 460) =>
  `<main><section><h2>Claim your name on Jovie.</h2><form method="get" action="/start" style="display:flex;align-items:center;gap:8px;width:${width}px;padding:6px;border-radius:14px;background:#141416;box-shadow:inset 0 0 0 1px #2a2a2e">${inner}</form></section></main>`;
const grow = (inner: string) =>
  `<div style="position:relative;width:100%;flex:1;min-width:0">${inner}</div>`;

const misfits = async (page: Page, html: string) => {
  await page.setContent(html);
  const snapshot = await inspectRouteDom(page, { surface: 'marketing' });
  return snapshot.findings
    .filter(finding => finding.kind === 'control-group-misfit')
    .map(finding => finding.message);
};

// Registered by the certification spec so the canonical screenshot runner
// proves the control-group contract without growing that spec.
export function registerControlGroupFixtures(): void {
  test('control-group-misfit: reproduces the 2026-11-28 homepage claim bar', async ({
    page,
  }) => {
    // An empty hidden-input wrapper takes half the row; the 32px field sits
    // beside a 28px button.
    const messages = await misfits(
      page,
      claimBar(
        `${grow('<input type="hidden" name="starter_prompt" value="claim">')}${hiddenLabel}${grow(field(32))}${submit}`
      )
    );
    expect(messages.some(message => message.includes('empty before'))).toBe(
      true
    );
    expect(messages.some(message => message.includes('32px tall'))).toBe(true);
  });

  test('control-group-misfit: passes the same bar with the controls filling it', async ({
    page,
  }) => {
    expect(
      await misfits(
        page,
        claimBar(
          `<input type="hidden" name="starter_prompt" value="claim">${hiddenLabel}${grow(field(28))}${submit}`
        )
      )
    ).toEqual([]);
  });

  test('control-group-misfit: passes a pill whose borderless field shares the frame', async ({
    page,
  }) => {
    const borderless =
      '<input name="handle" style="flex:1;min-width:0;height:40px;border:0;background:transparent;color:#fff">';
    expect(
      await misfits(
        page,
        claimBar(
          `<span style="color:#999">jov.ie/</span>${borderless}${submit}`
        )
      )
    ).toEqual([]);
  });

  test('control-group-misfit: ignores a phone bar that stacks the button under the field', async ({
    page,
  }) => {
    const stacked = claimBar(
      `${hiddenLabel}<div style="flex-basis:100%">${field(44)}</div>${submit.replace('flex-shrink:0', 'flex-shrink:0;width:100%')}`,
      340
    ).replace('align-items:center', 'align-items:center;flex-wrap:wrap');
    expect(await misfits(page, stacked)).toEqual([]);
  });
}
