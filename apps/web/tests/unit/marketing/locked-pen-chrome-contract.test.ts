import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOMEPAGE_LAUNCH_COPY } from '@/data/homepageLaunchCopy';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';

function readWebSource(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('locked Pen marketing chrome (JOV-6179)', () => {
  it('binds production header and footer to founder-locked Pen nodes', () => {
    expect(MARKETING_PEN_CONTRACT_IDS.shell.header).toBe('GTcgO');
    expect(MARKETING_PEN_CONTRACT_IDS.shell.footer).toBe('jhV4a');

    const contracts = readWebSource('data/marketing/penContracts.ts');
    expect(contracts).not.toContain("header: 'KfGTq'");
    expect(contracts).not.toContain("footer: 'pctmZ'");

    const header = readWebSource('components/site/MarketingHeader.tsx');
    const footer = readWebSource('components/site/MarketingFooter.tsx');
    const shell = readWebSource('components/site/PublicPageShell.tsx');
    const homeLayout = readWebSource('app/(home)/layout.tsx');
    const marketingLayout = readWebSource('app/(marketing)/layout.tsx');

    expect(header).toContain(
      'penContractId={MARKETING_PEN_CONTRACT_IDS.shell.header}'
    );
    expect(footer).toContain(
      'data-pen-contract={MARKETING_PEN_CONTRACT_IDS.shell.footer}'
    );
    expect(shell).toContain('<MarketingHeader');
    expect(shell).toContain('<MarketingFooter');
    expect(homeLayout).toContain('<PublicPageShell');
    expect(marketingLayout).toContain('<PublicPageShell');
  });

  it('keeps GTcgO / eoUUU header geometry with canonical CTA sizing', () => {
    const headerCss = readWebSource('components/site/MarketingHeader.css');
    const headerNavCss = readWebSource('components/organisms/HeaderNav.css');
    const headerNav = readWebSource('components/organisms/HeaderNav.tsx');
    const header = readWebSource('components/site/MarketingHeader.tsx');

    expect(headerCss).toContain('--marketing-glass-height: 2.75rem');
    expect(headerCss).not.toMatch(/\.marketing-glass-header__cta\s*\{/);
    expect(headerCss).toContain('min-width: 2.75rem');
    expect(headerCss).toContain('outline: 2px solid var(--noir-ion-ion)');
    expect(headerCss).toContain('var(--space-2-5)');
    expect(headerCss).toContain('var(--ds-public-gutter)');
    expect(header).toContain("? 'sm'");
    const primaryAuthLink = headerNav.match(
      /function HeaderPrimaryAuthLink\([\s\S]*?(?=function GlassAuthActions)/
    )?.[0];
    const glassAuthActions = headerNav.match(
      /function GlassAuthActions\([\s\S]*?(?=function HeaderNavLink)/
    )?.[0];
    const ctaRule = headerNavCss.match(
      /\.marketing-glass-header__cta\s*\{([^}]*)\}/
    )?.[1];

    expect(headerNav).toMatch(
      /import \{[^}]*\bButton\b[^}]*\} from '@jovie\/ui'/
    );
    expect(primaryAuthLink).toContain("size = 'marketing'");
    expect(primaryAuthLink).toMatch(
      /<Button\s+asChild\s+size=\{size\}\s+variant='primary'/
    );
    expect(glassAuthActions).toMatch(
      /<HeaderPrimaryAuthLink\s+href=\{publicCta.href\}\s+label=\{publicCta.label\}\s+size='marketing-header'\s+close=\{close\}\s+className='marketing-glass-header__cta'/
    );
    expect(glassAuthActions).toMatch(
      /<Button\s+asChild\s+size='marketing-header'\s+variant='ghost'/
    );
    expect(ctaRule).toContain('box-shadow: none');
    // The shared Button owns the 28px minimum and native text growth.
    expect(ctaRule).toBeDefined();
    expect(ctaRule).not.toMatch(
      /(?:^|;)\s*(?:height|min-height|max-height|padding[^:;]*|font[^:;]*)\s*:/
    );
    expect(header).not.toContain("from '@/components/organisms/HeaderNav.css'");

    const ownership = readFileSync(
      resolve(
        process.cwd(),
        '../../docs/design-system/component-ownership.json'
      ),
      'utf8'
    );
    expect(ownership).toContain('apps/web/components/site/MarketingHeader.css');
  });

  it('keeps header CTA sizing owned by the shared Button on every page (JOV-12567)', () => {
    const sizing =
      /(?:^|;)\s*(?:height|min-height|max-height|padding[^:;]*|font[^:;]*|line-height)\s*:/;
    const offenders: string[] = [];
    for (const root of ['app', 'components', 'styles']) {
      const files = readdirSync(resolve(process.cwd(), root), {
        recursive: true,
      }) as string[];
      for (const file of files) {
        if (!file.endsWith('.css') || file.includes('node_modules')) continue;
        const css = readWebSource(`${root}/${file}`).replace(
          /\/\*[\s\S]*?\*\//g,
          ''
        );
        for (const [, selector, body] of css.matchAll(
          /([^{}]+)\{([^{}]*)\}/g
        )) {
          if (
            selector.includes('.marketing-glass-header__cta') &&
            sizing.test(body)
          ) {
            offenders.push(`${root}/${file}: ${selector.trim()}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('moves footer chrome onto jhV4a / CCDnQ noir-ion anatomy', () => {
    const footerCss = readWebSource('components/site/MarketingFooter.css');
    const footer = readWebSource('components/site/MarketingFooter.tsx');

    expect(footerCss).toContain('var(--noir-ion-canvas)');
    expect(footerCss).toContain('var(--noir-ion-shell)');
    expect(footerCss).toContain('var(--noir-ion-floating)');
    expect(footerCss).toContain('--mf-hairline: var(--noir-ion-border-subtle)');
    expect(footerCss).toContain('--mf-text: var(--noir-ion-text-primary)');
    const eyebrowRule = footerCss.match(
      /\.marketing-footer-premium \.mf-eyebrow\s*\{([^}]*)\}/
    )?.[1];
    expect(eyebrowRule).toBeDefined();
    expect(eyebrowRule).toContain('font-size: 0.75rem');
    expect(eyebrowRule).toContain('font-weight: 500');
    expect(eyebrowRule).not.toContain('text-transform: uppercase');
    expect(eyebrowRule).not.toContain('letter-spacing');
    expect(footerCss).not.toContain('.mf-eyebrow--caps');
    expect(footer).not.toContain('mf-eyebrow--caps');
    expect(footerCss).toContain('outline: 2px solid var(--noir-ion-ion)');
    expect(footerCss).not.toContain('#06070a');
    expect(footerCss).not.toContain('rgba(255, 255, 255, 0.07)');
    expect(footer).not.toContain('Built for artists. By artists.');
    expect(footer).not.toContain('mf-mark-tagline');
    expect(footer).toContain('mf-baseband--minimal');
    expect(footer).toContain("size='chrome'");
  });

  it('keeps the certified section body off the locked shell chrome', () => {
    const certified = readWebSource(
      'components/homepage/HomepageCertifiedSections.tsx'
    );

    // Pen My0zu (JOV-6946): one relationships beat, now reused by the
    // solutions pages; the homepage composition lives in homepage-contract.
    expect(HOMEPAGE_LAUNCH_COPY.certified.sections).toHaveLength(1);
    expect(
      HOMEPAGE_LAUNCH_COPY.certified.sections.map(section => section.id)
    ).toEqual(['relationships']);
    expect(certified).toContain('HOMEPAGE_LAUNCH_COPY.certified');
    expect(certified).not.toContain('GTcgO');
    expect(certified).not.toContain('jhV4a');
  });
});
