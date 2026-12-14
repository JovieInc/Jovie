import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MenuView } from './MenuView';

const baseProps = {
  onNavigate: vi.fn(),
  hasReleases: true,
  hasTourDates: false,
  hasTip: true,
  hasContacts: true,
};

describe('MenuView', () => {
  it('lists share, pay and contact entries', () => {
    render(<MenuView {...baseProps} />);
    const actions = screen.getByRole('group', { name: 'Profile Actions' });
    expect(
      within(actions)
        .getAllByRole('button')
        .map(item => item.textContent)
    ).toEqual(['Share Profile', 'Pay', 'Contact']);
  });

  it('adds Release credits only when credits can open (jov.ie/tim dogfood)', () => {
    const onOpenReleaseCredits = vi.fn();
    const { rerender } = render(<MenuView {...baseProps} />);
    expect(
      screen.queryByRole('button', { name: 'Release credits' })
    ).toBeNull();

    rerender(
      <MenuView {...baseProps} onOpenReleaseCredits={onOpenReleaseCredits} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Release credits' }));
    expect(onOpenReleaseCredits).toHaveBeenCalledTimes(1);
  });

  it('renders every entry as a non-submitting button', () => {
    render(<MenuView {...baseProps} onOpenReleaseCredits={vi.fn()} />);
    for (const item of screen.getAllByRole('button')) {
      expect(item).toHaveAttribute('type', 'button');
    }
  });
});
