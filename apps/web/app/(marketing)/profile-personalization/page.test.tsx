import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ProfilePersonalizationPage, { metadata } from './page';

describe('ProfilePersonalizationPage', () => {
  it('keeps the complete hero headline within the shared two-line contract', () => {
    render(<ProfilePersonalizationPage />);

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Put your latest work first with Jovie',
    });
    expect(heading).toHaveClass('ai-hero-title', 'marketing-h1-max-two-lines');
    expect(heading).not.toHaveAttribute('data-wrap');
    expect(
      screen.getByText(/Jovie uses AI to decide what to feature/)
    ).toBeInTheDocument();
  });

  it('pins twitter share attribution to the canonical X handle', () => {
    expect(metadata.twitter?.site).toBe('@meetjovie');
    expect(metadata.twitter?.creator).toBe('@meetjovie');

    const source = readFileSync(resolve(__dirname, 'page.tsx'), 'utf8');
    expect(source).toContain('COMPANY_IDENTITY.xHandle');
    expect(source).not.toContain('@jovieapp');
  });

  it('declares its own canonical now that the root layout no longer sets one', () => {
    expect(metadata.alternates?.canonical).toBe('/profile-personalization');
  });
});
