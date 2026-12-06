import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PayHeroScreen from './PayHeroScreen';

describe('PayHeroScreen', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the profile with its pay sheet open, still and side-effect free', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    document.body.style.overflow = '';

    render(<PayHeroScreen />);

    const sheet = screen.getByTestId('pay-hero-sheet');
    expect(sheet).toHaveAttribute('role', 'dialog');
    expect(sheet).not.toHaveAttribute('aria-modal');
    expect(sheet).toHaveTextContent('Pay Tim White');
    for (const amount of ['$5', '$10', '$20']) {
      expect(sheet).toHaveTextContent(amount);
    }
    expect(sheet).toHaveTextContent('Venmo');
    // Still render: no dismiss target, no scroll lock, no checkout fetch.
    expect(
      screen.queryByRole('button', { name: 'Close Drawer Overlay' })
    ).toBeNull();
    expect(document.body.style.overflow).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
