/** Looks-right ratchet fixtures (JOV-17939): two red, one green. */
const still = (route, vp, section) => ({
  section,
  penFile: 'home-canonical-v3/index.html',
  nodeId: `data-section=${section}`,
  still: `docs/pen-stills/${route}/${vp}/${section}.png`,
  sha256: 'a'.repeat(64),
});

export const boundHome = {
  scope: 'marketing',
  enforce: true,
  sources: ['apps/web/app/(home)/**'],
  viewports: {
    390: [still('home', 390, 'hero')],
    1440: [still('home', 1440, 'hero')],
  },
  approved: { by: 'tim', at: '2026-11-08T01:43:00.000Z', receipt: 'v3' },
};

export const unbound = sources => ({
  scope: 'marketing',
  enforce: false,
  sources,
  viewports: {},
});

export const bindings = routes => ({ schema: 'jovie.pen-binding/v1', routes });
export const baseline = routes => ({
  schema: 'jovie.looks-right-baseline/v1',
  routes,
});

const base = bindings({
  '/': boundHome,
  '/pricing': unbound(['apps/web/app/(marketing)/pricing/*']),
});
const baseBaseline = baseline({ '/pricing': 'no-design' });

/** Green: an old baseline screen that still has no design never blocks. */
export const greenOldBaselineScreen = {
  bindings: base,
  baseline: baseBaseline,
  baseBindings: base,
  baseBaseline,
  addedFiles: ['apps/web/app/(marketing)/pricing/PricingTable.tsx'],
};

/** Red: a new route arrives with no approved design. */
export const redNewUnboundRoute = {
  bindings: bindings({
    ...base.routes,
    '/launch-week': unbound(['apps/web/app/(marketing)/launch-week/*']),
  }),
  baseline: baseBaseline,
  baseBindings: base,
  baseBaseline,
  addedFiles: ['apps/web/app/(marketing)/launch-week/page.tsx'],
};

/** Red: a new marketing page with no binding at all. */
export const redNewUnlistedPage = {
  bindings: base,
  baseline: baseBaseline,
  baseBindings: base,
  baseBaseline,
  addedFiles: ['apps/web/app/(marketing)/launch-week/page.tsx'],
};

/** Red: the homepage looked right and its design stopped being enforced. */
export const redScreenStopsMatching = {
  bindings: bindings({ ...base.routes, '/': { ...boundHome, enforce: false } }),
  baseline: baseBaseline,
  baseBindings: base,
  baseBaseline,
};
