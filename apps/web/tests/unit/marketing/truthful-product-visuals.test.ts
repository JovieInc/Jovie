import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCT_SHOTS } from '@/lib/screenshots/product-shots';
import { SCREENSHOT_SCENARIOS } from '@/lib/screenshots/registry';
import {
  isShotStale,
  type ShotManifestEntry,
} from '../../../scripts/product-shots/plan';
import {
  type CatalogEntry,
  provenanceProblems,
  readCatalog,
} from './truthful-visuals/provenance';
import { scanMarketingVisuals } from './truthful-visuals/scan';

/**
 * Every product visual on a public marketing page is either
 *   (a) a capture of a real app route with recorded provenance (screenshot
 *       catalog manifest, or product-shots manifest with a source hash), or
 *   (b) a production app component rendered with fixture data.
 * Anything else imitates the app and is "invented". Invented visuals that
 * already exist are listed in truthful-visuals/baseline.json, which only
 * shrinks. A new one fails here.
 */
const SRC = 'components';
const GETTER = ['getMarketingExport', 'Image'].join('');
const root = process.cwd();
const repoRoot = resolve(root, '../..');

interface BaselineEntry {
  readonly route: string;
  readonly file: string;
  readonly reason: string;
}

const baseline = JSON.parse(
  readFileSync(
    join(root, 'tests/unit/marketing/truthful-visuals/baseline.json'),
    'utf8'
  )
) as { entries: BaselineEntry[] };

function optionsFor(rootDir: string, catalog: readonly CatalogEntry[]) {
  const exported = catalog.filter(entry =>
    entry.consumers.includes('marketing-export')
  );
  return {
    scenarioIds: new Set(exported.map(entry => entry.id)),
    backedImagePaths: new Set([
      ...exported.map(
        entry => `/product-screenshots/${entry.publicExportPath}`
      ),
      ...PRODUCT_SHOTS.flatMap(shot => [
        `/product-shots/${shot.id}.avif`,
        `/product-shots/${shot.id}.webp`,
      ]),
    ]),
  };
}

const catalog = readCatalog(root);
const scan = scanMarketingVisuals(root, optionsFor(root, catalog));
const key = (entry: { route: string; file: string }) =>
  `${entry.route} :: ${entry.file}`;

describe('marketing product visuals are truthful', () => {
  it('scans the marketing routes', () => {
    expect(scan.routes).toContain('/');
    expect(scan.routes).toContain('/pricing');
    expect(scan.routes).toContain('/artist-profiles');
  });

  it('has no invented visual outside the shrink-only baseline', () => {
    const allowed = new Set(baseline.entries.map(key));
    const fresh = scan.findings
      .filter(finding => finding.kind === 'invented')
      .filter(finding => !allowed.has(key(finding)))
      .map(finding => `${key(finding)} (${finding.reason})`);
    expect(
      fresh,
      'Invented product UI on a marketing route. Replace it with a registry capture (pnpm screenshots) or render the production component with fixture data. Do not add baseline entries.'
    ).toEqual([]);
  });

  it('drops baseline entries once the visual is gone (shrink only)', () => {
    const live = new Set(
      scan.findings.filter(finding => finding.kind === 'invented').map(key)
    );
    const resolved = baseline.entries
      .map(key)
      .filter(entry => !live.has(entry));
    expect(
      resolved,
      'Delete these resolved entries from baseline.json'
    ).toEqual([]);
  });

  it('names the route, file and reason for every baseline entry', () => {
    for (const entry of baseline.entries) {
      expect(entry.route).toMatch(/^\//);
      expect(entry.file).toMatch(/^(?:app|components)\//);
      expect(entry.reason.length).toBeGreaterThan(30);
    }
    const keys = baseline.entries.map(key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('only shows registry images with valid capture provenance', () => {
    const ids = [...new Set(scan.registryRefs.map(ref => ref.id))];
    expect(ids.length).toBeGreaterThan(0);
    const problems = ids.flatMap(id => provenanceProblems(root, id, catalog));
    expect(problems).toEqual([]);
  });

  it('keeps each shown capture bound to the registry scenario it came from', () => {
    for (const id of new Set(scan.registryRefs.map(ref => ref.id))) {
      const entry = catalog.find(candidate => candidate.id === id);
      const scenario = SCREENSHOT_SCENARIOS.find(
        candidate => candidate.id === id
      );
      expect(scenario, `${id} missing from registry.ts`).toBeDefined();
      expect(entry?.route).toBe(scenario?.route);
      expect(entry?.viewport).toBe(scenario?.viewport);
    }
  });

  it('has no product shot whose source files changed since it was rendered', () => {
    const manifest = JSON.parse(
      readFileSync(
        join(root, 'lib/screenshots/product-shots.manifest.json'),
        'utf8'
      )
    ) as { shots: Record<string, ShotManifestEntry> };
    const stale = PRODUCT_SHOTS.filter(spec =>
      isShotStale(repoRoot, spec, manifest.shots)
    ).map(spec => spec.id);
    expect(
      stale,
      'Re-render: pnpm --filter @jovie/web shots:render --stale'
    ).toEqual([]);
  });
});

describe('scanner (seeded visuals)', () => {
  function tree(files: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), 'truthful-visuals-'));
    for (const [path, source] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), source);
    }
    return dir;
  }
  const layouts = {
    'app/layout.tsx': 'export default function L(){return null}',
    'app/(marketing)/layout.tsx': 'export default function L(){return null}',
    'app/(home)/layout.tsx': 'export default function L(){return null}',
  };
  const options = {
    scenarioIds: new Set(['real-shot']),
    backedImagePaths: new Set<string>(),
  };

  it('flags a hand-built mock dashboard on a marketing page', () => {
    const dir = tree({
      ...layouts,
      'app/(marketing)/pricing/page.tsx': `import { FakeDashboardMockup } from '../../../${SRC}/marketing/FakeDashboardMockup';\nexport default function P(){return <FakeDashboardMockup />}`,
      'components/marketing/FakeDashboardMockup.tsx':
        'export function FakeDashboardMockup(){return <div>Revenue $12,400</div>}',
    });
    try {
      const result = scanMarketingVisuals(dir, options);
      expect(
        result.findings.filter(finding => finding.kind === 'invented')
      ).toMatchObject([
        {
          route: '/pricing',
          file: 'components/marketing/FakeDashboardMockup.tsx',
        },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('accepts a registry id and a production component, rejects a stray capture path', () => {
    const dir = tree({
      ...layouts,
      'app/(marketing)/a/page.tsx': `import { Shot } from '../../../${SRC}/marketing/Shot';\nexport default function P(){return <Shot />}`,
      'components/marketing/Shot.tsx': `export function Shot(){return ${GETTER}('real-shot')}`,
      'app/(marketing)/b/page.tsx': `import { ProfileDemo } from '../../../${SRC}/marketing/ProfileDemo';\nexport default function P(){return <ProfileDemo />}`,
      'components/marketing/ProfileDemo.tsx': `import { ProfileCompactSurface } from '../features/profile/Surface';\nexport function ProfileDemo(){return <ProfileCompactSurface />}`,
      'components/features/profile/Surface.tsx':
        'export function ProfileCompactSurface(){return null}',
      'app/(marketing)/c/page.tsx':
        "export default function P(){return <img src='/product-screenshots/made-up.png' />}",
    });
    try {
      const result = scanMarketingVisuals(dir, options);
      expect(result.registryRefs.map(ref => ref.id)).toEqual(['real-shot']);
      const byRoute = Object.fromEntries(
        result.findings.map(finding => [finding.route, finding.kind])
      );
      expect(byRoute['/a']).toBe('registry-image');
      expect(byRoute['/b']).toBe('real-component');
      expect(byRoute['/c']).toBe('invented');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects a registry id without capture provenance', () => {
    const dir = tree({
      'screenshot-catalog/current/manifest.json': JSON.stringify([
        {
          id: 'no-sha',
          route: '/demo',
          viewport: 'desktop',
          consumers: ['marketing-export'],
          capturedAt: '2026-01-01T00:00:00.000Z',
          publicExportPath: 'no-sha.png',
        },
      ]),
    });
    try {
      expect(provenanceProblems(dir, 'no-sha', readCatalog(dir))).toEqual([
        'no-sha: no full capture commit sha',
        'no-sha: exported image missing (no-sha.png)',
      ]);
      expect(provenanceProblems(dir, 'ghost', readCatalog(dir))).toEqual([
        'ghost: not in the screenshot catalog manifest',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
