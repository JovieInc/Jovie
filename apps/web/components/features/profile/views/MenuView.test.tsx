import { render, screen, within } from '@testing-library/react';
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

  it('never offers credits, which belong to one release and not the artist', () => {
    render(<MenuView {...baseProps} />);
    expect(screen.queryByRole('button', { name: /credits/i })).toBeNull();
  });

  it('renders every entry as a non-submitting button', () => {
    render(<MenuView {...baseProps} />);
    for (const item of screen.getAllByRole('button')) {
      expect(item).toHaveAttribute('type', 'button');
    }
  });
});
