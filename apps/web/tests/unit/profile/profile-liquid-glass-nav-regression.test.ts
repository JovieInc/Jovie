import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = process.cwd();
const NAV = readFileSync(
  join(WEB_ROOT, 'components/features/profile/nav/BottomTabBar.tsx'),
  'utf8'
);
const SURFACE = readFileSync(
  join(
    WEB_ROOT,
    'components/features/profile/templates/ProfileCompactSurface.tsx'
  ),
  'utf8'
);
const CSS = readFileSync(join(WEB_ROOT, 'styles/design-system.css'), 'utf8');
const REPO_ROOT = join(WEB_ROOT, '..', '..');

const PAC = readFileSync(
  join(WEB_ROOT, 'components/features/profile/pac/ProfilePacCard.tsx'),
  'utf8'
);
// The pill's tone-to-token mapping lives with the extracted atom; the PAC card
// still owns which tone and shape its listen slot asks for.
// The pill's faces live in its canonical atom since the 2026-12 extraction.
const PILL = readFileSync(
  join(REPO_ROOT, 'packages/ui/atoms/profile-pill.tsx'),
  'utf8'
);

describe('public profile Liquid Glass navigation', () => {
  it('renders one floating navigation material with no nested glass', () => {
    expect(NAV).toContain('profile-floating-tab-bar');
    expect(NAV).toContain(
      "className='profile-liquid-glass-nav h-8 rounded-full border px-px'"
    );
    // One pixel of inline padding plus the 1px border gives the lens the same
    // 2px optical edge inset as its 28px face inside the 32px rail.
    expect(NAV).not.toContain(
      "className='profile-liquid-glass-nav h-8 rounded-full border px-1'"
    );
    // The bar owns the only backdrop-filter; the shared lens and the tab
    // cells are tint only.
    expect(CSS).toMatch(
      /:where\(\.profile-liquid-glass-nav\) \{[^}]*\bbackdrop-filter:\s*blur\(var\(--liquid-glass-blur\)\)/
    );
    expect(CSS).not.toMatch(
      /:where\(\.profile-liquid-glass-nav__lens\) \{[^}]*backdrop-filter/
    );
    expect(NAV.match(/profile-bottom-nav-indicator/g)).toHaveLength(1);
    expect(SURFACE).toContain('CONTENT_SAFE_AREA_BOTTOM_PADDING');
    const desktopHomeLayoutStart = CSS.indexOf(
      '/* From md up the compact surface'
    );
    expect(desktopHomeLayoutStart).toBeGreaterThan(0);
    const compactHomeBaseLayout = CSS.slice(0, desktopHomeLayoutStart);
    expect(compactHomeBaseLayout).toMatch(
      /\.profile-content-column\s*\n\s*\) \{\s*margin-bottom:\s*var\(--profile-bottom-nav-height\)/
    );
    expect(compactHomeBaseLayout).toMatch(
      /\.profile-content-scroll-region \{\s*padding-bottom:\s*0;/
    );
    // JOV-6617: the reservation covers every mode (listen/tour/about/subscribe
    // included), not only data-mode="profile" home content.
    expect(compactHomeBaseLayout).not.toMatch(
      /data-mode="profile"[^}]*\.profile-content-column[^}]*margin-bottom/
    );
    expect(SURFACE).toContain('profile-content-column');
    expect(CSS).toMatch(
      /\.profile-floating-tab-bar\)[\s\S]{0,180}position:\s*absolute[\s\S]{0,120}pointer-events:\s*none/
    );
    expect(CSS).not.toMatch(
      /\.profile-liquid-glass-nav__item\)[\s\S]{0,420}backdrop-filter/
    );
  });

  it('keeps a 32px visual rail, explicit 44px targets, icon-only labels, and one active page', () => {
    expect(NAV).toContain(
      'profile-liquid-glass-nav__grid relative -my-1.5 grid h-11'
    );
    expect(NAV).toContain(
      'profile-liquid-glass-nav__item relative flex h-full'
    );
    expect(NAV).toContain("aria-current={isActive ? 'page' : undefined}");
    expect(NAV).toContain('profile-liquid-glass-nav__label sr-only');
    expect(NAV).toContain('profile-liquid-glass-nav__icon h-4 w-4');
    expect(CSS).toMatch(
      /\.profile-liquid-glass-nav\)[\s\S]{0,120}height:\s*var\(--space-8\)/
    );
    // 44px hit row centered on the 30px content box inside the 1px border.
    expect(CSS).toMatch(
      /\.profile-liquid-glass-nav__grid\)[\s\S]{0,140}height:\s*var\(--space-11\)[\s\S]{0,200}margin-block:\s*calc\(\s*\(var\(--space-8\) - var\(--space-px\) \* 2 - var\(--space-11\)\)\s*\/\s*2\s*\)/
    );
    // Compact visible lens (28px) inside the 32px rail.
    expect(CSS).toMatch(
      /:where\(\.profile-liquid-glass-nav__lens\) \{[^}]*height:\s*var\(--space-7\)/
    );
    expect(CSS).not.toMatch(
      /\.profile-liquid-glass-nav__label\)[\s\S]{0,520}(?:position:\s*static|width:\s*auto|height:\s*auto|overflow:\s*visible|clip:\s*auto|clip-path:\s*none)/
    );
  });

  it('has reduced transparency, contrast, forced-colors, and motion fallbacks', () => {
    expect(CSS).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(CSS).toContain(
      ':root[data-reduced-transparency="true"] .profile-liquid-glass-nav'
    );
    expect(CSS).toContain('@media (prefers-contrast: more)');
    expect(CSS).toContain('@media (forced-colors: active)');
    expect(CSS).toMatch(
      /prefers-reduced-transparency:\s*reduce[\s\S]{0,260}--tw-backdrop-blur:\s*initial[\s\S]{0,100}backdrop-filter:\s*none/
    );
    expect(CSS).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]{0,260}profile-liquid-glass-nav[\s\S]{0,200}transition:\s*none/
    );
  });

  it('renders the PAC listen slot as flat glass from the tab bar lens material', () => {
    // The rail listen slot keeps the glass tone; the featured mode card
    // swaps the face to the neutral card CTA through `shape`.
    expect(PAC).toMatch(
      /<PrimaryPill shape=\{pillShape\} tone='glass' href=\{listenHref\}>\s*\{listenLabel\}/
    );
    // Label resolves per release state; an upcoming subject never says Listen.
    expect(PAC).toMatch(
      /listenLabel = isPacReleaseUpcoming\(release\)\s*\?\s*'Coming soon'\s*:\s*isFeatured\s*\?\s*'Listen now'\s*:\s*'Listen'/
    );
    expect(PAC).toMatch(
      /<PrimaryPill\s+shape=\{pillShape\}\s+tone='glass'\s+href=\{listenHref\}\s+onClick=\{handlePlayClick\}/
    );
    expect(PILL).toContain("? 'profile-glass-pill'");
    const pill =
      CSS.match(/:where\(\.profile-glass-pill\) \{[^}]*\}/)?.[0] ?? '';
    expect(pill).toContain('var(--profile-dock-lens-bg)');
    expect(pill).toContain('var(--profile-dock-lens-rim)');
    // Flat: no nested blur and no heavy drop shadow; geometry via inset only.
    expect(pill).not.toContain('backdrop-filter');
    expect(pill).not.toMatch(/box-shadow:[^;]*\b0 \d+px \d+px/);
    expect(CSS).toContain(':root.high-contrast .profile-glass-pill');
  });

  it('renders the identity Listen action as the flat frosted variant of the same glass', () => {
    const flat =
      CSS.match(/:where\(\.profile-glass-pill--flat\) \{[^}]*\}/)?.[0] ?? '';
    // Same dock tokens as the lens, no second glass recipe.
    expect(flat).toContain('var(--profile-dock-lens-bg)');
    expect(flat).toContain('var(--profile-dock-border)');
    expect(flat).toContain('border-radius: 10px');
    expect(flat).toContain('backdrop-filter: blur(var(--space-4))');
    // Flat: no sheen gradient, no top-rim bevel, no drop shadow.
    expect(flat).not.toContain('linear-gradient');
    expect(flat).not.toContain('--profile-dock-lens-rim');
    expect(flat).not.toMatch(/box-shadow:[^;]*\b0 \d+px \d+px/);
    // Reduced transparency and high contrast drop the blur.
    expect(CSS).toContain(':root.high-contrast .profile-glass-pill--flat');
  });
});
