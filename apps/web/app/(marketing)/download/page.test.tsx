import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/image', () => ({
  default: (props: { readonly alt: string; readonly src?: string }) => (
    <img alt={props.alt} src={props.src ?? '/image.webp'} />
  ),
}));

import DownloadPage from './page';

describe('DownloadPage hero layout', () => {
  it('keeps the mobile hero copy box from growing into the centered column', () => {
    render(<DownloadPage />);
    expect(
      screen.getAllByRole('link', { name: 'Download for Mac' })[0]
    ).toHaveAttribute('data-size', 'marketing-page');

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Jovie, Installed Where You Work.',
    });
    expect(heading).toHaveClass('min-h-18', 'sm:min-h-30', 'line-clamp-2');
    expect(heading.className).not.toContain('marketing-h1-natural');

    const copy = heading.parentElement;
    expect(copy).toHaveClass('max-w-xl', 'max-sm:min-h-103');
    expect(copy?.parentElement).toHaveClass('items-start');
    expect(copy?.parentElement).not.toHaveClass('items-center');
  });

  it('steps the split-column hero down so the full headline stays inside two lines', () => {
    render(<DownloadPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Jovie, Installed Where You Work.',
      })
    ).toHaveClass('text-balance', 'sm:text-6xl', 'lg:text-5xl', 'xl:text-6xl');
  });

  it('does not call the shipped Mac app native', () => {
    render(<DownloadPage />);

    expect(document.body.textContent).not.toMatch(/\bnative\b/i);
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Everything In Jovie, Closer.',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The same Jovie account you use on the web, in your Dock.'
      )
    ).toBeInTheDocument();
  });

  it('offers only what can be downloaded: no iPhone dead end', () => {
    render(<DownloadPage />);

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/not a public download/i);
    expect(text).not.toMatch(/iPhone status/i);
    expect(text).not.toMatch(/not available on this page/i);
    expect(document.getElementById('iphone')).toBeNull();
  });

  it('does not render decorative install filler cards (JOV-17136)', () => {
    const { container } = render(<DownloadPage />);

    const install = container.querySelector(
      '[data-testid="download-install-details"]'
    );
    expect(install).not.toBeNull();
    expect(install?.querySelectorAll('svg')).toHaveLength(0);
    expect(install?.querySelectorAll('article')).toHaveLength(0);
    expect(install?.textContent).toContain('Quiet After You Install.');
    expect(install?.textContent).toContain('Operating System');
  });

  it('keeps every install requirement in one list', () => {
    const { container } = render(<DownloadPage />);

    expect(container.querySelectorAll('dl')).toHaveLength(1);
    expect(
      [...container.querySelectorAll('dl dd')].map(fact => fact.textContent)
    ).toEqual([
      'macOS 13 Ventura or later',
      'Apple Silicon or Intel Mac',
      '4 GB RAM minimum, 8 GB recommended',
      '600 MB free disk space',
      'Internet connection required',
      'Developer ID signed and Apple notarized',
    ]);
  });

  it('gives phones their own capture of each app screen', () => {
    render(<DownloadPage />);

    for (const [name, desktop, phone] of [
      [/^The Audience screen/, 'audience-overview', 'audience-overview-phone'],
      [/^The Releases screen/, 'release-catalog', 'release-catalog-phone'],
    ] as const) {
      const sources = screen
        .getAllByRole('img', { name })
        .map(image => image.getAttribute('src'));
      expect(sources).toHaveLength(2);
      expect(sources[0]).toContain(`/${desktop}.png`);
      expect(sources[1]).toContain(`/${phone}.png`);
    }
  });

  it('shows one legible device shot in the hero with nothing overlapping it', () => {
    const { container } = render(<DownloadPage />);

    const hero = container.querySelector(
      '[data-testid="marketing-section-hero"]'
    );
    expect(hero).not.toBeNull();
    // Product shots carry alt text; a decorative backdrop has alt="".
    const shots = [...(hero?.querySelectorAll('img') ?? [])].filter(img =>
      img.getAttribute('alt')
    );
    expect(new Set(shots.map(shot => shot.getAttribute('alt'))).size).toBe(1);
    expect(hero?.querySelector('[data-overlap]')).toBeNull();
    const shot = hero?.querySelector(
      '[data-testid="download-desktop-screenshot"]'
    );
    // Full container width below the copy, never squeezed into a half column.
    expect(shot?.className).not.toMatch(/absolute/);
  });
});
