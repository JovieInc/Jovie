import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CARD_STORY } from '@/data/marketing/artistStories';
import { JovieCardLanding } from './JovieCardLanding';

vi.mock('./JovieCardInterestCapture', () => ({
  JovieCardInterestCapture: () => (
    <div data-testid='jovie-card-interest-capture'>Join the list form</div>
  ),
  JovieCardInterestCaptureWithAuth: () => (
    <button type='button'>Join the list</button>
  ),
}));

describe('JovieCardLanding', () => {
  it('renders the approved coming-soon copy and three-section composition', () => {
    const { container } = render(<JovieCardLanding />);

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Your page, in your wallet.',
    });
    expect(heading).toBeVisible();
    expect(heading.className).not.toMatch(/line-clamp/);
    expect(screen.getByText(CARD_STORY.availability)).toBeVisible();
    expect(screen.getByText(CARD_STORY.address)).toBeVisible();
    expect(screen.getByText('Scan to open')).toBeVisible();
    expect(screen.queryByText('Jovie Card concept')).toBeNull();
    // The planned announcement cannot be mistaken for Wallet UI proof.
    const hero = screen.getByTestId('marketing-section-hero');
    expect(
      within(hero).getByTestId('jovie-card-planned-description')
    ).toHaveTextContent('Planned for Apple Wallet. Not out yet.');
    expect(within(hero).queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Join the list' })).toHaveAttribute(
      'href',
      '#join-the-list'
    );
    expect(screen.getByRole('button', { name: 'Join the list' })).toBeVisible();
    expect(container.querySelector('#how-it-works')).toContainElement(
      screen.getByText(CARD_STORY.profile.title)
    );
    expect(container.querySelector('#join-the-list')).toContainElement(
      screen.getByRole('button', { name: 'Join the list' })
    );
    expect(
      [
        ...container.querySelectorAll('[data-testid^="marketing-section-"]'),
      ].map(el => el.getAttribute('data-testid'))
    ).toEqual([
      'marketing-section-hero',
      'marketing-section-feature-layout',
      'marketing-section-cta',
    ]);
    expect(
      container.querySelector('[data-real-capture="profile"]')
    ).toBeVisible();
    expect(container.querySelector('.marketing-kicker')).toBeNull();
    expect(screen.queryByText('Your name')).not.toBeInTheDocument();
  });

  it('does not imply certification, access, pricing, or measured QR results', () => {
    render(<JovieCardLanding />);

    expect(screen.queryByText(/add to apple wallet/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/request access/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/early access/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$\d/u)).not.toBeInTheDocument();
    expect(screen.queryByText(/leads? generated/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/testimonial/i)).not.toBeInTheDocument();
  });
});
