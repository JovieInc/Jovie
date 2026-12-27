import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ASK_STORY } from '@/data/marketing/artistStories';
import AiPage, { metadata } from './page';

describe('AiPage', () => {
  it('keeps the complete hero headline within the shared two-line contract', () => {
    render(<AiPage />, { wrapper: TooltipProvider });

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Just ask.',
    });
    expect(heading.closest('.story-words')).not.toBeNull();
    expect(heading.className).not.toMatch(/clamp/);
    expect(heading).not.toHaveAttribute('data-wrap');
    expect(screen.getByText(ASK_STORY.prompt)).toBeInTheDocument();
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

  it('shows the real conversation and catalog without promising a release plan', () => {
    render(<AiPage />, { wrapper: TooltipProvider });
    expect(screen.getByText(ASK_STORY.plan)).toBeVisible();
    for (const message of [
      ASK_STORY.prompt,
      ASK_STORY.draft,
      ASK_STORY.followUp,
      ASK_STORY.revision,
      ASK_STORY.reviewDraft,
    ]) {
      expect(screen.getByText(message)).toBeVisible();
    }
    for (const section of [
      ASK_STORY.catalog,
      ASK_STORY.review,
      ASK_STORY.close,
    ]) {
      expect(
        screen.getByRole('heading', { level: 2, name: section.title })
      ).toBeVisible();
      if (section.support)
        expect(screen.getByText(section.support)).toBeVisible();
    }
    expect(screen.getByText('Glass Coast')).toBeVisible();
    expect(screen.queryByText(/plans the launch|release plan/i)).toBeNull();
    expect(
      screen.getAllByRole('link', { name: 'Claim your profile' })
    ).toHaveLength(2);
  });
});
