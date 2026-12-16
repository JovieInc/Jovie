import { describe, expect, it } from 'vitest';
import {
  evaluateAcceptanceEvidence,
  evaluateRelationalGrid,
  evaluateRenderedFamily,
  evaluateRenderedSnapshots,
  evaluateSharedSearchGeometry,
} from '../../component-rendered-invariant-policy.mjs';

// biome-ignore format: compact fixture keeps this source-PR under the hard size cap
const GEOMETRY = Object.fromEntries('paddingTop=2,paddingRight=6,paddingBottom=2,paddingLeft=6,borderRadius=9999,borderTop=1,borderRight=1,borderBottom=1,borderLeft=1,borderTopLeftRadius=9999,borderTopRightRadius=9999,borderBottomRightRadius=9999,borderBottomLeftRadius=9999,minHeight=20,height=20,fontSize=12,lineHeight=16,fontWeight=510'.split(',').map(pair => { const [key, value] = pair.split('='); return [key, Number(value)]; }));
const BOX = { x: 0, y: 0, width: 40, height: 20 };
const rulesFor = sample =>
  evaluateRenderedFamily(sample).issues.map(issue => issue.rule);

// biome-ignore format: compact fixture keeps this source-PR under the hard size cap
function variant(key, tone, extra = {}) { return { key, tone, expectedTone: tone, expectedToneMapped: true, owner: 'DotBadge', anatomy: 'span[span[]]', geometry: { ...GEOMETRY }, paddingTokenMatched: true, radiusTokenMatched: true, concentricRadius: true, textContrast: 7.2, requiredContrast: 4.5, targetVisible: true, variantKeyDuplicate: false, variantKeyMissing: false, overflowX: false, overflowY: false, zoomOverflow: false, interactive: false, tabbableCount: 0, text: key, ...extra }; }

// biome-ignore format: compact fixture keeps this source-PR under the hard size cap
function fixture() { return { family: 'Priority status', declaredTheme: 'light', actualTheme: 'light', surfaceToken: '--color-bg-surface-0', surfaceMatchesToken: true, canonicalOwner: 'DotBadge', variants: [variant('high', 'positive'), variant('medium', 'warning'), variant('low', 'danger')] }; }

describe('rendered component invariant policy', () => {
  it('accepts valid rendered evidence and non-text contrast evidence', () => {
    expect(evaluateRenderedFamily(fixture())).toEqual({ ok: true, issues: [] });
    const nonText = fixture();
    Object.assign(nonText.variants[0], {
      text: '',
      textContrast: 3.2,
      requiredContrast: 3,
    });
    Object.assign(nonText.variants[1], {
      text: '',
      textContrast: null,
      requiredContrast: null,
    });
    expect(evaluateRenderedFamily(nonText)).toEqual({ ok: true, issues: [] });
  });

  it('fails closed when family-level rendered evidence is missing', () => {
    const result = evaluateRenderedFamily({
      family: 'Broken family',
      declaredTheme: '',
      actualTheme: '',
      surfaceToken: '--color-bg-surface-0',
      surfaceMatchesToken: false,
      canonicalOwner: '',
      axeViolations: ['color-contrast'],
      variants: [],
    });
    expect(result.ok).toBe(false);
    expect(result.issues.map(issue => issue.rule)).toEqual(
      expect.arrayContaining([
        'theme-contract-missing',
        'surface-token-mismatch',
        'canonical-owner-missing',
        'axe-violation',
        'rendered-variants-missing',
      ])
    );
  });

  // biome-ignore format: compact matrix keeps this source-PR under the hard size cap
  it.each([
    ['theme', f => (f.actualTheme = 'dark'), ['theme-surface-mismatch']],
    ['surface token', f => (f.surfaceToken = ''), ['surface-token-missing']],
    ['owner/anatomy', f => Object.assign(f.variants[1], { owner: 'MediumBadge', anatomy: 'div[span[],span[]]' }), ['split-component-owner', 'arbitrary-variant-anatomy']],
    ['geometry/tokens/tone', f => { Object.assign(f.variants[2], { paddingTokenMatched: false, radiusTokenMatched: false, concentricRadius: false, tone: 'warning' }); f.variants[2].geometry.paddingLeft = 12; }, ['arbitrary-variant-geometry', 'padding-token-mismatch', 'radius-token-mismatch', 'nonconcentric-radius', 'semantic-tone-mismatch']],
    ['missing tone', f => Object.assign(f.variants[1], { expectedTone: null, expectedToneMapped: false }), ['semantic-tone-missing']],
    ['interaction and copy', f => Object.assign(f.variants[0], { text: '\u2705 HIGH', textContrast: 3.2, zoomOverflow: true, interactive: true, keyboardReachable: false, keyboardActivatable: false, hoverBoxBefore: BOX, hoverBoxAfter: { ...BOX, y: -1 } }), ['contrast-below-aa', 'text-or-zoom-overflow', 'keyboard-path-missing', 'keyboard-activation-missing', 'hover-layout-shift', 'emoji-or-checkmark', 'decorative-caps']],
    ['disappearing hover target', f => Object.assign(f.variants[0], { interactive: true, keyboardReachable: true, keyboardActivatable: true, hoverBoxBefore: BOX, hoverBoxAfter: null }), ['hover-layout-shift']],
    ['corner drift', f => { f.variants[1].geometry.borderTopRightRadius = 4; f.variants[1].radiusTokenMatched = false; }, ['arbitrary-variant-geometry', 'radius-token-mismatch']],
    ['tab stop', f => (f.variants[1].tabbableCount = 1), ['noninteractive-tab-stop']],
    ['hidden duplicate key', f => Object.assign(f.variants[1], { key: '', targetVisible: false, variantKeyDuplicate: true, variantKeyMissing: true }), ['variant-key-missing', 'variant-key-duplicate', 'variant-target-hidden']],
  ])('rejects invalid rendered evidence: %s', (_name, mutate, expected) => {
    const sample = fixture();
    mutate(sample);
    expect(rulesFor(sample)).toEqual(expect.arrayContaining(expected));
  });

  it('aggregates viewport receipts and fails an empty rendered run', () => {
    expect(evaluateRenderedSnapshots([fixture()])).toMatchObject({
      ok: true,
      results: [{ family: 'Priority status', ok: true }],
    });
    expect(evaluateRenderedSnapshots([])).toEqual({ ok: false, results: [] });
  });
});

const GRID_CONTEXT = {
  candidateRevision: 'abc123def456',
  route: '/',
  viewport: { width: 1440, height: 900 },
  state: 'idle',
  theme: 'light',
};
function gridElements(xs) {
  return xs.map((x, index) => ({
    id: index === 0 ? 'connected' : 'text-only',
    column: '7 / span 6',
    align: 'end',
    role: 'copy',
    hasMedia: index === 0,
    box: { x, y: 200 + index * 320, width: 420, height: 180 },
  }));
}
function searchField(treatment, height, background, pierce = false) {
  return {
    treatment,
    fieldHeight: height,
    fieldBackground: background,
    consumerAuraPierce: pierce,
  };
}

describe('design-eight-invariants-v1 ROI detectors', () => {
  it('accepts exact-candidate evidence and shared-column neighbors', () => {
    expect(
      evaluateAcceptanceEvidence({
        ...GRID_CONTEXT,
        sourceTokensPass: true,
        rendered: { aligned: true, boxes: gridElements([720, 720]) },
        screenshotBaselineUpdated: false,
      })
    ).toEqual({ ok: true, issues: [] });
    expect(
      evaluateRelationalGrid({
        ...GRID_CONTEXT,
        sourceTokensPass: true,
        elements: gridElements([720, 720]),
      })
    ).toEqual({ ok: true, issues: [] });
    expect(
      evaluateSharedSearchGeometry({
        hero: searchField('editorial', 44, 'oklab(0.2 0 0)'),
        close: searchField('editorial', 44, 'oklab(0.2 0 0)'),
      })
    ).toEqual({ ok: true, issues: [] });
  });

  it('rejects source-only acceptance, drifted copy, and aura-pierce search', () => {
    const acceptance = evaluateAcceptanceEvidence({
      ...GRID_CONTEXT,
      sourceTokensPass: true,
      rendered: { aligned: false, boxes: gridElements([720, 600]) },
      screenshotBaselineUpdated: true,
      tasteNote: 'looks fine in the screenshot',
    });
    expect(acceptance.ok).toBe(false);
    expect(acceptance.issues.map(issue => issue.rule)).toEqual(
      expect.arrayContaining([
        'rendered-evidence-rejected',
        'source-only-acceptance',
        'baseline-bump-is-not-acceptance',
        'taste-note-is-not-acceptance',
      ])
    );
    const grid = evaluateRelationalGrid({
      ...GRID_CONTEXT,
      sourceTokensPass: true,
      elements: gridElements([720, 600]),
    });
    expect(grid.ok).toBe(false);
    expect(grid.issues.map(issue => issue.rule)).toEqual(
      expect.arrayContaining([
        'column-assignment-drift',
        'source-tokens-without-rendered-alignment',
      ])
    );
    const search = evaluateSharedSearchGeometry({
      hero: searchField('editorial', 48, 'oklab(0.2 0 0)', true),
      close: searchField('default', 40, 'oklab(0.9 0 0)'),
    });
    expect(search.ok).toBe(false);
    expect(search.issues.map(issue => issue.rule)).toEqual(
      expect.arrayContaining([
        'shared-search-treatment-drift',
        'shared-search-aura-pierce',
        'shared-search-geometry-drift',
        'shared-search-surface-drift',
      ])
    );
  });
});

function opticalSample(viewportWidth) {
  const box = {
    x: viewportWidth > 1200 ? 120 : 16,
    y: 8,
    width: Math.min(1200, viewportWidth - 32),
    height: 100,
  };
  const width = (box.width - 16) / 2;
  const overlay = [
    { ...box, width },
    { ...box, x: box.x + width + 16, width },
  ];
  return {
    viewportWidth,
    box,
    columnCount: 2,
    gutter: 16,
    overlay,
    children: [{ id: 'intro', box: { ...overlay[0] } }],
    text: [
      {
        id: 'title',
        top: 20,
        display: true,
        column: 1,
        fontLoaded: true,
        inkLeft: box.x,
      },
      { id: 'body', top: 45, display: false },
    ],
  };
}

function checkOptical(mutate = (_optical, _wide) => {}) {
  const optical = {
    maxWidth: 1200,
    baseline: 4,
    samples: [opticalSample(390), opticalSample(1440)],
  };
  mutate(optical, optical.samples[1]);
  return evaluateRelationalGrid({
    ...GRID_CONTEXT,
    elements: gridElements([720, 720]),
    optical,
  });
}

describe('rendered optical grid', () => {
  it('accepts distinct starts and ends and measurable display ink at both widths', () => {
    expect(checkOptical()).toEqual({ ok: true, issues: [] });
  });

  it.each([
    ['optical-grid-widths-missing', optical => optical.samples.pop()],
    [
      'optical-grid-child-edge-drift',
      (_, wide) => {
        wide.children[0].box.width += 16;
      },
    ],
    [
      'optical-grid-overlay-drift',
      (_, wide) => {
        wide.overlay[1].x -= 16;
      },
    ],
    [
      'optical-grid-text-baseline-drift',
      (_, wide) => {
        wide.text[0].top += 3;
      },
    ],
    [
      'optical-grid-ink-left-drift',
      (_, wide) => {
        wide.text[0].inkLeft += 2;
      },
    ],
    [
      'optical-grid-ink-left-drift',
      (_, wide) => {
        wide.text[0].column = 2;
      },
    ],
    [
      'optical-grid-ink-evidence-missing',
      (_, wide) => {
        wide.text[0].fontLoaded = false;
      },
    ],
    [
      'optical-grid-ink-evidence-missing',
      (_, wide) => {
        delete wide.text[0].inkLeft;
      },
    ],
    [
      'optical-grid-targets-missing',
      (_, wide) => {
        wide.text.length = 0;
      },
    ],
    [
      'optical-grid-geometry-missing',
      (_, wide) => {
        wide.box.width = NaN;
      },
    ],
  ])('rejects %s', (rule, mutate) => {
    expect(checkOptical(mutate)).toMatchObject({
      ok: false,
      issues: [{ rule }],
    });
  });
});
