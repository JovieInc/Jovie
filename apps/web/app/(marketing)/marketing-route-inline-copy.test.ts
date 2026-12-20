// @queue-drift-baseline {"baseline":"apps/web/tests/unit/marketing/raw-jsx-route-copy.baseline.json","semantic":"combine-safe"}
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findRawJsxCopy,
  JSX_ROOTS,
  listCorrectionFiles,
  scanRawJsx,
  tightenBaseline,
  type WarnBaseline,
} from '@/tests/unit/marketing/correction-guards';

/**
 * Content as data (JOV-17664, parent JOV-17658): marketing route files pick
 * sections and pass copy from apps/web/data/marketing; they do not carry
 * inline user-facing copy. The raw JSX copy ratchet (JOV-8607) covers
 * components through JSX_ROOTS; this one covers the route files it skips.
 * Today's inline strings are the migration inventory and can only shrink.
 */
const ROUTE_JSX_ROOTS = ['apps/web/app/(marketing)'] as const;

const repoRoot = path.resolve(__dirname, '../../../..');
const baselinePath = path.resolve(
  __dirname,
  '../../tests/unit/marketing/raw-jsx-route-copy.baseline.json'
);

describe('marketing route inline copy ratchet', () => {
  it('covers the marketing route roots the component ratchet skips', () => {
    for (const root of ROUTE_JSX_ROOTS) {
      expect(JSX_ROOTS as readonly string[]).not.toContain(root);
    }
    const files = listCorrectionFiles(repoRoot, ROUTE_JSX_ROOTS);
    expect(files).toContain('apps/web/app/(marketing)/pricing/page.tsx');
    expect(files.some(file => /\.(test|spec|stories)\./.test(file))).toBe(
      false
    );
  });

  it('flags inline copy written in a route file', () => {
    const route = [
      'export default function Page() {',
      '  return (',
      '    <MarketingHero headline={PRICING_COPY.hero.headline}>',
      '      <p>Pricing that grows with your catalog.</p>',
      '      <a aria-label="Start free trial" href={PRICING_COPY.cta.href} />',
      '    </MarketingHero>',
      '  );',
      '}',
    ].join('\n');
    expect(findRawJsxCopy(route).map(hit => hit.text)).toEqual([
      'Pricing that grows with your catalog.',
      'Start free trial',
    ]);
    const dataDriven = [
      'export default function Page() {',
      '  return <MarketingHero headline={PRICING_COPY.hero.headline} />;',
      '}',
    ].join('\n');
    expect(findRawJsxCopy(dataDriven)).toEqual([]);
  });

  it('blocks new inline copy in marketing route files', () => {
    const baseline = JSON.parse(
      readFileSync(baselinePath, 'utf8')
    ) as WarnBaseline;
    expect(baseline.schema).toBe('jovie.correction-guard-baseline/v1');
    expect(baseline.issue).toBe('JOV-17664');
    expect(baseline.tighten).toBe('auto');
    expect(baseline.count).toBe(baseline.violations.length);
    const current = scanRawJsx(repoRoot, ROUTE_JSX_ROOTS);
    const next = tightenBaseline(baseline, current);
    if (next.tightened) {
      writeFileSync(
        baselinePath,
        `${JSON.stringify(next.baseline, null, 2)}\n`
      );
    }
    expect(next.added).toEqual([]);
  });
});
