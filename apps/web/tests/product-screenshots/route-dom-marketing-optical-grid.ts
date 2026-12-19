// @queue-drift-baseline {"baseline":"apps/web/tests/product-screenshots/route-dom-marketing-optical-grid.baseline.json","semantic":"shrink-only","id":"marketing-optical-grid-debt","check":"pnpm --filter @jovie/web exec playwright test --config=playwright.config.screenshots.ts tests/product-screenshots/route-dom-certification.spec.ts"}
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { evaluateRelationalGrid } from '../../../../scripts/component-rendered-invariant-policy.mjs';
import {
  mountTestOnlyMarketingGridOverlay,
  removeTestOnlyMarketingGridOverlay,
} from './marketing-optical-grid-overlay';
import {
  deploymentId,
  safeName,
  sourceGitSha,
  writeSnapshot,
} from './route-dom-certification-support';
import baseline from './route-dom-marketing-optical-grid.baseline.json';

async function readMarketingOpticalGrid(page: Page) {
  return page.evaluate(async () => {
    const roots = document.querySelectorAll<HTMLElement>(
      '[data-marketing-grid]'
    );
    if (roots.length === 0) return null;
    const [grid] = roots;
    if (!grid || roots.length !== 1)
      throw new Error('Expected one marketing optical grid');
    await document.fonts.ready;
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    const rect = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    const css = getComputedStyle(grid);
    const pixels = (length: string) => {
      const value = Number.parseFloat(length);
      if (length.endsWith('px')) return value;
      if (length.endsWith('rem')) {
        return (
          value *
          Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
        );
      }
      return null;
    };
    const columnStart = (element: Element) => {
      const start = getComputedStyle(element).gridColumnStart;
      return /^\d+$/.test(start) ? Number(start) : null;
    };
    const overlayTemplate = grid.querySelector<HTMLTemplateElement>(
      ':scope > template[data-marketing-grid-overlay-template]'
    );
    const temporaryOverlay = grid.querySelector(
      ':scope > [data-marketing-grid-overlay]'
    )
      ? undefined
      : overlayTemplate?.content.firstElementChild?.cloneNode(true);
    if (temporaryOverlay) grid.append(temporaryOverlay);
    const overlay = [
      ...grid.querySelectorAll(
        ':scope > [data-marketing-grid-overlay] > [data-marketing-grid-column]'
      ),
    ]
      .filter(column => column.getClientRects().length)
      .map(rect)
      .sort((a, b) => a.x - b.x);
    if (temporaryOverlay) grid.removeChild(temporaryOverlay);
    const children = [
      ...grid.querySelectorAll<HTMLElement>(
        ':scope > [data-marketing-grid-band] > *'
      ),
    ].map((child, index) => ({
      id: child.dataset.marketingGridCell ?? `cell-${index}`,
      box: rect(child),
      column: columnStart(child),
    }));
    const canvas = document.createElement('canvas').getContext('2d');
    const text = [
      ...grid.querySelectorAll<HTMLElement>(
        'h1,h2,h3,h4,h5,h6,p,figcaption,[data-marketing-grid-text]'
      ),
    ]
      .filter(element => element.getClientRects().length)
      .map((element, index) => {
        const cell = element.closest<HTMLElement>('[data-marketing-grid-cell]');
        const id = `${cell?.dataset.marketingGridCell ?? 'grid'}:${index}`;
        const top = rect(element).y;
        if (!element.hasAttribute('data-marketing-display')) {
          return { id, top, display: false };
        }
        const column = cell ? columnStart(cell) : null;
        const ink = element.querySelector(
          '[data-marketing-display-measured="true"]'
        );
        const node = ink?.firstChild;
        if (
          !canvas ||
          !ink ||
          node?.nodeType !== Node.TEXT_NODE ||
          !node.textContent
        ) {
          return { id, top, display: true, column, fontLoaded: false };
        }
        const raw = node.textContent;
        const trimmed = raw.trimStart();
        const glyph = new Intl.Segmenter(undefined, {
          granularity: 'grapheme',
        })
          .segment(trimmed)
          .containing(0)?.segment;
        if (!glyph)
          return { id, top, display: true, column, fontLoaded: false };
        const style = getComputedStyle(ink);
        const firstFace = style.fontFamily.split(',')[0]?.trim();
        const unquote = (family: string) =>
          family.replace(/^['"]|['"]$/g, '').toLowerCase();
        const prefix = `${style.fontStyle} ${style.fontWeight} ${style.fontSize}`;
        const fontLoaded = Boolean(
          firstFace &&
            [...document.fonts].some(
              face =>
                face.status === 'loaded' &&
                unquote(face.family) === unquote(firstFace)
            ) &&
            document.fonts.check(`${prefix} ${firstFace}`, glyph)
        );
        canvas.font = `${prefix} ${style.fontFamily}`;
        const range = document.createRange();
        const start = raw.length - trimmed.length;
        range.setStart(node, start);
        range.setEnd(node, start + glyph.length);
        return {
          id,
          top,
          display: true,
          column,
          fontLoaded,
          inkLeft:
            range.getBoundingClientRect().left -
            canvas.measureText(glyph).actualBoundingBoxLeft,
        };
      });
    const theme = document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light';
    return {
      theme,
      maxWidth: pixels(css.getPropertyValue('--ds-public-content-max').trim()),
      baseline: pixels(
        css.getPropertyValue('--marketing-grid-baseline').trim()
      ),
      sample: {
        viewportWidth: innerWidth,
        box: rect(grid),
        columnCount: Number(css.getPropertyValue('--marketing-grid-columns')),
        gutter: pixels(css.columnGap),
        overlay,
        children,
        text,
      },
    };
  });
}

export async function collectMarketingOpticalGrid(page: Page) {
  const testOverlay = await mountTestOnlyMarketingGridOverlay(page);
  try {
    return await readMarketingOpticalGrid(page);
  } finally {
    if (testOverlay.mounted) {
      await removeTestOnlyMarketingGridOverlay(page);
    }
  }
}

export type OpticalViewport = Awaited<
  ReturnType<typeof collectMarketingOpticalGrid>
>;
type RouteDebt = Readonly<Record<string, number>>;
const routeDebt: Readonly<Record<string, RouteDebt>> = baseline;

export function evaluateMarketingOpticalRoute(
  route: string,
  viewports: readonly OpticalViewport[],
  debt: RouteDebt | undefined = routeDebt[route]
) {
  const present = viewports.filter(view => view !== null);
  const first = present[0];
  if (!first && debt === undefined)
    return { status: 'unmeasured' as const, findings: [], blocked: [] };
  if (
    !first ||
    present.length !== viewports.length ||
    present.some(
      view =>
        view.theme !== 'dark' ||
        view.baseline !== first.baseline ||
        view.maxWidth !== first.maxWidth ||
        view.sample.overlay.length !== view.sample.columnCount
    )
  ) {
    const finding = { rule: 'optical-grid-receipt-incomplete', detail: route };
    return {
      status: 'incomplete' as const,
      findings: [finding],
      blocked: [finding],
    };
  }

  const findings = evaluateRelationalGrid({
    route,
    state: 'default',
    theme: first.theme,
    viewport: first.sample.viewportWidth,
    elements: first.sample.children.map(child => ({ ...child, align: 'left' })),
    optical: {
      maxWidth: first.maxWidth,
      baseline: first.baseline,
      samples: present.map(view => view.sample),
    },
  }).issues;
  const remaining = new Map(Object.entries(debt ?? {}));
  const blocked = findings.filter(({ rule, detail }) => {
    const key = `${first.theme}|${rule}|${detail}`;
    const budget = remaining.get(key) ?? 0;
    if (!rule.endsWith('-drift') || budget < 1) return true;
    remaining.set(key, budget - 1);
    return false;
  });
  for (const [key, budget] of remaining) {
    if (budget > 0)
      blocked.push({ rule: 'optical-grid-debt-must-shrink', detail: key });
  }
  return { status: 'measured' as const, findings, blocked };
}

export async function certifyMarketingOpticalRoute(
  route: string,
  viewports: readonly OpticalViewport[]
) {
  const result = evaluateMarketingOpticalRoute(route, viewports);
  await writeSnapshot(
    path.join('marketing', `${safeName(route)}-optical-grid.json`),
    {
      route,
      sourceGitSha,
      deploymentId,
      ...result,
    }
  );
  expect.soft(result.blocked, `${route} optical grid`).toEqual([]);
}
