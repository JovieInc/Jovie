import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { marketingOgImage } from '@/data/marketingOgCards';
import AlternativesIndexPage, { metadata } from './page';

describe('AlternativesIndexPage', () => {
  it('renders the alternatives hub heading and links to published alternatives', () => {
    render(<AlternativesIndexPage />);

    expect(
      screen.getByRole('heading', { name: 'Alternatives for artists' })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Linktree' })).toHaveAttribute(
      'href',
      `${APP_ROUTES.ALTERNATIVES}/linktree`
    );
    expect(screen.getByRole('link', { name: 'Link in Bio' })).toHaveAttribute(
      'href',
      `${APP_ROUTES.ALTERNATIVES}/link-in-bio`
    );
  });

  it('builds noindex-follow metadata with the alternatives share card', () => {
    expect(metadata.robots).toMatchObject({ index: false, follow: true });
    expect(metadata.alternates?.canonical).toBe(
      `https://jov.ie${APP_ROUTES.ALTERNATIVES}`
    );
    expect(metadata.openGraph).toMatchObject({
      title: 'Alternatives | Jovie',
      url: `https://jov.ie${APP_ROUTES.ALTERNATIVES}`,
      type: 'website',
      images: [marketingOgImage('alternatives')],
    });
    expect(metadata.twitter).toEqual({
      card: 'summary_large_image',
      images: [marketingOgImage('alternatives').url],
    });
  });

  it('labels the starting-point list with its section heading', () => {
    render(<AlternativesIndexPage />);

    const section = screen.getByRole('region', {
      name: 'Choose A Starting Point',
    });
    expect(section).toContainElement(
      screen.getByRole('link', { name: 'Linktree' })
    );
    expect(section).toContainElement(
      screen.getByRole('link', { name: 'Link in Bio' })
    );
  });
});
