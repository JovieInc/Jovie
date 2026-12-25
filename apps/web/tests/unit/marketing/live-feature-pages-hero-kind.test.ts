// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = join(__dirname, '../../..');

function read(rel: string) {
  return readFileSync(join(webRoot, rel), 'utf8');
}

describe("live marketing pages keep today's feature hero kinds", () => {
  it('leaves /smart-links on the phone hero and /product/dsp-links on the panel hero', () => {
    expect(read('app/(marketing)/smart-links/SmartLinksLanding.tsx')).toContain(
      "kind='phone'"
    );
    expect(
      read('app/(marketing)/smart-links/SmartLinksLanding.tsx')
    ).not.toContain("kind='route'");
    expect(
      read('app/(marketing)/product/dsp-links/DspLinksLanding.tsx')
    ).toContain("kind='panel'");
    expect(
      read('app/(marketing)/product/dsp-links/DspLinksLanding.tsx')
    ).not.toContain("kind='route'");
  });

  it('does not mount the new Beside, Over time, Wide or Closing sections on /smart-links', () => {
    for (const rel of [
      'app/(marketing)/smart-links/SmartLinksLanding.tsx',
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

  it('mounts the shared Beside, Wide and Closing sections on /product/dsp-links', () => {
    const source = read(
      'app/(marketing)/product/dsp-links/DspLinksLanding.tsx'
    );
    expect(source).toContain('MarketingFeatureBeside');
    expect(source).toContain('MarketingFeatureWide');
    expect(source).toContain('MarketingFeatureClosing');
    expect(source).toContain('marketing-feature-layout');
    expect(source).not.toContain("kind='route'");
  });
});
