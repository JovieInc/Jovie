import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BottomTabBar } from './BottomTabBar';

// The global setup stubs motion/react; the lens needs the real springs.
vi.mock('motion/react', async importOriginal => importOriginal());

describe('BottomTabBar — arrow keys', () => {
  it('moves one tab with the arrow keys and stops at the ends (JOV-17936)', () => {
    const onTabSelect = vi.fn();
    render(
      <BottomTabBar activeTab='listen' hasTourDates onTabSelect={onTabSelect} />
    );
    const music = screen.getByRole('button', { name: 'Music' });
    fireEvent.keyDown(music, { key: 'ArrowRight' });
    expect(onTabSelect).toHaveBeenLastCalledWith('tour');
    expect(screen.getByRole('button', { name: 'Events' })).toHaveFocus();
    fireEvent.keyDown(music, { key: 'ArrowLeft' });
    expect(onTabSelect).toHaveBeenLastCalledWith('profile');
    onTabSelect.mockClear();
    render(
      <BottomTabBar activeTab='about' hasTourDates onTabSelect={onTabSelect} />
    );
    fireEvent.keyDown(screen.getAllByRole('button', { name: 'About' })[1], {
      key: 'ArrowRight',
    });
    expect(onTabSelect).not.toHaveBeenCalled();
  });
});
