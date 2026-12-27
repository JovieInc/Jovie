import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AI_PAGE_COPY } from '@/data/marketing/aiPageCopy';
import AiPage, { metadata } from './page';

describe('AiPage', () => {
  it('keeps the complete hero headline within the shared two-line contract', () => {
    render(<AiPage />);
    expect(
      screen.getAllByRole('link', { name: AI_PAGE_COPY.hero.primaryCta })[0]
    ).toHaveAttribute('data-size', 'marketing-page');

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
    expect(metadata.alternates?.canonical).toBe('/ai');
  });

  it('renders its hero, feature and launch copy from the data layer', () => {
    expect(AI_PAGE_COPY.hero.eyebrow).toBe('Profile personalization');
    expect(AI_PAGE_COPY.launch.heading).toBe(
      'What your profile can do at launch'
    );
    render(<AiPage />);

    expect(screen.getByText(AI_PAGE_COPY.hero.eyebrow)).toBeInTheDocument();
    expect(screen.getByText(AI_PAGE_COPY.hero.lede)).toBeInTheDocument();
    for (const feature of AI_PAGE_COPY.features) {
      expect(
        screen.getByRole('heading', { level: 2, name: feature.title })
      ).toBeInTheDocument();
      expect(screen.getByText(feature.body)).toBeInTheDocument();
    }
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: AI_PAGE_COPY.launch.heading,
      })
    ).toBeInTheDocument();
    for (const item of AI_PAGE_COPY.launch.items) {
      expect(screen.getByText(item)).toBeInTheDocument();
    }
  });
});
