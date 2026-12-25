import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PayLanding } from '@/components/features/pay/PayLanding';

vi.mock('@/features/home/claim-handle', () => ({
  ClaimHandleForm: () => (
    <form aria-label='Claim handle'>
      <input aria-label='Choose your handle' type='text' />
      <button type='submit'>Claim</button>
    </form>
  ),
}));

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const sourcePath = join(appRoot, 'components/features/pay/PayLanding.tsx');

const inlineStylePattern = /style=\{\{/;
const rawAlphaColorPattern = /\brgba?\(/i;
const rawGradientPattern = /(?:linear|radial)-gradient/i;
const directPrimaryActionPattern = /public-action-primary|Claim Your Handle/;

describe('pay landing System B source contract', () => {
  it('does not number its how-it-works steps', async () => {
    const source = await readFile(sourcePath, 'utf8');
    // The sr-only order hint is for assistive tech, never visible text.
    const visible = source.replace(
      /<span className='sr-only'>[^<]*<\/span>/g,
      ''
    );

    expect(visible).not.toMatch(/Step \{/);
  });

  it('keeps the claim handle surface on shared System B primitives', async () => {
    const source = await readFile(sourcePath, 'utf8');

    expect(source).not.toMatch(inlineStylePattern);
    expect(source).not.toMatch(rawAlphaColorPattern);
    expect(source).not.toMatch(rawGradientPattern);
    expect(source).not.toMatch(directPrimaryActionPattern);
    expect(source).not.toContain("from '@jovie/ui'");
    expect(source).not.toContain('@/constants/routes');
    expect(source).toContain('MarketingPageShell');
    expect(source).toContain('bg-base text-primary-token');
    expect(source.match(/<ClaimHandleForm/g) ?? []).toHaveLength(1);
  });

  it('keeps headings clear of the two-line H1 clamp and the card rows', async () => {
    const source = await readFile(sourcePath, 'utf8');

    // JOV-7230: a 12ch H1 wrapped to three lines and the global two-line
    // clamp cut it to "into a…"; mt-0 pulled card rows onto the H2 descenders.
    expect(source).not.toMatch(/marketing-h1-linear[^']*max-w-\[1[0-5]ch\]/);
    expect(source).not.toMatch(/homepage-section-stack mt-0/);
  });

  it('shows the live pay content in the shared phone hero, for looking only', () => {
    const request = vi.spyOn(globalThis, 'fetch');
    render(<PayLanding />);

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute(
      'data-marketing-variant',
      'split-screenshot-right'
    );
    const preview = within(screen.getByTestId('pay-hero')).getByRole('img');
    expect(hero).toContainElement(preview);
    expect(preview).toHaveAccessibleName(/^The pay screen/);
    expect(preview).toHaveTextContent('Pay Ivo Lindqvist');
    expect(preview).toHaveTextContent('Send $10 in Venmo.');
    expect(preview).not.toHaveTextContent('Tim White');
    for (const control of preview.querySelectorAll('button, a, input')) {
      expect(control.closest('[inert]')).not.toBeNull();
    }
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(request).not.toHaveBeenCalled();
    request.mockRestore();
    expect(
      within(hero).getByRole('link', { name: 'Claim your profile' })
    ).toHaveAttribute('data-primary-action', 'true');
    expect(
      within(hero).getByRole('link', { name: 'See how it works' })
    ).toHaveAttribute('href', '#how-it-works');
  });

  it('keeps the final claim section to the handle form action path', () => {
    render(<PayLanding />);

    expect(screen.getByTestId('marketing-section-hero')).toHaveAttribute(
      'aria-labelledby',
      'pay-hero-heading'
    );
    expect(
      screen.getByRole('heading', {
        name: /turn every payment into a follower/i,
      })
    ).toHaveAttribute('id', 'pay-hero-heading');

    const finalHeading = screen.getByRole('heading', {
      name: /start turning payments into followers/i,
    });
    const finalSection = finalHeading.closest('section');

    expect(finalSection).not.toBeNull();

    const finalScope = within(finalSection as HTMLElement);
    expect(
      finalScope.getByRole('textbox', { name: /choose your handle/i })
    ).toBeInTheDocument();
    expect(
      finalScope.getByRole('button', { name: 'Claim' })
    ).toBeInTheDocument();
    expect(finalScope.queryByRole('link')).not.toBeInTheDocument();

    const finalControls = finalSection?.querySelectorAll(
      'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="textbox"]'
    );
    expect(finalControls).toHaveLength(2);
  });

  it('keeps one accent light across the page', () => {
    const { container } = render(<PayLanding />);

    const accents = [...container.querySelectorAll('[data-accent]')].map(
      element => element.getAttribute('data-accent')
    );
    expect(accents).toEqual(['ion']);
    expect(container.querySelector('.hero-glow')).toBeNull();
    expect(container.querySelector('[class*="hero-photo"]')).toBeNull();
  });

  it('gives the hero H1 enough measure to paint both Pen lines', () => {
    render(<PayLanding />);

    // JOV-7230: every marketing h1 is shell-clamped to two painted lines.
    // At the old max-w-[12ch] the headline needed three lines and truncated
    // to "Turn every payment into a…" — Pen pRZwv/c4Zbtc shows the full
    // two-line "Turn every payment / into a follower."
    const heading = screen.getByRole('heading', {
      name: /turn every payment into a follower/i,
    });
    expect(heading.className).not.toMatch(/max-w-\[\d+ch\]/);
  });

  it('keeps every section H2 on the descender-safe section type', () => {
    const { container } = render(<PayLanding />);

    // JOV-7230: .marketing-h2-linear drops to line-height 1 at 1280px+, which
    // clips descenders. .marketing-type-section holds 1.12 at every width.
    const headings = container.querySelectorAll('h2');
    expect(headings).toHaveLength(4);
    for (const heading of headings) {
      expect(heading).toHaveClass('marketing-type-section');
      expect(heading.className).not.toMatch(/marketing-h2-linear|leading-none/);
    }
  });

  it('proves each section with a captured picture, not boxed text (JOV-17949)', () => {
    const { container } = render(<PayLanding />);

    for (const [selector, shot] of [
      ['#how-it-works', 'pay-qr-code'],
      ['[data-marketing-occurrence="benefits"]', 'pay-profile-phone'],
      ['[data-marketing-occurrence="use-cases"]', 'pay-audience'],
    ] as const) {
      const section = container.querySelector(selector) as HTMLElement;
      const images = [...section.querySelectorAll('img')];
      expect(images.length, selector).toBeGreaterThan(0);
      expect(
        decodeURIComponent(images[0]?.getAttribute('src') ?? '')
      ).toContain(`/product-shots/${shot}.webp`);
      // Only the first-screen picture may load eagerly.
      for (const image of images) {
        expect(image).toHaveAttribute('loading', 'lazy');
      }
      expect(section.querySelectorAll('p'), selector).toHaveLength(1);
    }
    expect(container.querySelector('.homepage-surface-card')).toBeNull();
    expect(container.querySelector('.homepage-section-intro')).toBeNull();
  });
});

describe('quiet feature surfaces (JOV-17137)', () => {
  it('renders the steps as an ordered list with non-visible step counts', () => {
    const { container } = render(<PayLanding />);

    const list = container.querySelector('ol');
    expect(list).not.toBeNull();
    const counts = Array.from(list!.querySelectorAll('li > span.sr-only')).map(
      node => node.textContent
    );
    expect(counts).toEqual(['Step 1', 'Step 2', 'Step 3']);
  });

  it('keeps PayLanding free of decorative icon glyphs and tile wrappers', async () => {
    const source = await readFile(sourcePath, 'utf8');

    expect(source).not.toContain("from 'lucide-react'");
    expect(source).not.toMatch(/flex h-1[01] w-1[01]/);
    expect(source).not.toMatch(/<step\.icon|<benefit\.icon|<uc\.icon/);
  });

  it('renders use cases as a text list without icon tiles', () => {
    const { container } = render(<PayLanding />);

    const useCases = container.querySelector(
      '[data-marketing-occurrence="use-cases"]'
    );
    expect(useCases).not.toBeNull();
    expect(useCases?.querySelectorAll('svg')).toHaveLength(0);
    expect(useCases?.querySelectorAll('.homepage-surface-card')).toHaveLength(
      0
    );
    expect(
      within(useCases as HTMLElement).getByText('Market stalls')
    ).toBeInTheDocument();
  });
});

const OWN_WIDTH_CAP =
  /max-w-(?:300|315|280|4xl|6xl|linear-content)|--homepage-section-max/;

describe('single container width', () => {
  it.each(['components/features/pay/PayLanding.tsx'])(
    '%s takes its width from the shared container, not its own cap',
    file => {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      expect(source).not.toMatch(OWN_WIDTH_CAP);
    }
  );
});
