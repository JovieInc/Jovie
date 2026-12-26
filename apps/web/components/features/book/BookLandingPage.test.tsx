import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BookLandingPage, formatBookMetaLine } from './BookLandingPage';
import { DEMO_BOOK_LANDING } from './demo-book';

vi.mock('next/image', () => ({
  default: (props: { readonly alt: string; readonly className?: string }) => (
    <img alt={props.alt} className={props.className} />
  ),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/mara/signal-over-noise',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/tracking/json-beacon', () => ({ postJsonBeacon: vi.fn() }));

describe('BookLandingPage', () => {
  it('shows the cover, title, subtitle, author and meta line', () => {
    render(<BookLandingPage {...DEMO_BOOK_LANDING} />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Signal Over Noise' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('A Field Guide to Doing Fewer Things Better')
    ).toBeInTheDocument();
    expect(screen.getByTestId('book-landing-byline')).toHaveTextContent(
      'Mara Ellison'
    );
    expect(
      screen.getByText('Northlight · 2025 · Hardcover, Ebook, Audiobook')
    ).toBeInTheDocument();
    expect(screen.getByTestId('smart-link-artwork')).toHaveAttribute(
      'data-artwork-shape',
      'book'
    );
  });

  it('uses readable metadata text on the fallback when the cover is missing', () => {
    render(
      <BookLandingPage
        {...DEMO_BOOK_LANDING}
        book={{ ...DEMO_BOOK_LANDING.book, coverUrl: null }}
      />
    );

    expect(
      screen.getByText('Northlight · 2025 · Hardcover, Ebook, Audiobook')
    ).toHaveClass('text-white/60');
  });

  it('shows an empty state when no store has the book', () => {
    render(<BookLandingPage {...DEMO_BOOK_LANDING} stores={[]} />);
    expect(screen.getByText('No store links yet.')).toBeInTheDocument();
  });

  it('draws the store glyph in the button text colour, not a muted grey', () => {
    render(<BookLandingPage {...DEMO_BOOK_LANDING} />);
    const button = screen.getByRole('link', { name: /^Get the Book with / });
    const glyphs = button.querySelectorAll('svg');
    expect(glyphs.length).toBeGreaterThan(0);
    for (const glyph of glyphs)
      expect(glyph.getAttribute('class') ?? '').not.toContain(
        'text-muted-foreground'
      );
  });

  it('opens the menu and share drawer on demand', async () => {
    const user = userEvent.setup();
    render(<BookLandingPage {...DEMO_BOOK_LANDING} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /menu/i }));
    const menu = await screen.findByRole('dialog', { name: 'Menu' });
    const row = within(menu).getByRole('button', { name: 'Share' });
    expect(row).toHaveClass('profile-drawer-row', 'gap-4', 'text-base');
    expect(within(menu).getByRole('button', { name: 'Close' })).toBeVisible();
    row.focus();
    await user.keyboard('{Enter}');
    const share = await screen.findByRole('dialog', { name: 'Share' });
    expect(
      await within(share).findByRole('button', { name: 'Copy Link' })
    ).toBeInTheDocument();
  });

  it('formats the meta line from what is known', () => {
    expect(
      formatBookMetaLine({
        publisher: null,
        publishedYear: '2025',
        formats: ['ebook'],
      })
    ).toBe('2025 · Ebook');
  });
});
