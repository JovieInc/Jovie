// @queue-drift-baseline {"baseline":"apps/web/tests/unit/marketing/marketing-assembler-bespoke.baseline.json","semantic":"shrink-only","id":"marketing-assembler-bespoke","check":"pnpm --filter @jovie/web exec vitest run --config vitest.config.fast.mts tests/unit/marketing/marketing-assembler-registry.test.ts","tighten":"TIGHTEN_BASELINES=1 pnpm --filter @jovie/web exec vitest run --config vitest.config.fast.mts tests/unit/marketing/marketing-assembler-registry.test.ts"}
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isCanonicalMarketingAssembler,
  MARKETING_CANONICAL_ASSEMBLER_GLOBS,
  marketingAssemblerBindingForGlob,
} from '@/data/marketing/marketingAssembler';
import { PAGE_SPEC_SEED_DEFAULTS } from '@/data/marketing/pageSpecSeeds';
import { MARKETING_ROUTE_MANIFEST } from '@/data/marketing/routeManifest';
import { gateContentRecord } from '@/lib/content-records/kind';
import { PAGE_SPEC_KIND } from '@/lib/content-records/page-spec';
import {
  compareToBaseline,
  tightenBaseline,
} from '../../../../../scripts/lib/shrink-only-baseline.mjs';

const WEB_ROOT = resolve(process.cwd());
const ASSEMBLER_MARKER =
  /marketing-assembler:(marketing-page|page-spec|factory|legacy)/;

const BESPOKE_MARKERS: readonly {
  readonly id: string;
  readonly pattern: RegExp;
}[] = [
  { id: 'MarketingHero', pattern: /<MarketingHero\b/ },
  { id: 'FaqSection', pattern: /<FaqSection\b/ },
  { id: 'MarketingFooterCta', pattern: /<MarketingFooterCta\b/ },
  { id: 'data-marketing-variant', pattern: /data-marketing-variant=/ },
];

const BESPOKE_BASELINE_PATH = resolve(
  WEB_ROOT,
  'tests/unit/marketing/marketing-assembler-bespoke.baseline.json'
);

describe('marketing assembler registry', () => {
  it('seeds every page-spec route default through the content gates', () => {
    for (const [key, spec] of Object.entries(PAGE_SPEC_SEED_DEFAULTS)) {
      const gate = gateContentRecord(
        { ...PAGE_SPEC_KIND, keys: [key] },
        key,
        spec
      );
      expect(gate.ok, `${key}: ${gate.ok ? '' : gate.errors.join('; ')}`).toBe(
        true
      );
    }
  });

  it('maps every canonical glob to a matching assembler entrypoint in page.tsx', () => {
    for (const glob of MARKETING_CANONICAL_ASSEMBLER_GLOBS) {
      const binding = marketingAssemblerBindingForGlob(glob);
      expect(isCanonicalMarketingAssembler(binding)).toBe(true);
      const pagePath = resolve(WEB_ROOT, 'app', glob);
      const source = readFileSync(pagePath, 'utf8');
      if (binding.kind === 'factory') {
        expect(source, glob).toContain('SolutionsRecordBody');
        continue;
      }
      const marker = source.match(ASSEMBLER_MARKER)?.[1];
      expect(marker, glob).toBe(binding.kind);
    }
  });

  it('ratchets bespoke section markup on legacy marketing routes (decrease-only)', () => {
    const counts: Record<string, number> = {};
    for (const entry of MARKETING_ROUTE_MANIFEST) {
      if (entry.status === 'removed') continue;
      const glob = entry.glob;
      if (!glob.startsWith('(marketing)/') && glob !== '(home)/page.tsx') {
        continue;
      }
      const binding = marketingAssemblerBindingForGlob(glob);
      if (binding.kind !== 'legacy') continue;
      const pagePath = resolve(WEB_ROOT, 'app', glob);
      if (!existsSync(pagePath)) continue;
      const source = readFileSync(pagePath, 'utf8');
      if (/\bredirect\s*\(/.test(source) && !/<[A-Z]/.test(source)) continue;
      for (const marker of BESPOKE_MARKERS) {
        const hits = source.match(marker.pattern)?.length ?? 0;
        if (hits > 0) counts[`${glob}::${marker.id}`] = hits;
      }
    }
    const baseline = existsSync(BESPOKE_BASELINE_PATH)
      ? (JSON.parse(readFileSync(BESPOKE_BASELINE_PATH, 'utf8')) as Record<
          string,
          number
        >)
      : {};
    const { growth } = compareToBaseline(counts, baseline);
    if (process.env.TIGHTEN_BASELINES === '1') {
      tightenBaseline(BESPOKE_BASELINE_PATH, counts);
    }
    expect(growth, JSON.stringify(growth, null, 2)).toEqual([]);
  });

  it('forbids bespoke section markup on canonical assembler routes', () => {
    for (const glob of MARKETING_CANONICAL_ASSEMBLER_GLOBS) {
      const pagePath = resolve(WEB_ROOT, 'app', glob);
      const source = readFileSync(pagePath, 'utf8');
      for (const marker of BESPOKE_MARKERS) {
        expect(
          marker.pattern.test(source),
          `${glob} must not use ${marker.id}; render through the assembler`
        ).toBe(false);
      }
    }
  });
});
