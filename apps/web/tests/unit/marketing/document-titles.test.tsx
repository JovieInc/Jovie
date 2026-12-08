import type { Metadata } from 'next';
import { describe, expect, it } from 'vitest';
import { metadata as aboutMetadata } from '@/app/(marketing)/about/page';
import { metadata as alternativesMetadata } from '@/app/(marketing)/alternatives/page';
import { metadata as apiVersioningMetadata } from '@/app/(marketing)/api-versioning/page';
import { metadata as cardMetadata } from '@/app/(marketing)/card/page';
import { metadata as changelogMetadata } from '@/app/(marketing)/changelog/page';
import { metadata as cliMetadata } from '@/app/(marketing)/cli/page';
import { metadata as connectorMetadata } from '@/app/(marketing)/developers/agents/page';
import { metadata as developersMetadata } from '@/app/(marketing)/developers/page';
import { metadata as downloadMetadata } from '@/app/(marketing)/download/page';
import { metadata as instantMerchMetadata } from '@/app/(marketing)/instant-merch/page';
import { metadata as integrationsMetadata } from '@/app/(marketing)/integrations/page';
import { metadata as pricingLayoutMetadata } from '@/app/(marketing)/pricing/layout';
import { metadata as pricingMetadata } from '@/app/(marketing)/pricing/page';
import { metadata as productMetadata } from '@/app/(marketing)/product/page';
import { metadata as profilePersonalizationMetadata } from '@/app/(marketing)/profile-personalization/page';
import { APP_NAME } from '@/constants/app';
import { PAGE_SPEC_SEED_DEFAULTS } from '@/data/marketing/pageSpecSeeds';
import {
  applyRootTitleTemplate,
  documentTitle,
} from '@/lib/seo/document-title';

const DOUBLED_SUFFIX =
  /\| Jovie \| Jovie|— Jovie \| Jovie| - Jovie \| Jovie|\bJovie \| Jovie\b/;

describe('documentTitle', () => {
  it('locks the opt-out word to the root template brand', () => {
    expect(APP_NAME).toBe('Jovie');
    expect(
      applyRootTitleTemplate(documentTitle(`Notes about ${APP_NAME}`))
    ).toBe(`Notes about ${APP_NAME}`);
  });

  it('lets the root template add the brand once when the title omits it', () => {
    expect(documentTitle('Support')).toBe('Support');
    expect(applyRootTitleTemplate(documentTitle('Support'))).toBe(
      `Support | ${APP_NAME}`
    );
  });

  it('opts out of the template when the title already names Jovie', () => {
    for (const title of [
      'Compare — Jovie',
      'Integrations | Jovie',
      'Pricing | Jovie',
      'Download Jovie',
      'Start with Jovie',
    ]) {
      const resolved = applyRootTitleTemplate(documentTitle(title));
      expect(resolved).toBe(title);
      expect(resolved).not.toMatch(DOUBLED_SUFFIX);
    }
  });
});

describe('marketing document titles', () => {
  it('uses one "<Page> | Jovie" format on the walked marketing routes', () => {
    const resolved = [
      applyRootTitleTemplate(pricingLayoutMetadata.title),
      applyRootTitleTemplate(changelogMetadata.title),
      applyRootTitleTemplate(productMetadata.title),
      applyRootTitleTemplate(apiVersioningMetadata.title),
    ];

    expect(resolved).toEqual([
      'Pricing | Jovie',
      'Changelog: product updates and new features | Jovie',
      'Product | Jovie',
      'API versioning and deprecation policy | Jovie',
    ]);
    for (const title of resolved) {
      // No hyphen or em-dash brand suffix, and no Title Case page names.
      expect(title).not.toMatch(/ [-—] Jovie$/);
      expect(title).toMatch(/^[^|]+ \| Jovie$/);
    }
  });

  it('names Jovie once in tool-specific and other marketing titles', () => {
    const resolved = [
      applyRootTitleTemplate(
        documentTitle(PAGE_SPEC_SEED_DEFAULTS.compare.meta.title)
      ),
      applyRootTitleTemplate(alternativesMetadata.title),
      applyRootTitleTemplate(cliMetadata.title),
      applyRootTitleTemplate(integrationsMetadata.title),
      applyRootTitleTemplate(pricingMetadata.title),
      applyRootTitleTemplate(aboutMetadata.title),
      applyRootTitleTemplate(developersMetadata.title),
      applyRootTitleTemplate(connectorMetadata.title),
    ];

    expect(resolved).toEqual([
      'Compare | Jovie',
      'Alternatives | Jovie',
      'CLI, MCP server, and JavaScript SDK | Jovie',
      'Integrations | Jovie',
      'Pricing | Jovie',
      'About Jovie',
      'Jovie API for public profiles',
      'Jovie MCP connector for agents',
    ]);
    for (const title of resolved) {
      expect(title).not.toMatch(DOUBLED_SUFFIX);
    }
  });

  it('keeps every branded marketing title to a single announcement', () => {
    const titles: Metadata['title'][] = [
      profilePersonalizationMetadata.title,
      apiVersioningMetadata.title,
      cardMetadata.title,
      changelogMetadata.title,
      developersMetadata.title,
      downloadMetadata.title,
      instantMerchMetadata.title,
      pricingLayoutMetadata.title,
    ];

    for (const title of titles) {
      const resolved = applyRootTitleTemplate(title);
      expect(resolved).not.toMatch(DOUBLED_SUFFIX);
      if (
        title &&
        typeof title === 'object' &&
        'absolute' in title &&
        typeof title.absolute === 'string'
      ) {
        expect(resolved).toBe(title.absolute);
      }
    }
  });
});
