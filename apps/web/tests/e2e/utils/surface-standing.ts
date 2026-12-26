import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';

/**
 * Does a surface stand out from what is behind it?
 *
 * The rule in .claude/rules/ui.md is "if removing the element would cause no
 * visual change, it's an elevation bug", so this removes it and looks. Saved
 * pictures answered a different question (did anything move at all) and one that
 * went stale ejected a dozen good changes on 2026-12-25.
 *
 *   edge  its border or shadow can be seen
 *   fill  no visible edge, but its colour differs from what is behind it
 *   lost  taking its paint away changes nothing: nobody can see it
 */
export type Standing = 'edge' | 'fill' | 'lost';

/** A channel must move this far (of 255) before an eye could see it. */
const VISIBLE_DELTA = 3;
/** Fewer changed pixels than this is rendering noise, not a surface. */
const VISIBLE_PIXELS = 60;

const PROBE = 'data-surface-probe';
const NO_EDGE = 'border-color:transparent!important;box-shadow:none!important;';
const NO_PAINT = `${NO_EDGE}background:transparent!important;`;

export async function looksDifferent(
  before: Buffer,
  after: Buffer
): Promise<boolean> {
  const [left, right] = await Promise.all(
    [before, after].map(png =>
      sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    )
  );
  if (!left || !right) return true;
  if (left.info.width !== right.info.width) return true;
  if (left.info.height !== right.info.height) return true;
  let changed = 0;
  for (let at = 0; at < left.data.length; at += 3) {
    const moved = [0, 1, 2].some(
      channel =>
        Math.abs(
          (left.data[at + channel] ?? 0) - (right.data[at + channel] ?? 0)
        ) >= VISIBLE_DELTA
    );
    if (moved) changed += 1;
    if (changed >= VISIBLE_PIXELS) return true;
  }
  return false;
}

/** How every painted box inside `canvas` stands out, outermost first. */
export async function surfaceStandings(
  page: Page,
  canvas: Locator
): Promise<Standing[]> {
  const count = await canvas.evaluate((root, probe) => {
    const see = (color: string) =>
      color !== 'transparent' && !/(?:,|\/)\s*0(?:\.0+)?\)$/.test(color);
    // `shadow-none` can compute to a list of fully transparent shadows.
    const shadowed = (shadow: string) =>
      (shadow.match(/[a-z-]+\([^)]*\)|#[\da-f]+/gi) ?? []).some(see);
    let found = 0;
    for (const element of root.querySelectorAll('*')) {
      const box = element.getBoundingClientRect();
      if (box.width < 40 || box.height < 16) continue;
      const style = getComputedStyle(element);
      const painted =
        see(style.backgroundColor) ||
        Number.parseFloat(style.borderTopWidth) > 0 ||
        shadowed(style.boxShadow);
      if (painted) element.setAttribute(probe, String(found++));
    }
    return found;
  }, PROBE);
  const look = () => canvas.screenshot({ animations: 'disabled' });
  const without = async (index: number, css: string) => {
    const style = await page.addStyleTag({
      content: `[${PROBE}="${index}"]{${css}transition:none!important}`,
    });
    const shot = await look();
    await style.evaluate(node => (node as Element).remove());
    return shot;
  };
  const whole = await look();
  const standings: Standing[] = [];
  for (let index = 0; index < count; index += 1) {
    if (await looksDifferent(whole, await without(index, NO_EDGE)))
      standings.push('edge');
    else if (await looksDifferent(whole, await without(index, NO_PAINT)))
      standings.push('fill');
    else standings.push('lost');
  }
  return standings;
}
