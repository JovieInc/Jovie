import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { push, refresh } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
  useSearchParams: () => new URLSearchParams(),
}));

import { SettingsConnectorsRenderFixture } from './SettingsConnectorsRenderFixture';

describe('Settings connectors render fixture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders available Connect, setup notice, and hides Connect on setup-unavailable Spotify', () => {
    render(<SettingsConnectorsRenderFixture />);
    const fixture = screen.getByTestId('settings-connectors-render-fixture');
    expect(within(fixture).getByText('Connected accounts')).toBeInTheDocument();
    expect(
      within(fixture).getByTestId('connector-setup-notice')
    ).toHaveTextContent('Spotify');
    expect(
      within(fixture).getByRole('button', { name: 'Connect YouTube' })
    ).toBeEnabled();
    expect(
      within(fixture).queryByRole('button', { name: 'Connect Spotify' })
    ).not.toBeInTheDocument();
    expect(fixture.textContent).not.toMatch(/coming soon/i);
  });
});
