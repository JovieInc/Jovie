// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = join(__dirname, '../../..');

function read(rel: string) {
  return readFileSync(join(webRoot, rel), 'utf8');
}

describe("live marketing pages keep today's feature hero kinds", () => {
  it('opts /smart-links into the route opening and leaves /product/dsp-links on the panel hero', () => {
    // /smart-links is the first page on the JOV-17951 layouts (Tim, 2026-12-27).
    expect(read('app/(marketing)/smart-links/SmartLinksLanding.tsx')).toContain(
      "kind='route'"
    );
    expect(
      read('app/(marketing)/product/dsp-links/DspLinksLanding.tsx')
    ).toContain("kind='panel'");
    expect(
      read('app/(marketing)/product/dsp-links/DspLinksLanding.tsx')
    ).not.toContain("kind='route'");
  });

  it('does not mount the new Beside, Over time, Wide or Closing sections on the other feature pages', () => {
    for (const rel of [
      'app/(marketing)/product/dsp-links/DspLinksLanding.tsx',
      'app/(marketing)/product/ProductFeatureLanding.tsx',
    ]) {
      const source = read(rel);
      expect(source).not.toContain('MarketingFeatureBeside');
      expect(source).not.toContain('MarketingFeatureOverTime');
      expect(source).not.toContain('MarketingFeatureWide');
      expect(source).not.toContain('MarketingFeatureClosing');
      expect(source).not.toContain('marketing-feature-layout');
    }
  });
});
