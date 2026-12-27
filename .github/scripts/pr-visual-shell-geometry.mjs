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
  // Measure the shared wrapper before route padding. Table surfaces
  // intentionally remove the inline inset from their scrolling content.
  content: ['[data-app-shell-content-inset="true"]'],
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
    // Opt in at the visible heading, never by route or measured position.
    if (elements.title?.getAttribute('data-shell-large-title') === 'true') {
      return { boxes, titleBaseline: null, largeTitleBaseline: titleBaseline };
    }
    return { boxes, titleBaseline };
  }, SELECTORS);
}

const METRICS = {
  sidebarWidth: screen => screen.boxes.sidebar?.width,
  headerHeight: screen => screen.boxes.header?.height,
  titleBaseline: screen => screen.titleBaseline,
  largeTitleBaseline: screen => screen.largeTitleBaseline,
  contentLeft: screen => screen.boxes.content?.x,
};

/**
 * Landmarks every captured app screen must expose at each viewport. The
 * mobile sidebar is a hidden drawer and the primary action is an optional
 * hidden control, so they are never required: a null there is recorded, not
 * drift. A null on a required landmark IS drift — parity across screens is
 * measured, never assumed from empty captures (JOV-16595).
 */
export const REQUIRED_LANDMARKS = Object.freeze({
  desktop: ['sidebar', 'header', 'title', 'content'],
  mobile: ['header', 'title', 'content'],
});

/**
 * Parity verdict for a capture, from per-viewport coverage (and, at the
 * report level, the app scope): 'measured' = every captured viewport compared
 * two populated same-mode screens; 'unproven' = app screens were in scope but
 * fewer than two populated screens exist, so silence would be a vacuous pass;
 * 'not-applicable' = no app screens were captured or requested.
 *
 * @param {{
 *   coverage?: Record<string, { status?: string }>,
 *   appScope?: { requested?: number, captured?: number },
 * }} [params]
 */
export function parityVerdict({ coverage = {}, appScope } = {}) {
  const statuses = Object.values(coverage).map(info => info?.status);
  if (statuses.length === 0)
    return (appScope?.requested ?? 0) > 0 ? 'unproven' : 'not-applicable';
  return statuses.every(status => status === 'compared')
    ? 'measured'
    : 'unproven';
}

/** Pairwise comparisons keep the result independent of route selection order. */
export function compareShellGeometry(screens) {
  const drift = [];
  const sorted = screens.toSorted(
    (a, b) =>
      a.viewport.localeCompare(b.viewport) || a.route.localeCompare(b.route)
  );
  for (const [index, screen] of sorted.entries()) {
    // A desktop heading cannot opt out of bar parity, even without a peer.
    if (
      Object.hasOwn(screen, 'largeTitleBaseline') &&
      (screen.viewport !== 'mobile' ||
        !Number.isFinite(screen.largeTitleBaseline))
    ) {
      drift.push({
        viewport: screen.viewport,
        routes: [screen.route],
        metric: 'largeTitleBaseline',
        values: [screen.largeTitleBaseline],
        delta: null,
      });
    }
    // A lone bar title still has to sit inside its bar when the other
    // captures use large headings and there is no like-for-like comparison.
    const { header } = screen.boxes;
    if (
      header &&
      Number.isFinite(screen.titleBaseline) &&
      (screen.titleBaseline < header.y ||
        screen.titleBaseline > header.y + header.height) &&
      !sorted.some(
        peer =>
          peer !== screen &&
          peer.viewport === screen.viewport &&
          Number.isFinite(peer.titleBaseline)
      )
    ) {
      drift.push({
        viewport: screen.viewport,
        routes: [screen.route],
        metric: 'titleBaseline',
        values: [screen.titleBaseline],
        delta: null,
      });
    }
    for (const landmark of REQUIRED_LANDMARKS[screen.viewport] ?? []) {
      if (!screen.boxes?.[landmark]) {
        drift.push({
          viewport: screen.viewport,
          routes: [screen.route],
          metric: `${landmark}.requiredMissing`,
          values: [null],
          delta: null,
        });
      }
    }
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
  // Per-viewport comparability: pairwise parity only means something between
  // two populated same-mode screens. Fewer than two populated screens is
  // insufficient coverage, never a passing parity result.
  const coverage = Object.fromEntries(
    [...new Set(sorted.map(screen => screen.viewport))].sort().map(viewport => {
      const captured = sorted.filter(screen => screen.viewport === viewport);
      const populated = captured.filter(screen =>
        (REQUIRED_LANDMARKS[viewport] ?? []).every(
          landmark => screen.boxes?.[landmark]
        )
      );
      return [
        viewport,
        {
          captured: captured.length,
          populated: populated.length,
          status:
            populated.length >= 2
              ? 'compared'
              : captured.length === 0
                ? 'absent'
                : 'insufficient',
        },
      ];
    })
  );
  const parity = parityVerdict({ coverage });
  return {
    ok: parity !== 'unproven' && drift.length === 0,
    parity,
    drift,
    coverage,
  };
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
  // Requested vs captured app routes: app routes in scope with zero captured
  // app screens must never read as a clean parity report.
  const appScope = {
    requested: new Set(
      captures
        .filter(capture => String(capture.route).startsWith('/app/'))
        .map(capture => capture.route)
    ).size,
    captured: new Set(
      screens
        .filter(screen => String(screen.route).startsWith('/app/'))
        .map(screen => screen.route)
    ).size,
  };
  const { drift, coverage } = compareShellGeometry(screens);
  const parity = parityVerdict({ coverage, appScope });
  await writeFile(
    join(outDir, 'shell-geometry.json'),
    JSON.stringify(
      {
        schema: 'jovie.shell-geometry/v1',
        enforcement: 'ratchet',
        sourceSha: exactHead,
        browser: { name: 'chromium', version: browserVersion },
        viewports,
        screens,
        appScope,
        parity,
        ok: parity !== 'unproven' && drift.length === 0,
        drift,
        coverage,
      },
      null,
      2
    )
  );
}
