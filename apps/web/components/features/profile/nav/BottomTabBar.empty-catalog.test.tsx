import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { BottomTabBarProps } from './BottomTabBar';
import { BottomTabBar } from './BottomTabBar';

vi.mock('motion/react', async importOriginal => importOriginal());

function makeProps(overrides?: Partial<BottomTabBarProps>): BottomTabBarProps {
  return {
    activeTab: 'about',
    hasTourDates: true,
    isMenuOpen: false,
    onTabSelect: vi.fn(),
    ...overrides,
  };
}

describe('BottomTabBar empty catalog', () => {
  it('hides Home and Music when the profile has no releases (JOV-17949)', () => {
    render(
      <BottomTabBar {...makeProps({ hasMusic: false, hasHome: false })} />
    );
    expect(screen.queryByRole('button', { name: 'Home' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Music' })).toBeNull();
    expect(screen.getByRole('button', { name: 'About' })).toBeInTheDocument();
  });
});
