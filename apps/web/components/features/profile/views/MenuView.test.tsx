import { fireEvent, render, screen } from '@testing-library/react';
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
    expect(
      screen.getAllByRole('menuitem').map(item => item.textContent)
    ).toEqual(['Share Profile', 'Pay', 'Contact']);
  });

  it('adds Release credits only when credits can open (jov.ie/tim dogfood)', () => {
    const onOpenReleaseCredits = vi.fn();
    const { rerender } = render(<MenuView {...baseProps} />);
    expect(
      screen.queryByRole('menuitem', { name: 'Release credits' })
    ).toBeNull();

    rerender(
      <MenuView {...baseProps} onOpenReleaseCredits={onOpenReleaseCredits} />
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Release credits' }));
    expect(onOpenReleaseCredits).toHaveBeenCalledTimes(1);
  });

  it('renders every entry as a non-submitting button', () => {
    render(<MenuView {...baseProps} onOpenReleaseCredits={vi.fn()} />);
    for (const item of screen.getAllByRole('menuitem')) {
      expect(item).toHaveAttribute('type', 'button');
    }
  });

  it('supports ArrowDown, ArrowUp, Home, and End roving focus across menu items', () => {
    render(<MenuView {...baseProps} />);
    const items = screen.getAllByRole('menuitem');
    items[0].focus();
    expect(document.activeElement).toBe(items[0]);

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'End' });
    expect(document.activeElement).toBe(items[2]);

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[2]);

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Home' });
    expect(document.activeElement).toBe(items[0]);
  });
});
