// Homepage frame contract (prod walk, 2026-11-09): every label, keycap and
// edge on `/` stays inside the frame it belongs to. It renders the real `/`
// page module, like the homepage contract, and reads the v3 stylesheets.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/analytics', () => ({ track: vi.fn(), page: vi.fn() }));
vi.mock('@/lib/content-records/store.server', async () => {
  const { MARKETING_PAGE_KIND } = await import(
    '@/lib/content-records/marketing-page'
  );
  return {
    getLiveContent: async () => ({
      data: MARKETING_PAGE_KIND.defaultRecord('home'),
      source: 'default',
      versionId: null,
      version: null,
      publishedAt: null,
    }),
  };
});
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/',
}));
vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, quality, ...rest } = props;
    void fill;
    void quality;
    return (
      <img alt='' data-priority={priority ? 'true' : undefined} {...rest} />
    );
  },
}));

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8');

async function renderHomePage() {
  const { default: HomePage } = await import('@/app/(home)/page');
  return render(await HomePage());
}

describe('homepage frames', { timeout: 60_000 }, () => {
  afterEach(() => {
    vi.resetModules();
  });

  it('keeps every label, keycap and edge inside its frame', async () => {
    const strip = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, '');
    const { container } = await renderHomePage();
    // The responsive hero owns the product frames. No chapter may draw
    // labels or connectors across a capture.
    const shot = container.querySelector('.hv3-shot');
    expect(shot?.querySelector('[data-real-capture="catalog"]')).toBeTruthy();
    expect(
      shot?.querySelector('[data-real-capture="profileRelease"]')
    ).toBeTruthy();
    expect(container.querySelector('[data-hv3-callout]')).toBeNull();
    expect(container.querySelector('[data-hv3-connector]')).toBeNull();
    // 03: no drawn palette or inspector; the specs chapter is the sheet.
    expect(container.querySelector('.hv3-palette, .hv3-insp')).toBeNull();
    // US spelling throughout.
    expect(container.textContent).not.toMatch(/recognis/i);
    // 04: the email field spans the role chips; the scrolled nav is opaque.
    const form = strip('components/homepage/v3/form.css');
    expect(form).toMatch(
      /@media \(min-width: 48rem\)\s*\{\s*\.hv3-form > div\s*\{\s*width: fit-content;\s*max-width: 100%;\s*\}\s*\.hv3-form \[data-slot="inline-subscribe"\]\s*\{\s*width: 100%;/
    );
    expect(strip('components/site/MarketingChrome.css')).toMatch(
      /\.marketing-chrome \.header-nav--docked\s*\{[^}]*--marketing-dock-glass: var\(--noir-ion-shell\);/
    );
  });
});
