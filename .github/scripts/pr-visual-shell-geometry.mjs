import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SELECTORS = {
  sidebar: ['[data-sidebar="sidebar"]'],
  header: [
    '[data-testid="dashboard-header"]',
    '[data-testid="settings-shell-content"] div:has(> h1)',
  ],
  title: [
    '[data-testid="dashboard-header-title-slot"] h1',
    '[data-testid="settings-shell-content"] h1',
    '[data-testid="chat-empty-state-greeting-text"]',
  ],
  content: ['[data-testid="app-shell-scroll"]'],
  primaryAction: [
    '[data-shell-primary-action] :is(button, a[href], [role="button"])',
    '[data-testid="settings-shell-content"] div:has(> h1) :is(button, a[href], [role="button"])',
  ],
};

/** Read the settled shell in one browser evaluation, before the screenshot. */
export async function measureShellGeometry(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return page.evaluate(selectors => {
    function visible(element) {
      return (
        element.getClientRects().length > 0 &&
        element.checkVisibility({ visibilityProperty: true })
      );
    }

    const frames = Array.from(
      document.querySelectorAll('[data-app-shell-frame="true"]')
    ).filter(visible);
    // Match the live frame used by the authenticated capture checks.
    const frame = frames.find(element =>
      Array.from(
        element.querySelectorAll(
          '[data-testid="dashboard-header"], [data-testid="settings-shell-content"]'
        )
      ).some(visible)
    );

    function landmark(candidates) {
      for (const selector of candidates) {
        const match = Array.from(frame?.querySelectorAll(selector) ?? []).find(
          element => {
            if (!visible(element)) return false;
            const rect = element.getBoundingClientRect();
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              rect.right > 0 &&
              rect.left < window.innerWidth
            );
          }
        );
        if (match) return match;
      }
      return null;
    }

    const elements = Object.fromEntries(
      Object.entries(selectors).map(([name, candidates]) => [
        name,
        landmark(candidates),
      ])
    );
    const boxes = Object.fromEntries(
      Object.entries(elements).map(([name, element]) => {
        if (!element) return [name, null];
        const { x, y, width, height } = element.getBoundingClientRect();
        return [name, { x, y, width, height }];
      })
    );

    // An empty inline block aligned to the baseline has its bottom edge on the
    // text baseline. Use the first text node to retain nested title typography.
    let titleBaseline = null;
    if (elements.title) {
      const walker = document.createTreeWalker(
        elements.title,
        NodeFilter.SHOW_TEXT
      );
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const parent = node.parentElement;
        if (!parent || !node.textContent?.trim() || !visible(parent)) continue;
        const probe = document.createElement('span');
        probe.style.cssText =
          'display:inline-block;width:0;height:0;padding:0;margin:0;border:0;vertical-align:baseline';
        parent.insertBefore(probe, node);
        try {
          titleBaseline = probe.getBoundingClientRect().bottom;
        } finally {
          probe.remove();
        }
        break;
      }
    }
    return { boxes, titleBaseline };
  }, SELECTORS);
}

const METRICS = {
  sidebarWidth: screen => screen.boxes.sidebar?.width,
  headerHeight: screen => screen.boxes.header?.height,
  titleBaseline: screen => screen.titleBaseline,
  contentLeft: screen => screen.boxes.content?.x,
};

/** Pairwise comparisons keep the result independent of route selection order. */
export function compareShellGeometry(screens) {
  const drift = [];
  const sorted = screens.toSorted(
    (a, b) =>
      a.viewport.localeCompare(b.viewport) || a.route.localeCompare(b.route)
  );
  for (const [index, screen] of sorted.entries()) {
    for (const [landmark, box] of Object.entries(screen.boxes)) {
      if (!box) continue;
      const delta = Math.abs(box.x - 4 * Math.round(box.x / 4));
      // Ignore Chromium subpixel representation noise only.
      if (delta > 1 / 64) {
        drift.push({
          viewport: screen.viewport,
          routes: [screen.route],
          metric: `${landmark}.leftGrid`,
          values: [box.x],
          delta,
        });
      }
    }

    for (const peer of sorted.slice(index + 1)) {
      if (peer.viewport !== screen.viewport) break;
      for (const [metric, read] of Object.entries(METRICS)) {
        const values = [read(screen), read(peer)];
        if (!values.every(Number.isFinite)) continue;
        const delta = Math.abs(values[0] - values[1]);
        if (delta > 1) {
          drift.push({
            viewport: screen.viewport,
            routes: [screen.route, peer.route],
            metric,
            values,
            delta,
          });
        }
      }
    }
  }
  return { ok: drift.length === 0, drift };
}

export async function writeShellGeometry({
  outDir,
  exactHead,
  browserVersion,
  viewports,
  captures,
}) {
  const screens = captures
    .filter(capture => capture.status === 'captured' && capture.shellGeometry)
    .map(({ route, viewport, shellGeometry }) => ({
      route,
      viewport,
      ...shellGeometry,
      // The checked-in Pen references contain frame IDs, viewports, and still
      // paths. They do not export shell landmark geometry.
      pen: { status: 'no Pen measurement' },
    }));
  await writeFile(
    join(outDir, 'shell-geometry.json'),
    JSON.stringify(
      {
        schema: 'jovie.shell-geometry/v1',
        enforcement: 'report-only',
        sourceSha: exactHead,
        browser: { name: 'chromium', version: browserVersion },
        viewports,
        screens,
        ...compareShellGeometry(screens),
      },
      null,
      2
    )
  );
}
