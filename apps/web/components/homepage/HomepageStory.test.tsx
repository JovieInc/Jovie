import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_HOME_SPEC } from '@/lib/content-records/marketing-page';
import { HomepageSpecSections } from './HomepageSpecSections';

vi.mock('@/lib/analytics', () => ({ track: vi.fn(), page: vi.fn() }));
describe('Approved homepage', () => {
  it('walks from profile to artist search with the current offer', () => {
    const { container } = render(
      <HomepageSpecSections sections={DEFAULT_HOME_SPEC.sections} />
    );
    expect(
      [...container.querySelectorAll('h1,h2')].map(el => el.textContent)
    ).toEqual([
      'Make your work easy to find.',
      'Nothing to build.',
      'Share your music with one link.',
      'Keep the people who listen.',
      'Your page is free. Pro is $20 a month.',
      'Start with your artist name.',
    ]);
    expect(screen.getByTestId('homepage-primary-cta')).toHaveAttribute(
      'href',
      '/start'
    );
    expect(screen.getByText('See a live profile')).toHaveAttribute(
      'href',
      '/tim'
    );
    expect(screen.getByRole('searchbox')).toHaveAttribute(
      'name',
      'artist_name'
    );
    expect(screen.getByRole('form')).toHaveAttribute('action', '/start');
    expect(
      screen.getByText('Not on Spotify? Create your profile')
    ).toHaveAttribute('href', '/start#start-from-scratch');
    expect(container.querySelector('[href*="plan="]')).toBeNull();
    expect(screen.getByText('Jovie Pro')).toBeVisible();
    expect(
      container.querySelector('[src*="tim-white"],[src*="template-profile"]')
    ).toBeNull();
  });
});
