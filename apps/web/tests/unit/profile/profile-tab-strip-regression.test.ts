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
const PAC = readFileSync(
  join(WEB_ROOT, 'components/features/profile/pac/ProfilePacCard.tsx'),
  'utf8'
);

describe('public profile tab strip (JOV-17936)', () => {
  it('renders one in-page sticky strip with no floating dock material', () => {
    expect(NAV).toContain(
      "className={cn('profile-tab-strip shrink-0', className)}"
    );
    expect(NAV).not.toContain('profile-floating-tab-bar');
    expect(NAV).not.toContain('profile-liquid-glass-nav');
    expect(NAV.match(/profile-bottom-nav-indicator/g)).toHaveLength(1);
    expect(CSS).not.toContain('profile-liquid-glass-nav');
    expect(CSS).not.toContain('.profile-floating-tab-bar');
    expect(CSS).toMatch(
      /:where\(\.profile-tab-strip\) \{[^}]*position:\s*sticky;[^}]*top:\s*var\(--profile-tab-strip-top\);/
    );
    // The strip mounts inside the scroll region, right after the identity
    // header, so it sits above the first card.
    expect(SURFACE).toMatch(
      /<ProfileIdentityHeader[\s\S]{0,1600}\/>\s*\{usesPanes \? \(\s*<ProfileTabPanes[\s\S]{0,200}renderTabBar=\{renderTabBar\}/
    );
    expect(SURFACE).toMatch(/const renderTabBar = [\s\S]{0,200}<BottomTabBar/);
    expect(SURFACE).toContain('CONTENT_SAFE_AREA_BOTTOM_PADDING');
    expect(SURFACE).toContain('profile-content-column');
  });

  it('never fakes 3D: no sheen, rim, bevel, drop shadow or blur on the strip', () => {
    const rules = [
      ...CSS.matchAll(/:where\(\.profile-tab-strip[^)]*\)[^{]*\{[^}]*\}/g),
    ].map(match => match[0]);
    expect(rules.length).toBeGreaterThan(3);
    for (const rule of rules) {
      expect(rule).not.toContain('linear-gradient');
      expect(rule).not.toContain('backdrop-filter');
      expect(rule).not.toMatch(/box-shadow:[^;]*\b0 \d+px \d+px/);
      expect(rule).not.toContain('--profile-dock-rim');
      expect(rule).not.toContain('--profile-dock-sheen');
      expect(rule).not.toContain('--profile-dock-lens-sheen');
    }
  });

  it('shows icons named by their words in 44px targets and marks one active page', () => {
    expect(NAV).toContain(
      'profile-tab-strip__grid relative grid h-11 items-center'
    );
    expect(NAV).toContain('profile-tab-strip__item relative flex h-full');
    expect(NAV).toContain("aria-current={isActive ? 'page' : undefined}");
    expect(NAV).toContain('aria-label={label}');
    expect(NAV).toContain("from 'lucide-react'");
    expect(NAV).toContain("'profile-tab-strip__icon size-5 shrink-0'");
    expect(NAV).not.toContain('sr-only');
  });

  it('marks the active tab with a short 2px line, 16px above the content, no divider (Tim, Dec 23)', () => {
    const lens = CSS.slice(CSS.indexOf(':where(.profile-tab-strip__lens) {'));
    expect(lens.slice(0, 600)).toMatch(/bottom:\s*0;/);
    expect(lens.slice(0, 600)).toMatch(/height:\s*var\(--space-0-5\);/);
    const line = CSS.slice(
      CSS.indexOf(':where(.profile-tab-strip__lens)::after {')
    );
    expect(line.slice(0, 300)).toMatch(/width:\s*var\(--space-5\);/);
    expect(line.slice(0, 300)).toMatch(
      /background:\s*var\(--color-on-media\);/
    );
    const strip = CSS.slice(CSS.indexOf(':where(.profile-tab-strip) {'));
    const stripRule = strip.slice(0, strip.indexOf('}'));
    expect(stripRule).toMatch(
      /padding:\s*0 var\(--page-pad\) var\(--space-4\);/
    );
    expect(stripRule).not.toContain('box-shadow');
    const stuck = CSS.slice(
      CSS.indexOf(':where(.profile-tab-strip[data-stuck="true"]) {')
    );
    expect(stuck.slice(0, stuck.indexOf('}'))).not.toContain('box-shadow');
  });

  it('has reduced transparency, contrast, forced-colors, and motion fallbacks', () => {
    expect(CSS).toContain('@media (prefers-reduced-transparency: reduce)');
    expect(CSS).toContain(
      ':root[data-reduced-transparency="true"] .profile-tab-strip[data-stuck="true"]'
    );
    expect(CSS).toContain('@media (prefers-contrast: more)');
    expect(CSS).toContain('@media (forced-colors: active)');
    expect(CSS).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]{0,200}profile-tab-strip[\s\S]{0,200}transition:\s*none/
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
    expect(PAC).toContain("? 'profile-glass-pill'");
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
