import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every public frame owner: the marketing layouts, the other public route
 * layouts, and the public 404s. One header, one column, one footer.
 */
const publicLayoutSources = [
  'app/(home)/layout.tsx',
  'app/(marketing)/layout.tsx',
  'app/brand/layout.tsx',
  'app/(dynamic)/playlists/layout.tsx',
  'app/(dynamic)/legal/legal-shell.tsx',
] as const;

describe('public marketing shell inheritance', () => {
  it('inherits the canonical public shell for missing profiles', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'app/[username]/not-found.tsx'),
      'utf8'
    );
    expect(source).toContain("export { default } from '../not-found'");
  });

  it.each(publicLayoutSources)('mounts PublicPageShell for %s', sourcePath => {
    const source = readFileSync(resolve(process.cwd(), sourcePath), 'utf8');

    expect(source).toContain("from '@/components/site/PublicPageShell'");
    expect(source).toContain('<PublicPageShell');
    expect(source).toContain('canonicalMarketingHeader');
    expect(source).not.toMatch(
      /header(?:Variant|Cta|HidePrimaryCta|Brand)=|headerHidePrimaryCta\s/
    );
  });

  it('mounts the same shell, split out, for app/not-found.tsx', () => {
    const page = readFileSync(
      resolve(process.cwd(), 'app/not-found.tsx'),
      'utf8'
    );
    const lazyShell = readFileSync(
      resolve(process.cwd(), 'components/site/PublicPageShell.lazy.ts'),
      'utf8'
    );

    // Next ships the root 404 with every route, so it can't import the shell
    // directly (JOV-7815).
    expect(page).toContain("from '@/components/site/PublicPageShell.lazy'");
    expect(page).toContain('<LazyPublicPageShell');
    expect(page).toContain('canonicalMarketingHeader');
    expect(lazyShell).toContain("import('./PublicPageShell')");
    expect(lazyShell).not.toContain('ssr: false');
  });

  it('bleeds the homepage hero under the docked shell header', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'app/(home)/layout.tsx'),
      'utf8'
    );

    expect(source).toContain('home-viewport--hero-canvas');
    // The canonical docked marketing header stays mounted and visible on
    // the homepage: the hero opts into .marketing-hero-dock bleed instead
    // of skipping the shell offset, which had hidden header-nav entirely.
    expect(source).not.toContain('mainOffset={false}');
    const hero = readFileSync(
      resolve(
        process.cwd(),
        'components/homepage/hero-light/HomepageHeroCanvas.tsx'
      ),
      'utf8'
    );
    expect(hero).toContain('marketing-hero-dock');
  });

  it('keeps the brand page on the one public frame', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'app/brand/layout.tsx'),
      'utf8'
    );

    // Same header (links and CTA), column and footer as every marketing
    // page (prod page reviewer, 2026-11-29).
    expect(source).toContain('canonicalMarketingHeader');
    expect(source).not.toContain("headerVariant='homepage'");
    expect(source).not.toContain('mainOffset={false}');
    expect(source).not.toContain("from '@/components/site/MarketingHeader'");
    expect(source).not.toContain("from '@/components/site/MarketingFooter'");
    expect(source).not.toContain("from '@/components/atoms/SkipToContent'");
  });
});

/** The one owner of the shared marketing chrome (header + page column). */
const CHROME_OWNER = 'components/site/MarketingChrome.css';
/** Header internals stay with the header family owner (component-ownership). */
const CHROME_NAV_OWNER = 'components/site/MarketingHeader.css';
const CHROME_CLASS = 'marketing-chrome';
/** Selectors that belong to the shared chrome, never to one page. */
const CHROME_TARGET =
  /\.(?:public-container|header-nav|marketing-glass-header)/;
/** Page-root scopes that must not own chrome geometry on their own. */
const PAGE_SCOPE = /\.(?:home-viewport|system-b-marketing)(?![\w-])/;

function listCss(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const absolute = join(dir, entry);
    if (statSync(absolute).isDirectory()) listCss(absolute, out);
    else if (entry.endsWith('.css')) out.push(absolute);
  }
  return out;
}

function selectorsOf(css: string): { selector: string; line: number }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, block =>
    block.replace(/[^\n]/g, ' ')
  );
  const found: { selector: string; line: number }[] = [];
  const rule = /([^{};]+)\{/g;
  let match = rule.exec(text);
  while (match) {
    const selector = match[1].trim();
    if (!selector.startsWith('@')) {
      const lead = match[1].length - match[1].trimStart().length;
      const line = text.slice(0, match.index + lead).split('\n').length;
      found.push({ selector: selector.replace(/\s+/g, ' '), line });
    }
    match = rule.exec(text);
  }
  return found;
}

const webCss = ['app', 'components', 'styles', 'features']
  .flatMap(dir => {
    try {
      return listCss(resolve(process.cwd(), dir));
    } catch {
      return [];
    }
  })
  .map(absolute => ({
    path: relative(process.cwd(), absolute).split('\\').join('/'),
    source: readFileSync(absolute, 'utf8'),
  }));

describe('one shared marketing chrome (homepage v3 header and column)', () => {
  it('never scopes header or column rules to one page root', () => {
    const offenders = webCss.flatMap(({ path, source }) =>
      selectorsOf(source)
        .filter(({ selector }) =>
          selector
            .split(',')
            .some(part => PAGE_SCOPE.test(part) && CHROME_TARGET.test(part))
        )
        .map(({ selector, line }) => `${path}:${line} ${selector}`)
    );
    expect(
      offenders,
      `Move these into ${CHROME_OWNER} under .${CHROME_CLASS} so every marketing page shares the homepage header and column`
    ).toEqual([]);
  });

  it('keeps every .marketing-chrome rule in the chrome owner and the header owner', () => {
    const owners = webCss
      .filter(({ source }) =>
        selectorsOf(source).some(({ selector }) =>
          new RegExp(`\\.${CHROME_CLASS}(?![\\w-])`).test(selector)
        )
      )
      .map(({ path }) => path);
    expect(owners.sort()).toEqual([CHROME_OWNER, CHROME_NAV_OWNER].sort());
  });

  it('owns the homepage column, docked gutter and nav geometry', () => {
    const source = readFileSync(resolve(process.cwd(), CHROME_OWNER), 'utf8');
    const selectors = selectorsOf(source).map(({ selector }) => selector);
    const has = (needle: string) =>
      selectors.some(selector => selector.includes(needle));

    expect(has(`.${CHROME_CLASS} .public-container`)).toBe(true);
    expect(
      has(
        `body:has(.${CHROME_CLASS}) .public-container:not(.public-container--bleed)`
      )
    ).toBe(true);
    expect(has(`.${CHROME_CLASS} .header-nav--docked`)).toBe(true);
    const nav = selectorsOf(
      readFileSync(resolve(process.cwd(), CHROME_NAV_OWNER), 'utf8')
    ).map(({ selector }) => selector);
    expect(
      nav.some(selector =>
        selector.includes(
          `.${CHROME_CLASS} .marketing-glass-header .marketing-glass-header__nav-link`
        )
      )
    ).toBe(true);
    // 96px margins and 1248px of content at 1440, 3rem below 1280, 1rem below 768.
    expect(source).toMatch(/--marketing-chrome-content-max:\s*78rem/);
    expect(source).toMatch(/--marketing-chrome-margin:\s*6rem/);
    expect(source).toMatch(/--marketing-chrome-margin:\s*3rem/);
    expect(source).toMatch(/--marketing-chrome-margin:\s*1rem/);
    expect(source).toMatch(
      /--ds-public-gutter:\s*var\(--marketing-chrome-gutter\)/
    );
    // The bleed override keeps escaping the column.
    expect(source).toContain(':not(.public-container--bleed)');
  });

  it('loads the chrome with the header, so every PublicPageShell mount has it', () => {
    const header = readFileSync(
      resolve(process.cwd(), 'components/site/MarketingHeader.tsx'),
      'utf8'
    );
    expect(header).toContain("import './MarketingChrome.css';");
    const shell = readFileSync(
      resolve(process.cwd(), 'components/site/PublicPageShell.tsx'),
      'utf8'
    );
    expect(shell).toMatch(
      /canonicalMarketingHeader\s*&&\s*PUBLIC_SHELL_MARKETING_CHROME_CLASS/
    );
  });

  it.each(['app/(home)/layout.tsx', 'app/(marketing)/layout.tsx'])(
    '%s takes the shared chrome through canonicalMarketingHeader',
    sourcePath => {
      const source = readFileSync(resolve(process.cwd(), sourcePath), 'utf8');
      expect(source).toMatch(/<PublicPageShell[\s\S]*canonicalMarketingHeader/);
      // No layout re-declares the page column or header on its own root.
      expect(source).not.toMatch(/max-w-|public-container|--ds-public-gutter/);
    }
  );
});
