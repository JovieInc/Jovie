import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HeaderNav,
  type HeaderNavProps,
} from '@/components/organisms/HeaderNav';

vi.mock('@clerk/nextjs', () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: false, userId: null }),
  useUser: () => ({ isLoaded: true, isSignedIn: false, user: null }),
  useSession: () => ({ isLoaded: true, isSignedIn: false, session: null }),
  useClerk: () => ({ setActive: async () => {} }),
  useSignIn: () => ({ fetchStatus: 'idle', errors: [], signIn: null }),
  SignedIn: () => null,
  SignedOut: ({ children }: { children: React.ReactNode }) => children,
}));

const ROOT = process.cwd();
const TARGET_DIRS = [
  join(ROOT, 'app', '(marketing)'),
  join(ROOT, 'components', 'features', 'home'),
  join(ROOT, 'components', 'features', 'pay'),
] as const;
const TARGET_FILES = [
  join(ROOT, 'components', 'organisms', 'HeaderNav.tsx'),
  join(ROOT, 'components', 'molecules', 'AuthActions.tsx'),
] as const;

const LEGACY_CTA_PATTERNS = [
  'btn-linear-login',
  'btn-linear-signup',
  'marketing-cta',
] as const;

function collectFiles(dir: string, results: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);

    if (stat.isDirectory()) {
      collectFiles(fullPath, results);
      continue;
    }

    if (fullPath.endsWith('.ts') || fullPath.endsWith('.tsx')) {
      results.push(fullPath);
    }
  }

  return results;
}

describe('public CTA guard', () => {
  afterEach(cleanup);

  it('renders the glass public CTA as the canonical growing marketing Button without changing navigation', () => {
    render(
      createElement<HeaderNavProps>(HeaderNav, {
        authMode: 'public-static',
        presentation: 'marketing-glass',
        publicCta: { href: '/start', label: 'Find yourself' },
      })
    );
    const cta = screen.getByRole('link', { name: 'Find yourself' });
    expect(cta).toHaveAttribute('href', '/start');
    const login = screen.getByRole('link', { name: 'Log in' });
    expect(login).toHaveAttribute('data-variant', 'ghost');
    for (const action of [login, cta]) {
      expect(action).toHaveAttribute('data-size', 'marketing-header');
      expect(action).toHaveClass(
        'min-h-7',
        'h-auto',
        'px-3',
        'text-marketing-button',
        'leading-tight',
        'before:min-h-11'
      );
      expect(action).not.toHaveClass('min-h-8');
    }
    expect(cta).toHaveAttribute('data-variant', 'primary');
    expect(cta).toHaveClass('marketing-glass-header__cta', 'focus-ring-themed');
    expect(cta).toHaveClass(
      'h-auto',
      'min-h-7',
      'before:h-full',
      'before:min-h-11'
    );
    expect(cta).not.toHaveClass('h-7', 'h-8');
    expect(screen.getAllByRole('link', { name: 'Find yourself' })).toHaveLength(
      1
    );
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute(
      'href',
      '/signin'
    );
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute(
      'href',
      '/support'
    );
    // Native text containment and real 44px hit ownership remain browser checks
    // in cookies.spec.ts hit-testing; JSDOM cannot certify rendered dimensions.
  });

  it('forwards the marketing mark size without changing the default header mark or CTA', () => {
    const props: HeaderNavProps = {
      authMode: 'public-static',
      presentation: 'marketing-glass',
      logoVariant: 'icon',
      publicCta: { href: '/start', label: 'Find yourself' },
    };
    const { rerender } = render(
      createElement<HeaderNavProps>(HeaderNav, {
        ...props,
        logoMarkSize: 'marketing',
      })
    );
    expect(document.querySelector('[data-brand-mark-size]')).toHaveAttribute(
      'data-brand-mark-size',
      '28'
    );
    expect(screen.getByRole('link', { name: 'Find yourself' })).toHaveAttribute(
      'href',
      '/start'
    );
    rerender(createElement<HeaderNavProps>(HeaderNav, props));
    expect(document.querySelector('[data-brand-mark-size]')).toHaveAttribute(
      'data-brand-mark-size',
      '20'
    );
  });

  it('puts the glass header content on the single public container', () => {
    render(
      createElement<HeaderNavProps>(HeaderNav, {
        authMode: 'public-static',
        presentation: 'marketing-glass',
      })
    );
    const shell = document.querySelector('.marketing-glass-header__shell');
    expect(shell).toHaveClass('public-container');
    expect(shell?.className).not.toMatch(/\bpx-|\bmax-w-/);
  });

  it('adds no competing CTA through the compact Customers flyout', () => {
    render(
      createElement<HeaderNavProps>(HeaderNav, {
        authMode: 'public-static',
        presentation: 'marketing-glass',
        publicCta: { href: '/signup', label: 'Request access' },
        flyoutMenus: [
          {
            id: 'customers',
            label: 'Customers',
            heading: 'Customers',
            links: [
              { href: '/investors', label: 'Investors' },
              { href: '/artist-profiles', label: 'Artists' },
            ],
          },
        ],
      })
    );
    fireEvent.pointerEnter(screen.getByRole('button', { name: /Customers/ }));
    const flyout = document.getElementById('marketing-header-flyout-customers');
    expect(flyout).toHaveClass('marketing-glass-header__flyout--compact');
    expect(flyout?.querySelectorAll('[data-variant]')).toHaveLength(0);
    expect(
      screen.getAllByRole('link', { name: 'Request access' })
    ).toHaveLength(1);
  });

  it('keeps deferred user-menu copy reachable from the public header language audit', () => {
    const files = JSON.parse(
      execFileSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import { collectScanFiles } from './scripts/invariants/icp-language/scan.mjs';
           import { loadConfig } from './scripts/invariants/icp-language/match.mjs';
           const config = { ...loadConfig(), pageRoots: [], seeds: ['apps/web/components/organisms/HeaderNav.tsx'] };
           console.log(JSON.stringify(collectScanFiles(undefined, config)));`,
        ],
        { cwd: join(ROOT, '..', '..'), encoding: 'utf8' }
      )
    ) as string[];

    expect(files).toContain(
      'apps/web/components/organisms/user-button/useUserButton.ts'
    );
  });

  it('audits the exact public CTA owner modules', () => {
    const authActionsSource = readFileSync(
      join(ROOT, 'components/molecules/AuthActions.tsx'),
      'utf8'
    );
    const headerNavSource = readFileSync(
      join(ROOT, 'components/organisms/HeaderNav.tsx'),
      'utf8'
    );

    expect(authActionsSource).toContain('export function AuthActions');
    expect(headerNavSource).toContain('export function HeaderNav');
    expect(headerNavSource).toContain('getHomepageFrontDoorCtaContract(');
    expect(headerNavSource).not.toContain('WAITLIST_ENABLED');
    expect(headerNavSource).toContain('publicCta = DEFAULT_PUBLIC_CTA');
    expect(headerNavSource).not.toContain("label: 'Request Access'");
  });

  it('keeps the nav variant resolvers in the extracted variants module', () => {
    const variantsSource = readFileSync(
      join(ROOT, 'components/organisms/header-nav-variants.ts'),
      'utf8'
    );
    const headerNavSource = readFileSync(
      join(ROOT, 'components/organisms/HeaderNav.tsx'),
      'utf8'
    );

    expect(variantsSource).toContain('export function getNavLinkVariantClass');
    expect(variantsSource).toContain('export function getNavGroupVariantClass');
    expect(variantsSource).toContain(
      'export function getNavContainerVariantClass'
    );
    expect(headerNavSource).toContain("from './header-nav-variants'");
  });

  it('keeps legacy public CTA classnames out of production marketing and key public feature surfaces', () => {
    const missingDirs = TARGET_DIRS.filter(dir => !existsSync(dir));
    const missingFiles = TARGET_FILES.filter(file => !existsSync(file));
    expect(missingDirs).toEqual([]);
    expect(missingFiles).toEqual([]);

    const files = [
      ...TARGET_DIRS.flatMap(dir => collectFiles(dir)),
      ...TARGET_FILES,
    ];

    const offenders = files.filter(filePath => {
      const contents = readFileSync(filePath, 'utf8');
      return LEGACY_CTA_PATTERNS.some(pattern => contents.includes(pattern));
    });

    expect(offenders).toEqual([]);
  });

  it('locks the public HeaderNav primary CTA to the marketing ActionButton size', () => {
    const headerPath = join(ROOT, 'components', 'organisms', 'HeaderNav.tsx');
    const contents = readFileSync(headerPath, 'utf8');
    const start = contents.indexOf('function HeaderPrimaryAuthLink(');
    const end = contents.indexOf('function GlassAuthActions(', start);

    expect(start, 'HeaderPrimaryAuthLink source exists').toBeGreaterThanOrEqual(
      0
    );
    expect(end, 'HeaderPrimaryAuthLink source is bounded').toBeGreaterThan(
      start
    );

    const primaryCta = contents.slice(start, end);

    // Waitlist-first Get started / Request Access uses the locked 32px minimum pill.
    // HeaderPrimaryAuthLink owns the single primary-variant CTA and defaults
    // to the marketing size; the minimal pill sign-in passes md explicitly.
    expect(primaryCta).toContain("size = 'marketing'");
    expect(primaryCta).toContain("variant='primary'");
    expect(primaryCta).not.toMatch(/\bsize='(?:sm|lg|xl)'/);
  });

  it('keeps homepage public auth as a labeled text MarketingSignInLink', () => {
    const headerNav = readFileSync(
      join(ROOT, 'components/organisms/HeaderNav.tsx'),
      'utf8'
    );
    const authActions = readFileSync(
      join(ROOT, 'components/molecules/AuthActions.tsx'),
      'utf8'
    );
    const marketingHeader = readFileSync(
      join(ROOT, 'components/site/MarketingHeader.tsx'),
      'utf8'
    );
    const marketingNavigation = readFileSync(
      join(ROOT, 'data/marketingNavigation.ts'),
      'utf8'
    );
    expect(authActions).toContain('export function AuthActions');

    expect(headerNav).toContain("minimalAuthLabel?: 'Sign in' | 'Log in'");
    expect(headerNav).toContain(
      "<MarketingSignInLink variant='ghost' label={minimalLabel} />"
    );
    expect(headerNav).toContain('focus-ring-themed shrink-0 whitespace-nowrap');
    const headerNavVariants = readFileSync(
      join(ROOT, 'components/organisms/header-nav-variants.ts'),
      'utf8'
    );
    expect(headerNavVariants).toContain('max-w-public-content lg:px-0');
    expect(headerNav).not.toContain('max-w-linear-content');
    expect(headerNav).not.toContain('linear-content-max');
    expect(headerNav).toContain('function HeaderPrimaryAuthLink');
    expect(headerNav).toContain(
      "cn('focus-ring-themed shrink-0 whitespace-nowrap', className)"
    );
    expect(headerNav).toContain('blur(var(--blur-header))');
    expect(headerNav).not.toContain('--linear-blur-header');
    expect(headerNav).not.toMatch(
      /minimalAuth[\s\S]*?<Button[\s\S]*?>Get started<\/Button>/
    );
    expect(headerNav).toContain(
      '<HeaderPrimaryAuthLink href={publicCta.href} label={publicCta.label} />'
    );
    expect(marketingNavigation).toContain("label: 'Log in'");
    expect(marketingNavigation).toContain("label: 'Find yourself'");
    expect(marketingHeader).toContain(
      'getHomepageFrontDoorCtaContract().primary'
    );
  });

  it('passes design-system identity variants to the mobile UserButton slot', () => {
    const headerNav = readFileSync(
      join(ROOT, 'components/organisms/HeaderNav.tsx'),
      'utf8'
    );

    // JOV-5349: the production mobile authenticated slot must render the
    // design-system showUserInfo variant, not the bare compact avatar.
    // Match structure, not indentation: formatter reflow must not break it.
    expect(headerNav).toMatch(
      /authenticatedUserSlot=\{\s*<LazyUserButton\s+showUserInfo\s+settingsHref=\{APP_ROUTES\.SETTINGS\}\s*\/>\s*\}/
    );
  });

  it('keys marketing nav links by href and label together', () => {
    const headerNav = readFileSync(
      join(ROOT, 'components/organisms/HeaderNav.tsx'),
      'utf8'
    );

    // Duplicate hrefs (e.g. two labels routing to the same page) must not
    // collide on the React key.
    expect(headerNav).toContain('key={`${link.href}:${link.label}`}');
  });
});

vi.mock('next/link', async () => {
  const { createElement, forwardRef } = await import('react');
  return {
    default: forwardRef<
      HTMLAnchorElement,
      import('react').ComponentProps<'a'> & { prefetch?: boolean }
    >(function PrefetchObservedLink({ prefetch, href, ...props }, ref) {
      return createElement('a', {
        ...props,
        href: href ?? '#',
        ref,
        'data-test-prefetch': String(prefetch),
      });
    }),
  };
});

it.each(['marketing-glass', 'default'] as const)(
  'keeps auth prefetch off and public navigation defaults in the %s header',
  presentation => {
    const view = render(
      createElement<HeaderNavProps>(HeaderNav, {
        authMode: 'public-static',
        presentation,
        publicCta: { href: '/signup', label: 'Get started' },
      })
    );
    expect(screen.getByRole('link', { name: 'Get started' })).toHaveAttribute(
      'data-test-prefetch',
      'false'
    );
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute(
      'data-test-prefetch',
      'false'
    );
    view.rerender(
      createElement<HeaderNavProps>(HeaderNav, {
        authMode: 'public-static',
        presentation,
        publicCta: { href: '/pricing', label: 'See plans' },
      })
    );
    expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute(
      'href',
      '/pricing'
    );
    expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute(
      'data-test-prefetch',
      'undefined'
    );
  }
);

it('marketing-glass header can render Log in without the primary CTA', () => {
  render(
    createElement<HeaderNavProps>(HeaderNav, {
      authMode: 'public-static',
      presentation: 'marketing-glass',
      publicCta: { href: '/pricing', label: 'See plans' },
      hidePublicCta: true,
    })
  );
  expect(screen.getByRole('link', { name: 'Log in' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'See plans' })).toBeNull();
});
