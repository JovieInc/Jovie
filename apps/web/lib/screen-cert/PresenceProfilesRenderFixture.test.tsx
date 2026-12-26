import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PresenceProfilesRenderFixture } from './PresenceProfilesRenderFixture';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/renders/surfaces/presence-connections',
}));

describe('Presence render fixture (JOV-7140)', () => {
  it('renders the dogfood rows in the real workspace without the old regressions', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = render(<PresenceProfilesRenderFixture />);
    const fixture = screen.getByTestId('presence-connections-render-fixture');
    expect(fixture).toBeInTheDocument();
    expect(screen.queryByText('Limit Reached')).not.toBeInTheDocument();
    expect(screen.queryByText(/@artist/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Vale Orchard' })
    ).toBeInTheDocument();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(12);
    expect(container.querySelector('tbody')).not.toHaveTextContent('Jovie');
    expect(container.innerHTML).not.toContain('M13.828 10.172');
    // The capture runs signed out: any request would fail it with a 401.
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
